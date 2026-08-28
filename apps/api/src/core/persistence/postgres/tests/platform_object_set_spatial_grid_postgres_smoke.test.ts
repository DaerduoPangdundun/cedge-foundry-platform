import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { queryPostgresTenantWithTimeout } from "../platform_persistence_postgres_tenant.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_SPATIAL_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const security = TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY;

test("historical ObjectSet spatial reads aggregate dense candidates in real PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_SPATIAL_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  const pool = new pg.Pool({ connectionString });
  const namespace = `object-index-spatial-grid-smoke-${Date.now()}`;
  const snapshotId = "snapshot-grid-one";
  const objectSetId = "saved-grid-one";
  const indexedAt = "2026-07-21T00:00:00.000Z";
  try {
    await pool.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links, payload)
       values ('platform', 'platform-default', $1, $2, true, $3::timestamptz, 4, 0, $4::jsonb)`,
      [namespace, snapshotId, indexedAt, JSON.stringify({ snapshotId, indexedAt, totalObjects: 4, totalLinks: 0 })]
    );
    for (let ordinal = 0; ordinal < 4; ordinal += 1) {
      const objectId = `point-${ordinal}`;
      const longitude = 103.7 + ordinal * 0.01;
      const latitude = 1.2 + ordinal * 0.01;
      const payload = {
        objectTypeId: "Point",
        objectId,
        displayName: `Point ${ordinal}`,
        properties: { lon: longitude, lat: latitude },
        spatial: { pointBindings: [{ bindingId: "position", longitudePropertyId: "lon", latitudePropertyId: "lat" }] },
        source: { sourceSystem: "smoke", dataSourceId: "smoke", recordId: objectId, providerId: "smoke" },
        updatedAt: indexedAt
      };
      await pool.query(
        `insert into platform_indexed_objects
          (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
           display_name, search_text, property_text, updated_at, payload)
         values ('platform', 'platform-default', $1, $2, $3, 'Point', $4, $5, '', '{}'::jsonb, $6::timestamptz, $7::jsonb)`,
        [namespace, snapshotId, `Point:${objectId}`, objectId, `Point ${ordinal}`, indexedAt, JSON.stringify(payload)]
      );
      await pool.query(
        `insert into platform_indexed_object_spatial_points
          (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
           binding_id, longitude_property_id, latitude_property_id, position)
         values ('platform', 'platform-default', $1, $2, $3, 'Point', $4, 'position', 'lon', 'lat',
                 st_setsrid(st_makepoint($5, $6), 4326))`,
        [namespace, snapshotId, `Point:${objectId}`, objectId, longitude, latitude]
      );
      await pool.query(
        `insert into platform_object_set_members
          (organization_id, space_id, namespace, collection_kind, object_set_id, ordinal, object_type_id, object_id)
         values ('platform', 'platform-default', $1, 'saved_object_set', $2, $3, 'Point', $4)`,
        [namespace, objectSetId, ordinal, objectId]
      );
    }

    const persistence = new PostgresPlatformObjectIndexPersistence(pool, async () => undefined);
    const result = await persistence.queryObjectSetHistoryWindow(namespace, "saved_object_set", objectSetId, {
      security,
      at: "2026-07-21T00:01:00.000Z",
      objectTypeId: "Point",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat",
        targetFeatures: 1
      }
    });

    assert.deepEqual(result.spatialDensity, {
      matchedObjects: 4,
      targetFeatures: 1,
      aggregationRequired: true,
      mode: "grid_representatives",
      returnedFeatures: 1,
      grid: { columns: 1, rows: 1 }
    });
    assert.equal(result.page.members.length, 1);
    assert.equal(result.page.hasMore, false);
    assert.equal(result.spatialClusters?.[0]?.count, 4);
    assert.equal(result.spatialExecution?.engine, "postgres_postgis_grid");
    await pool.query("set enable_seqscan = off");
    const plan = await pool.query<{ "QUERY PLAN": string }>(
      `explain (costs off)
       select object_id
       from platform_indexed_object_spatial_points
       where organization_id = 'platform'
         and space_id = 'platform-default'
         and namespace = $1
         and snapshot_id = $2
         and longitude_property_id = 'lon'
         and latitude_property_id = 'lat'
         and position && st_makeenvelope(103, 1, 104, 2, 4326)`,
      [namespace, snapshotId]
    );
    assert.match(
      plan.rows.map((row) => row["QUERY PLAN"]).join("\n"),
      /platform_indexed_object_spatial_points_position_gist_idx/
    );
    assert.deepEqual(result.historyCoverage, {
      membershipMembers: 4,
      snapshotObjects: 4,
      spatiallyEligibleObjects: 4,
      absentObjects: 0,
      snapshotCoverageRatio: 1,
      spatialCoverageRatio: 1,
      state: "available"
    });
    assert.equal(result.records[0]?.objectId, result.page.members[0]?.objectId);

    await pool.query("delete from platform_indexed_object_spatial_points where namespace = $1", [namespace]);
    const rolledBack = await persistence.queryObjectSetHistoryWindow(namespace, "saved_object_set", objectSetId, {
      security,
      at: "2026-07-21T00:01:00.000Z",
      objectTypeId: "Point",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat",
        targetFeatures: 1
      }
    });
    assert.equal(rolledBack.records.length, 0);
    assert.equal(rolledBack.historyCoverage?.spatiallyEligibleObjects, 0);
    assert.equal(rolledBack.historyCoverage?.state, "unavailable");

    for (let ordinal = 0; ordinal < 4; ordinal += 1) {
      const objectId = `point-${ordinal}`;
      await pool.query(
        `insert into platform_indexed_object_spatial_points
          (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
           binding_id, longitude_property_id, latitude_property_id, position)
         values ('platform', 'platform-default', $1, $2, $3, 'Point', $4, 'position', 'lon', 'lat',
                 st_setsrid(st_makepoint($5, $6), 4326))`,
        [namespace, snapshotId, `Point:${objectId}`, objectId, 103.7 + ordinal * 0.01, 1.2 + ordinal * 0.01]
      );
    }
    const restored = await persistence.queryObjectSetHistoryWindow(namespace, "saved_object_set", objectSetId, {
      security,
      at: "2026-07-21T00:01:00.000Z",
      objectTypeId: "Point",
      limit: 100,
      spatialWindow: {
        bounds: { west: 103, south: 1, east: 104, north: 2 },
        longitudePropertyId: "lon",
        latitudePropertyId: "lat",
        targetFeatures: 1
      }
    });
    assert.deepEqual(restored.spatialDensity, result.spatialDensity);
    assert.deepEqual(restored.historyCoverage, result.historyCoverage);
    assert.deepEqual(restored.records.map((record) => record.objectId), result.records.map((record) => record.objectId));
  } finally {
    await pool.query("reset enable_seqscan").catch(() => undefined);
    await pool.query("delete from platform_object_set_members where namespace = $1", [namespace]).catch(() => undefined);
    await pool.query("delete from platform_indexed_objects where namespace = $1", [namespace]).catch(() => undefined);
    await pool.query("delete from platform_object_index_snapshots where namespace = $1", [namespace]).catch(() => undefined);
    const residue = await pool.query<{ total: string }>(
      `select (
         (select count(*) from platform_object_set_members where namespace = $1) +
         (select count(*) from platform_indexed_objects where namespace = $1) +
         (select count(*) from platform_object_index_snapshots where namespace = $1)
       )::text as total`,
      [namespace]
    ).catch(() => null);
    if (residue) assert.equal(residue.rows[0]?.total, "0");
    await pool.end();
  }
});

test("governed spatial statement timeout cancels work in PostgreSQL and restores the pool", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_SPATIAL_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  const pool = new pg.Pool({ connectionString, max: 1, statement_timeout: 30_000 });
  const startedAt = Date.now();
  try {
    await assert.rejects(
      queryPostgresTenantWithTimeout(pool, {}, 50, "select pg_sleep(0.25)"),
      (error: unknown) => (error as { code?: string }).code === "57014"
    );
    assert.ok(Date.now() - startedAt < 1_000);
    const restored = await pool.query<{ value: number }>("select 1::integer as value");
    assert.equal(restored.rows[0]?.value, 1);
  } finally {
    await pool.end();
  }
});

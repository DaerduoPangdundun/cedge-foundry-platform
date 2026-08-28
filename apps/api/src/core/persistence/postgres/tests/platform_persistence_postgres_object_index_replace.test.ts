import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { jsonbChunks } from "../domains/platform_persistence_postgres_objects.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("object index JSONB batching", () => {
  it("splits batches by encoded bytes as well as row count", () => {
    const rows = [
      { id: "one", payload: "a".repeat(40) },
      { id: "two", payload: "b".repeat(40) },
      { id: "three", payload: "c".repeat(40) }
    ];
    const batches = jsonbChunks(rows, 5000, 100);
    assert.deepEqual(batches.map((batch) => batch.length), [1, 1, 1]);
    assert.ok(batches.every((batch) => new TextEncoder().encode(JSON.stringify(batch)).byteLength <= 100));
  });

  it("rejects an individual row that cannot fit in a JSONB batch", () => {
    assert.throws(
      () => jsonbChunks([{ payload: "x".repeat(200) }], 5000, 100),
      /PostgreSQL JSONB batch row .* exceeds/
    );
  });
});

describe("PostgresPlatformPersistenceService object index replacement", () => {
  it("binds a new ontology to the latest content signature without writing a snapshot", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select snapshot_id, payload")) {
          return { rows: [{ snapshot_id: "snapshot-current", payload: { contentSignature: "content-1" } }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([{
      ...TEST_TENANT,
      kind: "object-index.bind-ontology",
      namespace: "foundry",
      expectedLatestSnapshotId: "snapshot-current",
      ontologyVersionId: "ontology-v2",
      contentSignature: "content-1",
      boundAt: "2026-08-09T00:00:00.000Z"
    } satisfies PlatformPersistenceWriteOperation]);

    const sql = queries.map((query) => query.sql).join("\n");
    assert.match(sql, /platform_object_index_ontology_bindings/);
    assert.doesNotMatch(sql, /insert into platform_object_index_snapshots/);
    assert.doesNotMatch(sql, /insert into platform_indexed_objects/);
  });

  it("keeps large source payloads intact while bounding derived text indexes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const operation = objectIndexReplaceOperation();
    assert.equal(operation.kind, "object-index.replace");
    if (operation.kind !== "object-index.replace") throw new Error("unexpected test operation");
    const largeShape = "x".repeat(5 * 1024 * 1024);
    operation.objects = [{
      objectTypeId: "rest:records",
      objectId: "large-rest-record",
      properties: { Shape: largeShape, district: "Hong Kong" },
      updatedAt: operation.indexedAt
    }];
    operation.links = [];
    operation.snapshot = { ...operation.snapshot, totalObjects: 1, totalLinks: 0, objectTypes: { "rest:records": 1 } };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([operation]);

    const objectInsert = queryContaining(queries, "insert into platform_indexed_objects");
    const encodedBatch = String(objectInsert.params?.[4]);
    const [row] = JSON.parse(encodedBatch) as Array<{
      payload: { properties: { Shape: string } };
      search_text: string;
      property_text: Record<string, string>;
    }>;
    assert.ok(row);
    assert.equal(row.payload.properties.Shape.length, largeShape.length);
    assert.ok(Buffer.byteLength(row.search_text, "utf8") <= 512 * 1024);
    assert.ok(Buffer.byteLength(row.property_text.Shape ?? "", "utf8") <= 64 * 1024);
    assert.ok(Buffer.byteLength(encodedBatch, "utf8") < 8 * 1024 * 1024);
  });

  it("publishes immutable object index snapshots and flips the latest pointer", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([objectIndexReplaceOperation()]);

    const allSql = queries.map((query) => query.sql).join("\n");
    assert.match(allSql, /pg_advisory_xact_lock/);
    assert.doesNotMatch(allSql, /delete from platform_object_providers\s+where organization_id = \$1 and space_id = \$2 and namespace = \$3\s*(?:\n|$)/);
    assert.doesNotMatch(allSql, /delete from platform_indexed_objects\s+where organization_id = \$1 and space_id = \$2 and namespace = \$3\s*(?:\n|$)/);
    assert.doesNotMatch(allSql, /delete from platform_object_links\s+where organization_id = \$1 and space_id = \$2 and namespace = \$3\s*(?:\n|$)/);
    assert.doesNotMatch(allSql, /delete from platform_object_index_snapshots\s+where organization_id = \$1 and space_id = \$2 and namespace = \$3\s*(?:\n|$)/);

    const providerInsert = queryContaining(queries, "insert into platform_object_providers");
    const objectInsert = queryContaining(queries, "insert into platform_indexed_objects");
    const spatialInsert = queryContaining(queries, "insert into platform_indexed_object_spatial_points");
    const spatialShapeInsert = queryContaining(queries, "insert into platform_indexed_object_spatial_shapes");
    const spatialTrackInsert = queryContaining(queries, "insert into platform_indexed_object_spatial_tracks");
    const linkInsert = queryContaining(queries, "insert into platform_object_links");
    const publicationLock = queryContaining(queries, "pg_advisory_xact_lock");
    const unsetLatest = queryContaining(queries, "set is_latest = false");
    const snapshotInserts = queries.filter((query) => query.sql.includes("insert into platform_object_index_snapshots"));
    const stagedSnapshotInsert = snapshotInserts[0];
    const publishedSnapshotInsert = snapshotInserts[1];
    const transientMemberInvalidation = queryContaining(queries, "delete from platform_object_set_members");
    const transientSetInvalidation = queryContaining(queries, "delete from platform_object_sets");

    assert.equal(snapshotInserts.length, 2);
    assert.ok(stagedSnapshotInsert);
    assert.ok(publishedSnapshotInsert);
    assert.ok(queries.indexOf(stagedSnapshotInsert) < queries.indexOf(providerInsert));
    assert.ok(queries.indexOf(providerInsert) < queries.indexOf(unsetLatest));
    assert.ok(queries.indexOf(linkInsert) < queries.indexOf(publicationLock));
    assert.ok(queries.indexOf(publicationLock) < queries.indexOf(unsetLatest));
    assert.ok(queries.indexOf(unsetLatest) < queries.indexOf(publishedSnapshotInsert));
    assert.ok(queries.indexOf(publishedSnapshotInsert) < queries.indexOf(transientMemberInvalidation));
    assert.ok(queries.indexOf(transientMemberInvalidation) < queries.indexOf(transientSetInvalidation));
    assert.equal(queries.some((query) => query.sql.includes("for update of snapshots skip locked")), false);
    assert.equal(queries.some((query) => /delete from platform_(?:object_index_snapshots|indexed_objects|object_links|object_providers)/.test(query.sql)), false);
    assert.match(transientMemberInvalidation.sql, /collection_kind = 'object_set'/);
    assert.doesNotMatch(transientMemberInvalidation.sql, /saved_object_set/);

    for (const insert of [providerInsert, objectInsert, linkInsert]) {
      assert.match(insert.sql, /snapshot_id/);
      assert.match(insert.sql, /on conflict \(organization_id, space_id, namespace, snapshot_id,/);
      assert.equal(insert.params?.[3], "object-index:2026-06-13T00:00:00.000Z:sig");
    }
    const providerRows = JSON.parse(String(providerInsert.params?.[4])) as Array<{ payload: { displayField: string } }>;
    const objectRows = JSON.parse(String(objectInsert.params?.[4])) as Array<{ display_name: string }>;
    const linkRows = JSON.parse(String(linkInsert.params?.[4])) as Array<{ updated_at: string }>;
    const spatialRows = JSON.parse(String(spatialInsert.params?.[4])) as Array<{
      binding_id: string; longitude_property_id: string; latitude_property_id: string; longitude: number; latitude: number;
    }>;
    const spatialShapeRows = JSON.parse(String(spatialShapeInsert.params?.[4])) as Array<{
      binding_id: string; property_id: string; geometry: { type: string };
    }>;
    const spatialTrackRows = JSON.parse(String(spatialTrackInsert.params?.[4])) as Array<{
      binding_id: string; geometry: { type: string }; sample_count: number;
    }>;
    assert.deepEqual(providerRows.map((row) => row.payload.displayField), ["latestName"]);
    assert.deepEqual(objectRows.map((row) => row.display_name), ["Part 1 latest"]);
    assert.deepEqual(linkRows.map((row) => row.updated_at), ["2026-06-13T00:00:01.000Z"]);
    assert.deepEqual(spatialRows, [{
      object_key: "Part:part-1",
      object_type_id: "Part",
      object_id: "part-1",
      binding_id: "reported-position",
      longitude_property_id: "longitude",
      latitude_property_id: "latitude",
      longitude: 103.8,
      latitude: 1.3
    }]);
    assert.match(spatialInsert.sql, /st_setsrid\(st_makepoint\(rows.longitude, rows.latitude\), 4326\)/);
    assert.deepEqual(spatialShapeRows, [{
      object_key: "Part:part-1",
      object_type_id: "Part",
      object_id: "part-1",
      binding_id: "operating-area",
      property_id: "operatingArea",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [103.7, 1.2],
          [103.9, 1.2],
          [103.9, 1.4],
          [103.7, 1.2]
        ]]
      }
    }]);
    assert.match(spatialShapeInsert.sql, /st_geomfromgeojson\(rows\.geometry::text\)/);
    assert.deepEqual(spatialTrackRows, [{
      object_key: "Part:part-1",
      object_type_id: "Part",
      object_id: "part-1",
      binding_id: "reported-track",
      latitude_time_series_property_id: "trackLatitude",
      longitude_time_series_property_id: "trackLongitude",
      geometry: {
        type: "LineString",
        coordinates: [[103.7, 1.2], [103.8, 1.3]]
      },
      sample_count: 2,
      start_timestamp: "2026-06-13T00:00:00.000Z",
      end_timestamp: "2026-06-13T00:01:00.000Z"
    }]);
    assert.match(spatialTrackInsert.sql, /platform_indexed_object_spatial_tracks/);
    assert.match(spatialTrackInsert.sql, /st_geomfromgeojson\(rows\.geometry::text\)/);
    assert.match(unsetLatest.sql, /where organization_id = \$1 and space_id = \$2 and namespace = \$3 and is_latest = true/);
    assert.match(stagedSnapshotInsert.sql, /snapshot_id, is_latest, indexed_at/);
    assert.match(stagedSnapshotInsert.sql, /values \(\$1, \$2, \$3, \$4, false,/);
    assert.match(stagedSnapshotInsert.sql, /sealed_at/);
    assert.match(stagedSnapshotInsert.sql, /where platform_object_index_snapshots\.sealed_at is null/);
    assert.doesNotMatch(stagedSnapshotInsert.sql, /do update set is_latest = true/);
    assert.equal(stagedSnapshotInsert.params?.[3], "object-index:2026-06-13T00:00:00.000Z:sig");
    assert.match(publishedSnapshotInsert.sql, /do update set is_latest = true/);
    assert.match(publishedSnapshotInsert.sql, /sealed_at = excluded\.sealed_at/);
    assert.equal(publishedSnapshotInsert.params?.[3], "object-index:2026-06-13T00:00:00.000Z:sig");
  });

  it("invokes the guarded cold-bootstrap analyzer after snapshot publication", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([objectIndexReplaceOperation()]);

    const publishedSnapshot = queries.filter((query) =>
      query.sql.includes("insert into platform_object_index_snapshots")
    )[1];
    const analyze = queryContaining(queries, "platform_analyze_object_index_cold_bootstrap");
    const transientInvalidation = queryContaining(queries, "delete from platform_object_set_members");
    assert.ok(publishedSnapshot);
    assert.ok(queries.indexOf(publishedSnapshot) < queries.indexOf(analyze));
    assert.ok(queries.indexOf(analyze) < queries.indexOf(transientInvalidation));
  });

  it("rejects an older full replacement after staging but before the active locator flip", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select snapshot_id, indexed_at") && sql.includes("is_latest = true")) {
          return {
            rows: [{ snapshot_id: "snapshot-newer", indexed_at: "2026-06-14T00:00:00.000Z" }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await assert.rejects(
      persistence.writeBatch([objectIndexReplaceOperation()]),
      /full replacement is older than the active snapshot/
    );

    const publicationLock = queryContaining(queries, "pg_advisory_xact_lock");
    const stagedObjects = queryContaining(queries, "insert into platform_indexed_objects");
    assert.ok(queries.indexOf(stagedObjects) < queries.indexOf(publicationLock));
    assert.equal(queries.some((query) => query.sql.includes("delete from platform_active_indexed_objects")), false);
    assert.equal(queries.some((query) => query.sql.includes("set is_latest = false")), false);
  });

  it("writes only the target project delta and advances active row locators", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots") && sql.includes("is_latest = true") && !sql.includes("row_number")) {
          return { rows: [{ snapshot_id: "snapshot-old", delta_depth: 0 }], rowCount: 1 };
        }
        if (sql.includes("as total_objects") && sql.includes("as object_types")) {
          return { rows: [{ total_objects: 2, total_links: 0, object_types: { Part: 2 } }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([projectReplaceOperation("snapshot-old", "snapshot-new")]);

    const objectCopy = queries.find((query) =>
      query.sql.includes("insert into platform_indexed_objects")
      && query.sql.includes("select organization_id")
    );
    assert.equal(objectCopy, undefined);
    const objectUpsert = queries.find((query) =>
      query.sql.includes("insert into platform_indexed_objects")
      && query.sql.includes("jsonb_to_recordset")
    );
    assert.ok(objectUpsert);
    const rows = JSON.parse(String(objectUpsert.params?.[4])) as Array<{ object_id: string }>;
    assert.deepEqual(rows.map((row) => row.object_id), ["A-new"]);
    assert.equal(queries.some((query) => query.sql.includes("select payload") && query.sql.includes("platform_indexed_objects")), false);
    const stagedSnapshot = queries.find((query) => query.sql.includes("insert into platform_object_index_snapshots"));
    assert.equal(stagedSnapshot?.params?.[3], "snapshot-new");
    assert.match(stagedSnapshot?.sql ?? "", /parent_snapshot_id, replacement_data_source_prefix, delta_depth/);
    assert.equal(stagedSnapshot?.params?.[5], "snapshot-old");
    assert.equal(stagedSnapshot?.params?.[6], "dataset:project-a:");
    assert.equal(stagedSnapshot?.params?.[7], 1);
    const activeObjectDelete = queryContaining(queries, "delete from platform_active_indexed_objects");
    assert.match(activeObjectDelete.sql, /replacement_scope = \$4/);
    assert.equal(activeObjectDelete.params?.[3], "dataset:project-a:");
    const activeObjectUpsert = queryContaining(queries, "insert into platform_active_indexed_objects");
    assert.match(activeObjectUpsert.sql, /snapshot_id = \$4/);
    assert.match(activeObjectUpsert.sql, /on conflict \(organization_id, space_id, namespace, object_key\)/);
    assert.equal(activeObjectUpsert.params?.[3], "snapshot-new");
    const finalizedSnapshot = queries.find((query) =>
      query.sql.includes("update platform_object_index_snapshots") && query.sql.includes("total_objects = $6")
    );
    assert.equal(finalizedSnapshot?.params?.[5], 2);
    const latestPromotion = queryContaining(queries, "set is_latest = true");
    assert.match(latestPromotion.sql, /sealed_at = \$5::timestamptz/);
    const transientMemberInvalidation = queryContaining(queries, "delete from platform_object_set_members");
    const transientSetInvalidation = queryContaining(queries, "delete from platform_object_sets");
    assert.ok(queries.indexOf(latestPromotion) < queries.indexOf(transientMemberInvalidation));
    assert.ok(queries.indexOf(transientMemberInvalidation) < queries.indexOf(transientSetInvalidation));
    assert.match(transientMemberInvalidation.sql, /collection_kind = 'object_set'/);
  });

  it("rejects a stale project replacement before staging a snapshot", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots") && sql.includes("is_latest = true")) {
          return { rows: [{ snapshot_id: "snapshot-concurrent" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await assert.rejects(
      persistence.writeBatch([projectReplaceOperation("snapshot-old", "snapshot-new")]),
      /base changed: expected snapshot-old, got snapshot-concurrent/
    );
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_object_index_snapshots")), false);
  });

  it("rejects a project provider outside the replacement scope before staging", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots") && sql.includes("is_latest = true")) {
          return { rows: [{ snapshot_id: "snapshot-old", delta_depth: 0 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();
    const operation = projectReplaceOperation("snapshot-old", "snapshot-new") as any;
    operation.providers[0].dataSourceId = "dataset:project-b:resource";

    await assert.rejects(persistence.writeBatch([operation]), /escaped the approved project scope/);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_object_index_snapshots")), false);
  });

  it("rejects an out-of-scope project link through a bounded snapshot anti-join", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_object_index_snapshots") && sql.includes("is_latest = true")) {
          return { rows: [{ snapshot_id: "snapshot-old", delta_depth: 0 }], rowCount: 1 };
        }
        if (sql.includes("left join platform_indexed_objects") && sql.includes("objects.object_key is null")) {
          return { rows: [{ source_object_type_id: "Vessel", source_object_id: "B-foreign" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();
    const operation = projectReplaceOperation("snapshot-old", "snapshot-new") as any;
    operation.links = [{
      sourceObjectTypeId: "Vessel",
      sourceObjectId: "B-foreign",
      linkTypeId: "related",
      targetObjectId: "A-new",
      targetObjectTypeId: "Vessel",
      updatedAt: "2026-07-21T00:01:00.000Z"
    }];

    await assert.rejects(persistence.writeBatch([operation]), /escaped the approved project scope/);
    const scopeCheck = queryContaining(queries, "left join platform_indexed_objects");
    assert.match(scopeCheck.sql, /objects\.object_key is null[\s\S]*limit 1/);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_object_index_snapshots")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_active_indexed_objects")), false);
    assert.equal(queries.some((query) => query.sql.includes("set is_latest = true")), false);
    assert.equal(queries.some((query) => query.sql === "rollback"), true);
  });

  it("appends a historical ref overlay with dual CAS anchors and never flips latest", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select snapshot_id, indexed_at, is_latest")) {
          return { rows: [
            { snapshot_id: "snapshot-base", indexed_at: "2026-07-20T00:00:00.000Z", is_latest: false },
            { snapshot_id: "snapshot-current", indexed_at: "2026-07-20T02:00:00.000Z", is_latest: true }
          ], rowCount: 2 };
        }
        if (sql.includes("as total_objects")) {
          return { rows: [{ total_objects: 2, total_links: 0, object_types: { Vessel: 2 } }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
    persistence.pool = { connect: async () => client };
    persistence.readyPromise = Promise.resolve();

    await persistence.writeBatch([historicalAppendOperation()]);

    const sql = queries.map((query) => query.sql).join("\n");
    assert.match(sql, /pg_advisory_xact_lock/);
    assert.match(sql, /from platform_indexed_objects[\s\S]*snapshot_id = \$4/);
    assert.match(sql, /delete from platform_indexed_objects target[\s\S]*jsonb_to_recordset/);
    assert.doesNotMatch(sql, /set is_latest = false\s+where[\s\S]*is_latest = true/);
    assert.doesNotMatch(sql, /delete from platform_object_sets/);
    const snapshotInsert = queryContaining(queries, "insert into platform_object_index_snapshots");
    assert.match(snapshotInsert.sql, /values \(\$1, \$2, \$3, \$4, false,/);
    assert.equal(snapshotInsert.params?.[3], "snapshot-replay");
    const finalUpdate = queryContaining(queries, "and is_latest = false");
    assert.equal(finalUpdate.params?.[3], "snapshot-replay");
    assert.match(finalUpdate.sql, /sealed_at = \$8::timestamptz/);
  });
});

function provider(projectId: string) {
  return {
    id: `provider-${projectId}`,
    objectTypeId: "Vessel",
    dataSourceId: `dataset:${projectId}:resource`,
    mode: "dataset" as const,
    primaryKey: "id",
    displayField: "name",
    links: []
  };
}

function projectObject(projectId: string, objectId: string) {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    properties: {},
    source: { dataSourceId: `dataset:${projectId}:resource`, providerId: `provider-${projectId}` },
    updatedAt: "2026-07-21T00:00:00.000Z"
  };
}

function projectReplaceOperation(expectedLatestSnapshotId: string, snapshotId: string): PlatformPersistenceWriteOperation {
  return {
    ...TEST_TENANT,
    kind: "object-index.replace-project",
    namespace: "foundry",
    projectId: "project-a",
    expectedLatestSnapshotId,
    indexedAt: "2026-07-21T00:01:00.000Z",
    providers: [provider("project-a")],
    objects: [projectObject("project-a", "A-new")],
    links: [],
    snapshot: {
      snapshotId,
      indexedAt: "2026-07-21T00:01:00.000Z",
      totalObjects: 1,
      totalLinks: 0,
      objectTypes: { Vessel: 1 }
    }
  };
}

function historicalAppendOperation(): PlatformPersistenceWriteOperation {
  return {
    ...TEST_TENANT,
    kind: "object-index.append-historical-project",
    namespace: "foundry",
    projectId: "project-a",
    baseSnapshotId: "snapshot-base",
    expectedLatestSnapshotId: "snapshot-current",
    rollbackAnchorDigest: "rollback-digest",
    planDigest: "plan-digest",
    approvalId: "approval-replay",
    indexedAt: "2026-07-20T01:00:00.000Z",
    replaceRefs: [{ objectTypeId: "Vessel", objectId: "A-base" }],
    providers: [provider("project-a")],
    objects: [projectObject("project-a", "A-replayed")],
    links: [],
    snapshot: { snapshotId: "snapshot-replay", indexedAt: "2026-07-20T01:00:00.000Z", totalObjects: 0, totalLinks: 0, objectTypes: {} }
  };
}

function queryContaining(
  queries: Array<{ sql: string; params?: unknown[] }>,
  text: string
): { sql: string; params?: unknown[] } {
  const query = queries.find((item) => item.sql.includes(text));
  assert.ok(query, `expected SQL containing ${text}`);
  return query;
}

function objectIndexReplaceOperation(): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-06-13T00:00:00.000Z";
  return {
    ...TEST_TENANT,
    kind: "object-index.replace",
    namespace: "foundry",
    indexedAt,
    providers: [{
      id: "provider-1",
      objectTypeId: "Part",
      dataSourceId: "dataset:global:parts",
      mode: "dataset",
      primaryKey: "id",
      displayField: "name",
      links: []
    }, {
      id: "provider-1",
      objectTypeId: "Part",
      dataSourceId: "dataset:global:parts",
      mode: "dataset",
      primaryKey: "id",
      displayField: "latestName",
      links: []
    }],
    objects: [{
      objectTypeId: "Part",
      objectId: "part-1",
      displayName: "Part 1",
      properties: { status: "Released" },
      source: {
        dataSourceId: "dataset:global:parts",
        providerId: "provider-1"
      },
      updatedAt: indexedAt
    }, {
      objectTypeId: "Part",
      objectId: "part-1",
      displayName: "Part 1 latest",
      properties: {
        status: "Released",
        longitude: 103.8,
        latitude: 1.3,
        operatingArea: {
          type: "Polygon",
          coordinates: [[
            [103.7, 1.2],
            [103.9, 1.2],
            [103.9, 1.4],
            [103.7, 1.2]
          ]]
        }
      },
      spatial: {
        pointBindings: [{
          bindingId: "reported-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }],
        shapeBindings: [{
          bindingId: "operating-area",
          propertyId: "operatingArea"
        }],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "trackLatitude",
          longitudeTimeSeriesPropertyId: "trackLongitude"
        }]
      },
      timeSeries: { properties: {
        trackLatitude: [
          { timestamp: "2026-06-13T00:00:00.000Z", value: 1.2 },
          { timestamp: "2026-06-13T00:01:00.000Z", value: 1.3 }
        ],
        trackLongitude: [
          { timestamp: "2026-06-13T00:00:00.000Z", value: 103.7 },
          { timestamp: "2026-06-13T00:01:00.000Z", value: 103.8 }
        ]
      } },
      source: {
        dataSourceId: "dataset:global:parts",
        providerId: "provider-1"
      },
      updatedAt: "2026-06-13T00:00:01.000Z"
    }],
    links: [{
      sourceObjectTypeId: "Part",
      sourceObjectId: "part-1",
      linkTypeId: "uses",
      targetObjectId: "part-2",
      targetObjectTypeId: "Part",
      updatedAt: indexedAt
    }, {
      sourceObjectTypeId: "Part",
      sourceObjectId: "part-1",
      linkTypeId: "uses",
      targetObjectId: "part-2",
      targetObjectTypeId: "Part",
      updatedAt: "2026-06-13T00:00:01.000Z"
    }],
    snapshot: {
      snapshotId: "object-index:2026-06-13T00:00:00.000Z:sig",
      indexedAt,
      totalObjects: 1,
      totalLinks: 1,
      objectTypes: { Part: 1 }
    }
  };
}

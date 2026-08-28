import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import pg from "pg";
import type { PlatformObjectProviderMetadata, PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_PROJECT_DELTA_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const tenant = {
  organizationId: "platform",
  spaceId: "platform-default",
  security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
} as const;

test("project Object Index replacement persists a bounded delta and squashes at the configured depth", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_PROJECT_DELTA_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const namespace = `object-index-project-delta-${Date.now()}`;
  const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const pool = new pg.Pool({ connectionString });
  const previousSquashDepth = process.env.PLATFORM_OBJECT_INDEX_DELTA_SQUASH_DEPTH;
  const previousStorageSegmentGcBatchSize = process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE;
  const previousStorageSegmentGcScanSize = process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE;
  const fullRecords = objectRecords(12_000, 6);
  try {
    const fullStarted = performance.now();
    await persistence.writeBatch([fullReplace(namespace, "snapshot-v1", fullRecords)]);
    const fullWriteMs = performance.now() - fullStarted;
    console.log(JSON.stringify({ phase: "full", objects: fullRecords.length, elapsedMs: Math.round(fullWriteMs) }));

    const firstDeltaRecords = projectRecords("project-0", 100, "delta-v2");
    const firstDeltaStarted = performance.now();
    await persistence.writeBatch([
      projectReplace(namespace, "project-0", "snapshot-v1", "snapshot-v2", firstDeltaRecords, "2026-08-09T00:01:00.000Z")
    ]);
    const firstDeltaWriteMs = performance.now() - firstDeltaStarted;
    console.log(JSON.stringify({ phase: "delta", objects: firstDeltaRecords.length, elapsedMs: Math.round(firstDeltaWriteMs) }));

    assert.deepEqual(await snapshotStorage(pool, namespace, "snapshot-v2"), {
      physicalObjects: 100,
      referenceObjects: 0,
      activeObjects: 10_100,
      activeSpatialPoints: 81,
      deltaDepth: 1,
      parentSnapshotId: "snapshot-v1"
    });
    const pointReadStarted = performance.now();
    assert.equal(await persistence.objectIndex?.getObject(namespace, "Asset", "project-0-object-150", tenant), null);
    assert.equal(
      (await persistence.objectIndex?.getObject(namespace, "Asset", "project-1-object-150", tenant))?.displayName,
      "project-1-object-150"
    );
    console.log(JSON.stringify({ phase: "point_reads", elapsedMs: Math.round(performance.now() - pointReadStarted) }));
    const searchDiagnostic = await searchDiagnostics(pool, namespace, "snapshot-v2", "%delta-v2%");
    console.log(JSON.stringify({ phase: "search_diagnostic", ...searchDiagnostic }));
    for (const [path, elapsedMs] of Object.entries({
      physicalSearch: searchDiagnostic.physicalMs,
      tenantLikeSearch: searchDiagnostic.likeFunctionMs,
      tenantRegexSearch: searchDiagnostic.regexFunctionMs
    })) {
      assert.ok(elapsedMs < 2_000, `${path} took ${elapsedMs}ms`);
    }
    assert.equal(searchDiagnostic.physicalMatches, 100);
    assert.equal(searchDiagnostic.likeFunctionMatches, 100);
    assert.equal(searchDiagnostic.regexFunctionMatches, 100);
    assert.deepEqual(await runtimeRoleBoundary(pool, namespace, "snapshot-v2", [
      "Asset:project-0-delta-v2-0",
      "Asset:project-1-object-150"
    ]), {
      activeObjects: 10_100,
      effectiveSampleObjects: 2,
      crossTenantObjects: 0
    });
    const serviceSearchStarted = performance.now();
    assert.equal(
      (await persistence.objectIndex?.queryObjects(namespace, { ...tenant, query: "delta", projectId: "project-0", limit: 200 }))?.records.length,
      100
    );
    console.log(JSON.stringify({ phase: "service_search", elapsedMs: Math.round(performance.now() - serviceSearchStarted) }));
    const globalSearchStarted = performance.now();
    assert.equal(
      (await persistence.objectIndex?.queryObjects(namespace, { ...tenant, query: "delta", limit: 200 }))?.records.length,
      0
    );
    const globalSearchMs = performance.now() - globalSearchStarted;
    assert.ok(globalSearchMs < 2_000, `global-scope search took ${Math.round(globalSearchMs)}ms`);
    console.log(JSON.stringify({ phase: "global_scope_search", elapsedMs: Math.round(globalSearchMs) }));

    const historicalReadStarted = performance.now();
    const oldFrame = await persistence.objectIndex?.readObjectFrame(namespace, [
      { objectTypeId: "Asset", objectId: "project-0-object-150" }
    ], "2026-08-09T00:00:30.000Z", tenant);
    const deltaFrame = await persistence.objectIndex?.readObjectFrame(namespace, [
      { objectTypeId: "Asset", objectId: "project-0-object-150" },
      { objectTypeId: "Asset", objectId: "project-1-object-150" },
      { objectTypeId: "Asset", objectId: "project-0-delta-v2-0" }
    ], "2026-08-09T00:01:30.000Z", tenant);
    assert.deepEqual(oldFrame?.records.map((record) => record.objectId), ["project-0-object-150"]);
    assert.deepEqual(deltaFrame?.records.map((record) => record.objectId).sort(), [
      "project-0-delta-v2-0",
      "project-1-object-150"
    ]);
    console.log(JSON.stringify({ phase: "historical_reads", elapsedMs: Math.round(performance.now() - historicalReadStarted) }));

    const secondDeltaRecords = projectRecords("project-0", 80, "delta-v3");
    const secondDeltaStarted = performance.now();
    await persistence.writeBatch([
      projectReplace(namespace, "project-0", "snapshot-v2", "snapshot-v3", secondDeltaRecords, "2026-08-09T00:02:00.000Z")
    ]);
    const secondDeltaWriteMs = performance.now() - secondDeltaStarted;
    const secondDeltaDiagnosticStarted = performance.now();
    assert.deepEqual(await snapshotStorage(pool, namespace, "snapshot-v3"), {
      physicalObjects: 80,
      referenceObjects: 0,
      activeObjects: 10_080,
      activeSpatialPoints: 81,
      deltaDepth: 2,
      parentSnapshotId: "snapshot-v2"
    });
    console.log(JSON.stringify({
      phase: "second_delta",
      objects: secondDeltaRecords.length,
      writeMs: Math.round(secondDeltaWriteMs),
      diagnosticMs: Math.round(performance.now() - secondDeltaDiagnosticStarted)
    }));

    process.env.PLATFORM_OBJECT_INDEX_DELTA_SQUASH_DEPTH = "2";
    process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE = "500";
    process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE = "5000";
    const squashStarted = performance.now();
    const compaction = await persistence.objectIndex?.compactSnapshots?.(namespace, {
      ...tenant,
      retainSnapshots: 1,
      limit: 10
    });
    const secondCompaction = await persistence.objectIndex?.compactSnapshots?.(namespace, {
      ...tenant,
      retainSnapshots: 1,
      limit: 10
    });
    const squashMs = performance.now() - squashStarted;
    console.log(JSON.stringify({ phase: "squash", objects: 10_080, elapsedMs: Math.round(squashMs) }));
    assert.deepEqual(compaction?.staleSnapshotIds, ["snapshot-v2"]);
    assert.deepEqual(secondCompaction?.staleSnapshotIds, ["snapshot-v1"]);
    assert.equal(compaction?.referenceRowsWritten, 10_080);
    assert.equal(compaction?.providerReferenceRowsWritten, 6);
    assert.equal(compaction?.linkReferenceRowsWritten, 0);
    assert.equal(secondCompaction?.referenceRowsWritten, 0);
    assert.equal(compaction?.storageSegmentsRetained, 0);
    assert.equal(secondCompaction?.storageSegmentsRetained, 1);
    assert.equal(compaction?.objectRowsDeleted, 100);
    assert.deepEqual(await snapshotStorage(pool, namespace, "snapshot-v3"), {
      physicalObjects: 80,
      referenceObjects: 10_080,
      activeObjects: 10_080,
      activeSpatialPoints: 81,
      deltaDepth: 0,
      parentSnapshotId: null
    });
    assert.deepEqual(await snapshotClassCounts(pool, namespace), {
      logicalSnapshots: 1,
      storageSegments: 1,
      totalSnapshots: 2
    });
    assert.equal(await scalarCount(pool, "platform_indexed_objects", namespace), 12_080);
    assert.equal(await scalarCountForSnapshot(pool, "platform_object_providers", namespace, "snapshot-v3"), 1);
    assert.deepEqual(await effectiveReferenceCounts(pool, namespace, "snapshot-v3"), {
      providers: 6,
      links: 0
    });
    const effectiveV3SampleKeys = ["Asset:project-0-delta-v3-0", "Asset:project-1-object-150"];
    assert.deepEqual(await runtimeRoleBoundary(pool, namespace, "snapshot-v3", effectiveV3SampleKeys), {
      activeObjects: 10_080,
      effectiveSampleObjects: 2,
      crossTenantObjects: 0
    });
    const compactedFrame = await persistence.objectIndex?.readObjectFrame(namespace, [
      { objectTypeId: "Asset", objectId: "project-0-delta-v3-0" },
      { objectTypeId: "Asset", objectId: "project-1-object-150" }
    ], "2026-08-09T00:02:30.000Z", tenant);
    assert.deepEqual(compactedFrame?.records.map((record) => record.objectId).sort(), [
      "project-0-delta-v3-0",
      "project-1-object-150"
    ]);

    const storageGcStarted = performance.now();
    const storageGc = await persistence.objectIndex?.compactSnapshots?.(namespace, {
      ...tenant,
      retainSnapshots: 1,
      limit: 10
    });
    const storageGcMs = performance.now() - storageGcStarted;
    console.log(JSON.stringify({ phase: "storage_segment_gc", deletedObjects: 500, elapsedMs: Math.round(storageGcMs) }));
    assert.deepEqual(storageGc?.staleSnapshotIds, []);
    assert.equal(storageGc?.referenceRowsWritten, 0);
    assert.equal(storageGc?.objectRowsDeleted, 500);
    assert.equal(await scalarCount(pool, "platform_indexed_objects", namespace), 11_580);
    const storageGcProgress = await storageSegmentGcProgress(pool, namespace);
    assert.ok(storageGcProgress.objectKeyCursor);
    assert.ok(Number.isFinite(Date.parse(storageGcProgress.scannedAt)));
    assert.deepEqual(await snapshotClassCounts(pool, namespace), {
      logicalSnapshots: 1,
      storageSegments: 1,
      totalSnapshots: 2
    });
    assert.deepEqual(await runtimeRoleBoundary(pool, namespace, "snapshot-v3", effectiveV3SampleKeys), {
      activeObjects: 10_080,
      effectiveSampleObjects: 2,
      crossTenantObjects: 0
    });

    console.log(JSON.stringify({
      kind: "object_index_project_delta_postgres_smoke",
      fullObjects: fullRecords.length,
      firstDeltaObjects: firstDeltaRecords.length,
      fullWriteMs: Math.round(fullWriteMs),
      firstDeltaWriteMs: Math.round(firstDeltaWriteMs),
      deltaToFullRatio: Number((firstDeltaWriteMs / fullWriteMs).toFixed(4)),
      activeObjectsAfterReplacement: 10_100,
      physicalObjectsWrittenByDelta: 100,
      squashedObjects: 10_080,
      storageGcBatchSize: 500,
      storageGcScanSize: 5_000,
      storageGcMs: Math.round(storageGcMs)
    }));
  } finally {
    if (previousSquashDepth === undefined) delete process.env.PLATFORM_OBJECT_INDEX_DELTA_SQUASH_DEPTH;
    else process.env.PLATFORM_OBJECT_INDEX_DELTA_SQUASH_DEPTH = previousSquashDepth;
    if (previousStorageSegmentGcBatchSize === undefined) {
      delete process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE;
    } else {
      process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_BATCH_SIZE = previousStorageSegmentGcBatchSize;
    }
    if (previousStorageSegmentGcScanSize === undefined) {
      delete process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE;
    } else {
      process.env.PLATFORM_OBJECT_INDEX_STORAGE_SEGMENT_GC_SCAN_SIZE = previousStorageSegmentGcScanSize;
    }
    await pool.query("delete from platform_active_object_links where namespace = $1", [namespace]);
    await pool.query("delete from platform_active_indexed_objects where namespace = $1", [namespace]);
    await pool.query("delete from platform_active_object_providers where namespace = $1", [namespace]);
    await pool.query("delete from platform_object_index_snapshot_object_refs where namespace = $1", [namespace]);
    await pool.query("update platform_object_index_snapshots set parent_snapshot_id = null where namespace = $1", [namespace]);
    await pool.query("delete from platform_object_index_snapshots where namespace = $1", [namespace]);
    await pool.end();
    await persistence.close();
  }
});

function objectRecords(count: number, projects: number): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const projectId = `project-${index % projects}`;
    return objectRecord(projectId, `${projectId}-object-${Math.floor(index / projects)}`, "full-v1", index);
  });
}

function projectRecords(projectId: string, count: number, marker: string): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) =>
    objectRecord(projectId, `${projectId}-${marker}-${index}`, marker, index)
  );
}

function objectRecord(projectId: string, objectId: string, marker: string, index: number): PlatformObjectRecord {
  return {
    objectTypeId: "Asset",
    objectId,
    displayName: objectId,
    properties: { marker, longitude: 100 + (index % 70) / 10, latitude: 1 + (index % 40) / 10 },
    ...(index % 100 === 0 ? {
      spatial: {
        pointBindings: [{ bindingId: "position", longitudePropertyId: "longitude", latitudePropertyId: "latitude" }]
      }
    } : {}),
    source: { dataSourceId: `dataset:${projectId}:resource`, providerId: `provider-${projectId}` },
    updatedAt: "2026-08-09T00:00:00.000Z"
  };
}

function provider(projectId: string): PlatformObjectProviderMetadata {
  return {
    id: `provider-${projectId}`,
    objectTypeId: "Asset",
    dataSourceId: `dataset:${projectId}:resource`,
    mode: "dataset",
    primaryKey: "id",
    displayField: "name",
    links: []
  };
}

function fullReplace(namespace: string, snapshotId: string, objects: PlatformObjectRecord[]): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-08-09T00:00:00.000Z";
  return {
    kind: "object-index.replace",
    ...tenant,
    namespace,
    indexedAt,
    providers: Array.from({ length: 6 }, (_, index) => provider(`project-${index}`)),
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Asset: objects.length } }
  };
}

function projectReplace(
  namespace: string,
  projectId: string,
  expectedLatestSnapshotId: string,
  snapshotId: string,
  objects: PlatformObjectRecord[],
  indexedAt: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "object-index.replace-project",
    ...tenant,
    namespace,
    projectId,
    expectedLatestSnapshotId,
    indexedAt,
    providers: [provider(projectId)],
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Asset: objects.length } }
  };
}

async function snapshotStorage(pool: pg.Pool, namespace: string, snapshotId: string) {
  const result = await pool.query(
    `select
       (select count(*)::integer from platform_indexed_objects where namespace = $1 and snapshot_id = $2) as physical_objects,
       (select count(*)::integer from platform_object_index_snapshot_object_refs
        where namespace = $1 and logical_snapshot_id = $2) as reference_objects,
       (select count(*)::integer from platform_active_indexed_objects where namespace = $1) as active_objects,
       (select count(*)::integer
        from platform_active_indexed_objects active
        join platform_indexed_object_spatial_points points
          on points.organization_id = active.organization_id and points.space_id = active.space_id
         and points.namespace = active.namespace and points.snapshot_id = active.snapshot_id
         and points.object_key = active.object_key
        where active.organization_id = 'platform' and active.space_id = 'platform-default'
          and active.namespace = $1) as active_spatial_points,
       snapshots.delta_depth,
       snapshots.parent_snapshot_id
     from platform_object_index_snapshots snapshots
     where snapshots.namespace = $1 and snapshots.snapshot_id = $2`,
    [namespace, snapshotId]
  );
  return {
    physicalObjects: Number(result.rows[0]?.physical_objects ?? 0),
    referenceObjects: Number(result.rows[0]?.reference_objects ?? 0),
    activeObjects: Number(result.rows[0]?.active_objects ?? 0),
    activeSpatialPoints: Number(result.rows[0]?.active_spatial_points ?? 0),
    deltaDepth: Number(result.rows[0]?.delta_depth ?? 0),
    parentSnapshotId: result.rows[0]?.parent_snapshot_id ? String(result.rows[0].parent_snapshot_id) : null
  };
}

async function snapshotClassCounts(pool: pg.Pool, namespace: string) {
  const result = await pool.query(
    `select
       count(*) filter (where is_storage_segment = false)::integer as logical_snapshots,
       count(*) filter (where is_storage_segment = true)::integer as storage_segments,
       count(*)::integer as total_snapshots
     from platform_object_index_snapshots where namespace = $1`,
    [namespace]
  );
  return {
    logicalSnapshots: Number(result.rows[0]?.logical_snapshots ?? 0),
    storageSegments: Number(result.rows[0]?.storage_segments ?? 0),
    totalSnapshots: Number(result.rows[0]?.total_snapshots ?? 0)
  };
}

async function storageSegmentGcProgress(pool: pg.Pool, namespace: string) {
  const result = await pool.query(
    `select payload ->> 'storageGcObjectKeyCursor' as object_key_cursor,
            payload ->> 'storageGcScannedAt' as scanned_at
     from platform_object_index_snapshots
     where namespace = $1 and is_storage_segment = true
     order by indexed_at asc, snapshot_id asc
     limit 1`,
    [namespace]
  );
  return {
    objectKeyCursor: String(result.rows[0]?.object_key_cursor ?? ""),
    scannedAt: String(result.rows[0]?.scanned_at ?? "")
  };
}

async function scalarCount(pool: pg.Pool, table: string, namespace: string): Promise<number> {
  assert.match(table, /^platform_[a-z_]+$/);
  const result = await pool.query(`select count(*)::integer as count from ${table} where namespace = $1`, [namespace]);
  return Number(result.rows[0]?.count ?? 0);
}

async function scalarCountForSnapshot(
  pool: pg.Pool,
  table: string,
  namespace: string,
  snapshotId: string
): Promise<number> {
  assert.match(table, /^platform_[a-z_]+$/);
  const result = await pool.query(
    `select count(*)::integer as count from ${table}
     where organization_id = 'platform' and space_id = 'platform-default'
       and namespace = $1 and snapshot_id = $2`,
    [namespace, snapshotId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function effectiveReferenceCounts(pool: pg.Pool, namespace: string, snapshotId: string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true)");
    await client.query("select set_config('foundry.space_id', 'platform-default', true)");
    const result = await client.query(
      `select
         (select count(*)::integer from platform_effective_object_providers(
            'platform', 'platform-default', $1, $2
          )) as providers,
         (select count(*)::integer from platform_effective_object_links(
            'platform', 'platform-default', $1, $2
          )) as links`,
      [namespace, snapshotId]
    );
    await client.query("rollback");
    return {
      providers: Number(result.rows[0]?.providers ?? 0),
      links: Number(result.rows[0]?.links ?? 0)
    };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function searchDiagnostics(pool: pg.Pool, namespace: string, snapshotId: string, pattern: string) {
  const client = await pool.connect();
  try {
    await client.query(
      "select set_config('foundry.organization_id', 'platform', false), set_config('foundry.space_id', 'platform-default', false)"
    );
    const physical = await timedCount(client,
      `select count(*)::integer as count from platform_indexed_objects
       where organization_id = $1 and space_id = $2 and namespace = $3
         and snapshot_id = $4 and search_text like $5`,
      ["platform", "platform-default", namespace, snapshotId, pattern]
    );
    // Non-leakproof text predicates intentionally cannot cross the
    // security-barrier active view. Runtime search must use the fixed
    // tenant-safe candidate functions measured below.
    const likeFunction = await timedCount(client,
      "select count(*)::integer as count from platform_search_indexed_object_keys_like($1, $2, $3)",
      [namespace, snapshotId, pattern]
    );
    const regexFunction = await timedCount(client,
      "select count(*)::integer as count from platform_search_indexed_object_keys_regex($1, $2, $3)",
      [namespace, snapshotId, "(^|[^[:alnum:]_.])delta($|[^[:alnum:]_.])"]
    );
    return {
      physicalMatches: physical.count,
      physicalMs: physical.elapsedMs,
      likeFunctionMatches: likeFunction.count,
      likeFunctionMs: likeFunction.elapsedMs,
      regexFunctionMatches: regexFunction.count,
      regexFunctionMs: regexFunction.elapsedMs
    };
  } finally {
    client.release();
  }
}

async function timedCount(client: pg.PoolClient, sql: string, params: unknown[]) {
  const waitMonitor = process.env.FOUNDRY_OBJECT_INDEX_CAPTURE_WAITS === "1"
    ? monitorPostgresWaits(Number((await client.query(
      "select pg_backend_pid()::integer as pid"
    )).rows[0]?.pid))
    : undefined;
  const started = performance.now();
  const result = await client.query(sql, params);
  const elapsedMs = Math.round(performance.now() - started);
  if (waitMonitor) {
    const waits = await waitMonitor.stop();
    console.log(JSON.stringify({
      kind: "object_index_query_waits",
      elapsedMs,
      sql: sql.replace(/\s+/g, " ").trim(),
      waits
    }));
  }
  if (process.env.FOUNDRY_OBJECT_INDEX_CAPTURE_PLANS === "1") {
    const plan = await client.query(`explain (analyze, buffers) ${sql}`, params);
    console.log(JSON.stringify({
      kind: "object_index_query_plan",
      sql: sql.replace(/\s+/g, " ").trim(),
      plan: plan.rows.map((row) => String(row["QUERY PLAN"]))
    }));
  }
  return {
    count: Number(result.rows[0]?.count ?? 0),
    elapsedMs
  };
}

function monitorPostgresWaits(pid: number) {
  const monitor = new pg.Client({ connectionString });
  let stopped = false;
  const samples = new Map<string, number>();
  const monitoring = (async () => {
    await monitor.connect();
    while (!stopped) {
      const result = await monitor.query(
        `select state, wait_event_type, wait_event, pg_blocking_pids(pid) as blocking_pids
         from pg_stat_activity where pid = $1`,
        [pid]
      );
      const row = result.rows[0];
      const key = JSON.stringify({
        state: row?.state ?? "gone",
        waitEventType: row?.wait_event_type ?? null,
        waitEvent: row?.wait_event ?? null,
        blockingPids: row?.blocking_pids ?? []
      });
      samples.set(key, (samples.get(key) ?? 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await monitor.end();
  })();
  return {
    async stop() {
      stopped = true;
      await monitoring;
      return Array.from(samples, ([sample, count]) => ({ ...JSON.parse(sample), count }));
    }
  };
}

async function runtimeRoleBoundary(
  pool: pg.Pool,
  namespace: string,
  snapshotId: string,
  sampleObjectKeys: string[]
) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role foundry_platform_app");
    await client.query(
      "select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)"
    );
    const result = await client.query(
      `select
         (select count(*)::integer from platform_active_indexed_objects
          where organization_id = 'platform' and space_id = 'platform-default' and namespace = $1) as active_objects,
         (select count(*)::integer from platform_effective_indexed_objects_by_keys(
            'platform', 'platform-default', $1, $2, $3::text[]
          )) as effective_sample_objects,
         (select count(*)::integer from platform_effective_indexed_objects_by_keys(
            'other-org', 'platform-default', $1, $2, $3::text[]
          )) as cross_tenant_objects`,
      [namespace, snapshotId, sampleObjectKeys]
    );
    await client.query("rollback");
    return {
      activeObjects: Number(result.rows[0]?.active_objects ?? 0),
      effectiveSampleObjects: Number(result.rows[0]?.effective_sample_objects ?? 0),
      crossTenantObjects: Number(result.rows[0]?.cross_tenant_objects ?? 0)
    };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_OPTIMIZATION_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("Object Index COPY, ontology binding, and retention stay bounded on PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_OPTIMIZATION_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const namespace = `object-index-optimization-smoke-${Date.now()}`;
  const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const pool = new pg.Pool({ connectionString });
  const records = objectRecords(20_000);
  try {
    const fullStarted = performance.now();
    await persistence.writeBatch([replace(namespace, "snapshot-v1", "ontology-v1", "content-v1", records)]);
    const fullWriteMs = performance.now() - fullStarted;

    const bindStarted = performance.now();
    await persistence.writeBatch([{
      kind: "object-index.bind-ontology",
      namespace,
      expectedLatestSnapshotId: "snapshot-v1",
      ontologyVersionId: "ontology-v2",
      contentSignature: "content-v1",
      boundAt: "2026-08-09T00:01:00.000Z"
    }]);
    const ontologyBindMs = performance.now() - bindStarted;

    const afterBind = await storageCounts(pool, namespace);
    assert.deepEqual(afterBind, {
      snapshots: 1,
      objects: records.length,
      activeBindings: 1
    });
    const rebound = await persistence.objectIndex?.getLatestSnapshot(namespace);
    assert.equal(rebound?.snapshotId, "snapshot-v1");
    assert.equal(rebound?.ontologyVersionId, "ontology-v2");
    assert.equal(rebound?.contentSignature, "content-v1");

    const changedRecords = [...records];
    changedRecords[0] = { ...changedRecords[0]!, displayName: "changed" };
    await persistence.writeBatch([replace(namespace, "snapshot-v3", "ontology-v3", "content-v3", changedRecords)]);
    assert.equal((await storageCounts(pool, namespace)).snapshots, 2);
    const compaction = await persistence.objectIndex?.compactSnapshots?.(namespace, {
      retainSnapshots: 1,
      limit: 10
    });
    assert.deepEqual(compaction?.staleSnapshotIds, ["snapshot-v1"]);
    assert.deepEqual(await storageCounts(pool, namespace), {
      snapshots: 1,
      objects: records.length,
      activeBindings: 1
    });

    console.log(JSON.stringify({
      kind: "object_index_optimization_postgres_smoke",
      objects: records.length,
      fullWriteMs: Math.round(fullWriteMs),
      ontologyBindMs: Math.round(ontologyBindMs),
      bindToFullRatio: Number((ontologyBindMs / fullWriteMs).toFixed(4))
    }));
  } finally {
    await pool.query(
      "delete from platform_active_object_links where namespace = $1",
      [namespace]
    );
    await pool.query(
      "delete from platform_active_indexed_objects where namespace = $1",
      [namespace]
    );
    await pool.query(
      "delete from platform_active_object_providers where namespace = $1",
      [namespace]
    );
    await pool.query(
      "delete from platform_object_index_snapshots where namespace = $1",
      [namespace]
    );
    await pool.end();
    await persistence.close();
  }
});

function objectRecords(count: number): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    objectTypeId: `Type-${index % 89}`,
    objectId: `object-${index}`,
    displayName: index === 1 ? "tab\tline\nslash\\" : `Object ${index}`,
    properties: {
      district: "Hong Kong",
      value: index,
      description: `bounded-copy-row-${index}`
    },
    source: {
      dataSourceId: `dataset:project-${index % 8}:resource`,
      providerId: `provider-${index % 8}`
    },
    updatedAt: "2026-08-09T00:00:00.000Z"
  }));
}

function replace(
  namespace: string,
  snapshotId: string,
  ontologyVersionId: string,
  contentSignature: string,
  objects: PlatformObjectRecord[]
): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-08-09T00:00:00.000Z";
  const objectTypes = Object.fromEntries(Array.from({ length: 89 }, (_, index) => [
    `Type-${index}`,
    objects.filter((record) => record.objectTypeId === `Type-${index}`).length
  ]));
  return {
    kind: "object-index.replace",
    namespace,
    indexedAt,
    providers: [],
    objects,
    links: [],
    snapshot: {
      snapshotId,
      indexedAt,
      ontologyVersionId,
      contentSignature,
      totalObjects: objects.length,
      totalLinks: 0,
      objectTypes
    }
  };
}

async function storageCounts(pool: pg.Pool, namespace: string) {
  const result = await pool.query(
    `select
       (select count(*)::int from platform_object_index_snapshots where namespace = $1) as snapshots,
       (select count(*)::int from platform_indexed_objects where namespace = $1) as objects,
       (select count(*)::int from platform_object_index_ontology_bindings where namespace = $1 and is_active) as active_bindings`,
    [namespace]
  );
  return {
    snapshots: Number(result.rows[0]?.snapshots ?? 0),
    objects: Number(result.rows[0]?.objects ?? 0),
    activeBindings: Number(result.rows[0]?.active_bindings ?? 0)
  };
}

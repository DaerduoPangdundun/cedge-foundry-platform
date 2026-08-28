import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import type { PlatformObjectProviderMetadata, PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_CONCURRENCY_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const migrationConnectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL;

test("project Object Index publishes are namespace-scoped, fenced, and atomic on PostgreSQL", {
  skip: enabled && connectionString && migrationConnectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_CONCURRENCY_POSTGRES_SMOKE=1 with disposable runtime and migration database URLs."
}, async () => {
  assert.ok(connectionString);
  assert.ok(migrationConnectionString);
  const suffix = Date.now();
  const raceNamespace = `object-index-race-${suffix}`;
  const blockedNamespace = `object-index-blocked-${suffix}`;
  const independentNamespace = `object-index-independent-${suffix}`;
  const faultNamespace = `object-index-fault-${suffix}`;
  const namespaces = [raceNamespace, blockedNamespace, independentNamespace, faultNamespace];
  const first = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const second = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const pool = new pg.Pool({ connectionString });
  const migrationPool = new pg.Pool({ connectionString: migrationConnectionString });
  try {
    await Promise.all(namespaces.map((namespace) => first.writeBatch([
      fullReplace(namespace, "snapshot-base", baseRecords(400))
    ])));

    const sameBaseResults = await Promise.allSettled([
      first.writeBatch([projectReplace(
        raceNamespace, "snapshot-base", "snapshot-race-a", projectRecords("project-0", 50, "race-a")
      )]),
      second.writeBatch([projectReplace(
        raceNamespace, "snapshot-base", "snapshot-race-b", projectRecords("project-0", 60, "race-b")
      )])
    ]);
    const fulfilled = sameBaseResults.filter((result) => result.status === "fulfilled");
    const rejected = sameBaseResults.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1, "exactly one same-base project publish must commit");
    assert.equal(rejected.length, 1, "the stale same-base project publish must be fenced");
    assert.match(String((rejected[0] as PromiseRejectedResult).reason), /base changed/);
    const raceState = await namespaceState(pool, raceNamespace);
    assert.equal(raceState.snapshots, 2);
    assert.equal(raceState.latestSnapshots, 1);
    assert.ok(["snapshot-race-a", "snapshot-race-b"].includes(raceState.latestSnapshotId));
    assert.ok([250, 260].includes(raceState.activeObjects));
    assert.equal(raceState.latestTotalObjects, raceState.activeObjects);

    const blocker = await pool.connect();
    try {
      await blocker.query("begin");
      await blocker.query(
        `select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))`,
        ["platform", "platform-default", blockedNamespace]
      );
      const blockedWrite = first.writeBatch([projectReplace(
        blockedNamespace, "snapshot-base", "snapshot-blocked-v2", projectRecords("project-0", 40, "blocked")
      )]);
      const independentWrite = second.writeBatch([projectReplace(
        independentNamespace, "snapshot-base", "snapshot-independent-v2", projectRecords("project-0", 40, "independent")
      )]);
      const independentOutcome = await Promise.race([
        independentWrite.then(() => "committed"),
        delay(2_000).then(() => "timeout")
      ]);
      assert.equal(independentOutcome, "committed", "another namespace must not wait on the blocked namespace lock");
      const blockedOutcome = await Promise.race([
        blockedWrite.then(() => "committed"),
        delay(100).then(() => "blocked")
      ]);
      assert.equal(blockedOutcome, "blocked", "the matching namespace must honor its transaction lock");
      await blocker.query("commit");
      await blockedWrite;
    } finally {
      try {
        await blocker.query("rollback");
      } finally {
        blocker.release();
      }
    }
    assert.equal((await namespaceState(pool, blockedNamespace)).latestSnapshotId, "snapshot-blocked-v2");
    assert.equal((await namespaceState(pool, independentNamespace)).latestSnapshotId, "snapshot-independent-v2");

    await installFailureTrigger(migrationPool);
    try {
      await assert.rejects(
        first.writeBatch([projectReplace(
          faultNamespace, "snapshot-base", "snapshot-failed", projectRecords("project-0", 30, "failed")
        )]),
        /injected Object Index locator failure/
      );
    } finally {
      await removeFailureTrigger(migrationPool);
    }
    assert.deepEqual(await namespaceState(pool, faultNamespace), {
      snapshots: 1,
      latestSnapshots: 1,
      latestSnapshotId: "snapshot-base",
      latestTotalObjects: 400,
      activeObjects: 400,
      failedSnapshotObjects: 0
    });
  } finally {
    await removeFailureTrigger(migrationPool).catch(() => undefined);
    for (const namespace of namespaces) await cleanupNamespace(migrationPool, namespace);
    await migrationPool.end();
    await pool.end();
    await first.close();
    await second.close();
  }
});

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

function record(projectId: string, objectId: string, marker: string): PlatformObjectRecord {
  return {
    objectTypeId: "Asset",
    objectId,
    displayName: objectId,
    properties: { marker },
    source: { dataSourceId: `dataset:${projectId}:resource`, providerId: `provider-${projectId}` },
    updatedAt: "2026-08-10T00:00:00.000Z"
  };
}

function baseRecords(count: number): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const projectId = `project-${index % 2}`;
    return record(projectId, `${projectId}-base-${Math.floor(index / 2)}`, "base");
  });
}

function projectRecords(projectId: string, count: number, marker: string): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => record(projectId, `${projectId}-${marker}-${index}`, marker));
}

function fullReplace(namespace: string, snapshotId: string, objects: PlatformObjectRecord[]): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-08-10T00:00:00.000Z";
  return {
    kind: "object-index.replace",
    namespace,
    indexedAt,
    providers: [provider("project-0"), provider("project-1")],
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Asset: objects.length } }
  };
}

function projectReplace(
  namespace: string,
  expectedLatestSnapshotId: string,
  snapshotId: string,
  objects: PlatformObjectRecord[]
): PlatformPersistenceWriteOperation {
  const indexedAt = "2026-08-10T00:01:00.000Z";
  return {
    kind: "object-index.replace-project",
    namespace,
    projectId: "project-0",
    expectedLatestSnapshotId,
    indexedAt,
    providers: [provider("project-0")],
    objects,
    links: [],
    snapshot: { snapshotId, indexedAt, totalObjects: objects.length, totalLinks: 0, objectTypes: { Asset: objects.length } }
  };
}

async function namespaceState(pool: pg.Pool, namespace: string) {
  const result = await pool.query(
    `select
       (select count(*)::integer from platform_object_index_snapshots where namespace = $1) as snapshots,
       (select count(*)::integer from platform_object_index_snapshots where namespace = $1 and is_latest) as latest_snapshots,
       (select snapshot_id from platform_object_index_snapshots where namespace = $1 and is_latest) as latest_snapshot_id,
       (select total_objects from platform_object_index_snapshots where namespace = $1 and is_latest) as latest_total_objects,
       (select count(*)::integer from platform_active_indexed_objects where namespace = $1) as active_objects,
       (select count(*)::integer from platform_indexed_objects where namespace = $1 and snapshot_id = 'snapshot-failed') as failed_snapshot_objects`,
    [namespace]
  );
  return {
    snapshots: Number(result.rows[0]?.snapshots ?? 0),
    latestSnapshots: Number(result.rows[0]?.latest_snapshots ?? 0),
    latestSnapshotId: String(result.rows[0]?.latest_snapshot_id ?? ""),
    latestTotalObjects: Number(result.rows[0]?.latest_total_objects ?? 0),
    activeObjects: Number(result.rows[0]?.active_objects ?? 0),
    failedSnapshotObjects: Number(result.rows[0]?.failed_snapshot_objects ?? 0)
  };
}

async function installFailureTrigger(pool: pg.Pool): Promise<void> {
  await removeFailureTrigger(pool);
  await pool.query(`
    create function platform_test_fail_object_index_locator()
    returns trigger language plpgsql as $$
    begin
      if new.namespace like 'object-index-fault-%' then
        raise exception 'injected Object Index locator failure';
      end if;
      return new;
    end
    $$;
    create trigger platform_test_fail_object_index_locator
    before insert on platform_active_indexed_objects
    for each row execute function platform_test_fail_object_index_locator()
  `);
}

async function removeFailureTrigger(pool: pg.Pool): Promise<void> {
  await pool.query(`
    drop trigger if exists platform_test_fail_object_index_locator on platform_active_indexed_objects;
    drop function if exists platform_test_fail_object_index_locator()
  `);
}

async function cleanupNamespace(pool: pg.Pool, namespace: string): Promise<void> {
  await pool.query("delete from platform_active_object_links where namespace = $1", [namespace]);
  await pool.query("delete from platform_active_indexed_objects where namespace = $1", [namespace]);
  await pool.query("delete from platform_active_object_providers where namespace = $1", [namespace]);
  await pool.query("update platform_object_index_snapshots set parent_snapshot_id = null where namespace = $1", [namespace]);
  await pool.query("delete from platform_object_index_snapshots where namespace = $1", [namespace]);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

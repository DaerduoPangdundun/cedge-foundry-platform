import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import pg from "pg";
import type { PlatformProjectResourceFileBlob } from "../../../../platform/projects/platform_project_resource_file_persistence.js";
import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";

const enabled = process.env.FOUNDRY_PROJECT_RESOURCE_FILE_COMPACTION_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const migrationConnectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL;

test("project resource file compaction is bounded, branch-safe, and resource-concurrent", {
  skip: enabled && connectionString && migrationConnectionString
    ? false
    : "Set FOUNDRY_PROJECT_RESOURCE_FILE_COMPACTION_POSTGRES_SMOKE=1 with disposable runtime and migration database URLs."
}, async () => {
  assert.ok(connectionString);
  assert.ok(migrationConnectionString);
  const suffix = Date.now();
  const namespace = `project-file-compaction-${suffix}`;
  const projectId = `project-${suffix}`;
  const branchResourceId = `branch-resource-${suffix}`;
  const independentResourceId = `independent-resource-${suffix}`;
  const scaleResourceId = `scale-resource-${suffix}`;
  const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
  const migrationPool = new pg.Pool({ connectionString: migrationConnectionString });
  const runtimePool = new pg.Pool({ connectionString });
  let lockClient: pg.PoolClient | undefined;
  try {
    await persistence.writeBatch([replace(namespace, projectId, branchResourceId, "base", at(0), [file("base")])]);
    await persistence.writeBatch([append(namespace, projectId, branchResourceId, "review-tip", at(1), [file("review")])]);
    const review = await persistence.projectResourceFiles.createBranch?.(
      namespace,
      projectId,
      branchResourceId,
      tenant({ branchName: "review", transactionId: "review-tip", createdBy: "reviewer", createdAt: at(2) })
    );
    assert.equal(review?.transactionId, "review-tip");
    await persistence.writeBatch([append(namespace, projectId, branchResourceId, "master-only", at(3), [file("master")])]);
    await persistence.writeBatch([compact(namespace, projectId, branchResourceId, "compact-one", at(4))]);

    assert.deepEqual(
      await fileIds(persistence, namespace, projectId, branchResourceId, { branchName: "review" }),
      ["base", "review"]
    );
    assert.deepEqual(
      await fileIds(persistence, namespace, projectId, branchResourceId),
      ["base", "master", "review"]
    );
    assert.deepEqual(await transactionIds(runtimePool, namespace, projectId, branchResourceId), [
      "base",
      "compact-one",
      "review-tip"
    ]);

    lockClient = await migrationPool.connect();
    await lockClient.query("begin");
    await lockClient.query(
      `select pg_advisory_xact_lock(
         hashtext($1),
         hashtext($2 || ':' || $3 || ':' || $4 || ':' || $5 || ':project-resource-files')
       )`,
      ["platform", "platform-default", namespace, projectId, branchResourceId]
    );
    let compactSettled = false;
    let appendSettled = false;
    const blockedCompact = persistence.writeBatch([
      compact(namespace, projectId, branchResourceId, "compact-two", at(5))
    ]).finally(() => { compactSettled = true; });
    const blockedAppend = persistence.writeBatch([
      append(namespace, projectId, branchResourceId, "same-resource-append", at(6), [file("same-resource")])
    ]).finally(() => { appendSettled = true; });
    await delay(100);
    assert.equal(compactSettled, false);
    assert.equal(appendSettled, false);

    const independentStarted = performance.now();
    await Promise.race([
      persistence.writeBatch([
        append(namespace, projectId, independentResourceId, "independent", at(7), [file("independent")])
      ]),
      delay(2_000).then(() => { throw new Error("independent resource write was blocked by another resource lock"); })
    ]);
    const independentMs = Math.round(performance.now() - independentStarted);
    await lockClient.query("commit");
    lockClient.release();
    lockClient = undefined;
    await Promise.all([blockedCompact, blockedAppend]);

    const activeIds = await fileIds(persistence, namespace, projectId, branchResourceId);
    const masterIds = await fileIds(persistence, namespace, projectId, branchResourceId, { branchName: "master" });
    assert.deepEqual(masterIds, activeIds);
    assert.deepEqual(activeIds, ["base", "master", "review", "same-resource"]);
    assert.deepEqual(
      await fileIds(persistence, namespace, projectId, branchResourceId, { branchName: "review" }),
      ["base", "review"]
    );

    const scaleRows = 50_000;
    await seedActiveRows(migrationPool, namespace, projectId, scaleResourceId, scaleRows);
    const heapBefore = process.memoryUsage().heapUsed;
    const scaleStarted = performance.now();
    await persistence.writeBatch([
      compact(namespace, projectId, scaleResourceId, "scale-compact", at(8))
    ]);
    const scaleMs = Math.round(performance.now() - scaleStarted);
    const heapGrowthBytes = Math.max(0, process.memoryUsage().heapUsed - heapBefore);
    const scaleState = await scaleCompactionState(runtimePool, namespace, projectId, scaleResourceId);
    assert.deepEqual(scaleState, { fileCount: scaleRows, manifests: scaleRows });
    assert.ok(scaleMs < 10_000, `SQL-side compaction took ${scaleMs}ms`);
    assert.ok(heapGrowthBytes < 64 * 1024 * 1024, `SQL-side compaction grew the Node heap by ${heapGrowthBytes} bytes`);

    console.log(JSON.stringify({
      kind: "project_resource_file_compaction_postgres_smoke",
      branchHistoryPreserved: true,
      sameResourceSerialized: true,
      independentResourceMs: independentMs,
      scaleRows,
      scaleMs,
      heapGrowthBytes
    }));
  } finally {
    if (lockClient) {
      await lockClient.query("rollback").catch(() => undefined);
      lockClient.release();
    }
    await cleanup(migrationPool, namespace);
    await Promise.all([persistence.close(), runtimePool.end(), migrationPool.end()]);
  }
});

function tenant<T extends object>(value: T): T & { organizationId: string; spaceId: string } {
  return { ...value, organizationId: "platform", spaceId: "platform-default" };
}

function at(offset: number): string {
  return new Date(Date.UTC(2026, 7, 10, 1, 0, offset)).toISOString();
}

function file(id: string): PlatformProjectResourceFileBlob {
  return {
    projectId: "ignored",
    resourceId: "ignored",
    fileId: id,
    fileName: `${id}.txt`,
    sizeBytes: id.length,
    sha256: `sha-${id}`,
    createdAt: at(0),
    createdBy: "storage-smoke",
    content: Buffer.alloc(0),
    storage: { kind: "blob-ref", blobRef: `smoke://${id}`, metadata: { smoke: true } }
  };
}

function replace(
  namespace: string, projectId: string, resourceId: string, transactionId: string,
  committedAt: string, files: PlatformProjectResourceFileBlob[]
): PlatformPersistenceWriteOperation {
  return tenant({ kind: "project-resource-files.replace", namespace, projectId, resourceId, transactionId, committedAt, files });
}

function append(
  namespace: string, projectId: string, resourceId: string, transactionId: string,
  committedAt: string, files: PlatformProjectResourceFileBlob[]
): PlatformPersistenceWriteOperation {
  return tenant({ kind: "project-resource-files.append", namespace, projectId, resourceId, transactionId, committedAt, files });
}

function compact(
  namespace: string, projectId: string, resourceId: string, transactionId: string, committedAt: string
): PlatformPersistenceWriteOperation {
  return tenant({
    kind: "project-resource-files.compact",
    namespace,
    projectId,
    resourceId,
    transactionId,
    committedAt,
    compactedBy: "storage-smoke"
  });
}

async function fileIds(
  persistence: PostgresPlatformPersistenceService,
  namespace: string,
  projectId: string,
  resourceId: string,
  options: { branchName?: string } = {}
): Promise<string[]> {
  const page = await persistence.projectResourceFiles.listFiles(
    namespace, projectId, resourceId, tenant({ limit: 100, ...options })
  );
  return page.files.map((entry) => entry.fileId).sort();
}

async function transactionIds(pool: pg.Pool, namespace: string, projectId: string, resourceId: string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)");
    const result = await client.query(
      `select transaction_id from platform_project_resource_file_transactions
       where organization_id = 'platform' and space_id = 'platform-default'
         and namespace = $1 and project_id = $2 and resource_id = $3
       order by transaction_id`,
      [namespace, projectId, resourceId]
    );
    await client.query("rollback");
    return result.rows.map((row) => String(row.transaction_id));
  } finally {
    client.release();
  }
}

async function seedActiveRows(pool: pg.Pool, namespace: string, projectId: string, resourceId: string, rows: number) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)");
    await client.query(
      `insert into platform_project_resource_files
      (organization_id, space_id, namespace, project_id, resource_id, file_id, file_name,
       size_bytes, sha256, storage_kind, blob_ref, blob_metadata, content, created_at, created_by)
     select 'platform', 'platform-default', $1, $2, $3,
            'scale-' || series, 'scale-' || series || '.bin', series,
            md5(series::text), 'blob-ref', 'smoke://scale/' || series, '{}'::jsonb, null,
            $4::timestamptz + series * interval '1 microsecond', 'storage-smoke'
     from generate_series(1, $5::integer) series`,
      [namespace, projectId, resourceId, at(0), rows]
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function scaleCompactionState(pool: pg.Pool, namespace: string, projectId: string, resourceId: string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)");
    const result = await client.query(
      `select
       (select file_count::integer from platform_project_resource_file_transactions
        where organization_id = 'platform' and space_id = 'platform-default'
          and namespace = $1 and project_id = $2 and resource_id = $3 and transaction_id = 'scale-compact') as file_count,
       (select count(*)::integer from platform_project_resource_file_manifests
        where organization_id = 'platform' and space_id = 'platform-default'
          and namespace = $1 and project_id = $2 and resource_id = $3 and transaction_id = 'scale-compact') as manifests`,
      [namespace, projectId, resourceId]
    );
    await client.query("rollback");
    return { fileCount: Number(result.rows[0]?.file_count), manifests: Number(result.rows[0]?.manifests) };
  } finally {
    client.release();
  }
}

async function cleanup(pool: pg.Pool, namespace: string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('foundry.organization_id', 'platform', true), set_config('foundry.space_id', 'platform-default', true)");
    for (const table of [
      "platform_project_resource_file_branches",
      "platform_project_resource_file_manifests",
      "platform_project_resource_file_transactions",
      "platform_project_resource_file_transaction_refs",
      "platform_project_resource_file_summary",
      "platform_project_resource_files"
    ]) {
      await client.query(`delete from ${table} where organization_id = 'platform' and space_id = 'platform-default' and namespace = $1`, [namespace]);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

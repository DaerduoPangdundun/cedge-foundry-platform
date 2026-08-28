import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import { platformDatabaseUrl } from "../../core/persistence/postgres/platform_persistence_postgres.js";
import {
  activatePostgresDataConnectionMirrorGeneration,
  PostgresDataConnectionMirrorDatasetPersistence,
  PostgresDataConnectionMirrorGenerationPersistence
} from "../../core/persistence/postgres/domains/platform_persistence_postgres_data_connection.js";
import { writeBatchTransactionGuardStatements } from "../../core/persistence/postgres/platform_persistence_postgres_model.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_DATA_CONNECTION_POSTGRES_TEST === "1";
const suffix = randomUUID();
const schemaName = `mirror_generation_it_${suffix.replace(/-/gu, "")}`;
const tenant = { organizationId: `mirror-generation-org-${suffix}`, spaceId: `mirror-generation-space-${suffix}` };
const namespace = `mirror-generation-test-${suffix}`;
const mirrorId = "mirror-one";
const datasetId = "dataset-one";
let pool: pg.Pool | undefined;
let adminPool: pg.Pool | undefined;
let generations: PostgresDataConnectionMirrorGenerationPersistence | undefined;
let dataset: PostgresDataConnectionMirrorDatasetPersistence | undefined;
let previousDatasetKernelCopy: string | undefined;

describe("PostgreSQL immutable mirror generation atomicity", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_DATA_CONNECTION_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL to run this gate."
}, () => {
  before(async () => {
    const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL || platformDatabaseUrl();
    if (!connectionString) throw new Error("PostgreSQL database URL is required.");
    adminPool = new pg.Pool({ connectionString, max: 1 });
    await installIsolatedGenerationSchema(adminPool);
    previousDatasetKernelCopy = process.env.PLATFORM_POSTGRES_DATASET_KERNEL_COPY;
    process.env.PLATFORM_POSTGRES_DATASET_KERNEL_COPY = "0";
    pool = new pg.Pool({ connectionString, max: 2, options: `-c search_path=${schemaName},public` });
    generations = new PostgresDataConnectionMirrorGenerationPersistence(pool, async () => undefined);
    dataset = new PostgresDataConnectionMirrorDatasetPersistence(pool, async () => undefined);
  });

  after(async () => {
    await cleanup();
    await pool?.end();
    if (adminPool) await adminPool.query(`drop schema if exists "${schemaName}" cascade`);
    await adminPool?.end();
    if (previousDatasetKernelCopy === undefined) delete process.env.PLATFORM_POSTGRES_DATASET_KERNEL_COPY;
    else process.env.PLATFORM_POSTGRES_DATASET_KERNEL_COPY = previousDatasetKernelCopy;
  });

  it("keeps partial rows invisible, flips one head atomically, and rejects stale CAS activation", async () => {
    assert.ok(generations);

    const first = await generations.begin(beginInput("generation-a", "run-a", 1));
    assert.equal(first.baseGenerationId, undefined);
    await generations.stageRows(stageInput("generation-a", event("generation-a", "run-a", "row-a", "alpha")));
    assert.deepEqual(await activeRows(), []);
    await generations.seal(sealInput("generation-a"));
    assert.deepEqual(await activeRows(), []);
    await activate(activateOperation("generation-a"));
    assert.deepEqual((await activeRows()).map((row) => row.rowId), ["row-a"]);

    const second = await generations.begin(beginInput("generation-b", "run-b", 1));
    const stale = await generations.begin(beginInput("generation-stale", "run-stale", 1));
    assert.equal(second.baseGenerationId, "generation-a");
    assert.equal(stale.baseGenerationId, "generation-a");
    await generations.stageRows(stageInput("generation-b", event("generation-b", "run-b", "row-b", "bravo")));
    await generations.stageRows(stageInput("generation-stale", event("generation-stale", "run-stale", "row-c", "charlie")));
    await generations.seal(sealInput("generation-b"));
    await generations.seal(sealInput("generation-stale"));

    assert.deepEqual((await activeRows()).map((row) => row.rowId), ["row-a"]);
    await activate(activateOperation("generation-b", "generation-a"));
    assert.deepEqual((await activeRows()).map((row) => row.rowId), ["row-b"]);
    await assert.rejects(
      activate(activateOperation("generation-stale", "generation-a")),
      /changed while generation generation-stale was staging/u
    );
    assert.deepEqual((await activeRows()).map((row) => row.rowId), ["row-b"]);
  });

  it("aborts staged state without exposing it", async () => {
    assert.ok(generations);
    await generations.begin(beginInput("generation-abort", "run-abort", 1));
    await generations.stageRows(stageInput("generation-abort", event("generation-abort", "run-abort", "row-z", "zulu")));
    await generations.abort({ ...identity("generation-abort"), abortedAt: new Date().toISOString() });
    assert.deepEqual((await activeRows()).map((row) => row.rowId), ["row-b"]);
  });

  it("rejects direct sealed-child mutation while preserving parent cascade retirement", async () => {
    assert.ok(generations);
    assert.ok(pool);
    await generations.begin(beginInput("generation-guard", "run-guard", 1));
    await generations.stageRows(
      stageInput("generation-guard", event("generation-guard", "run-guard", "row-guard", "guarded"))
    );
    await generations.seal(sealInput("generation-guard"));

    await assert.rejects(
      tenantQuery(
        `update platform_data_connection_mirror_generation_events
            set event_digest = event_digest
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5`,
        [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-guard"]
      ),
      /sealed generation children are immutable/u
    );
    await assert.rejects(
      tenantQuery(
        `delete from platform_data_connection_mirror_generation_rows
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5`,
        [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-guard"]
      ),
      /sealed generation children are immutable/u
    );
    await assert.rejects(
      tenantQuery(
        `update platform_data_connection_mirror_generations
            set status = 'staging'
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5`,
        [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-guard"]
      ),
      /cannot transition from sealed to staging/u
    );

    await tenantQuery(
      `delete from platform_data_connection_mirror_generations
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-guard"]
    );
    const remaining = await tenantQuery(
      `select count(*)::integer as records
         from platform_data_connection_mirror_generation_events
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-guard"]
    );
    assert.equal(remaining.rows[0]?.records, 0);
  });

  it("resumes and finalizes a generation left frozen by an interrupted seal", async () => {
    assert.ok(generations);
    await generations.begin(beginInput("generation-resume", "run-resume", 1));
    await generations.stageRows(
      stageInput("generation-resume", event("generation-resume", "run-resume", "row-resume", "recoverable"))
    );
    const input = sealInput("generation-resume");
    await tenantQuery(
      `update platform_data_connection_mirror_generations
          set status = 'sealed', active_view_content_digest = $6, sealed_at = $7::timestamptz
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        mirrorId,
        "generation-resume",
        input.activeViewContentDigest,
        input.sealedAt
      ]
    );

    const resumed = await generations.seal(input);
    assert.equal(resumed.status, "sealed");
    assert.equal(resumed.publishEventCount, 1);
    assert.match(resumed.rowEventRecordIdsDigest ?? "", /^dataset-kernel-row-event-record-ids:/u);
  });

  it("serializes direct child writes against the staging-to-sealed transition", async () => {
    assert.ok(generations);
    assert.ok(pool);
    await generations.begin(beginInput("generation-race", "run-race", 1));
    await generations.stageRows(
      stageInput("generation-race", event("generation-race", "run-race", "row-race", "serialized"))
    );

    const childClient = await pool.connect();
    const freezeClient = await pool.connect();
    try {
      await childClient.query("begin");
      await setTenantContext(childClient);
      await childClient.query(
        `update platform_data_connection_mirror_generation_events
            set event_digest = event_digest
          where organization_id = $1 and space_id = $2 and namespace = $3
            and mirror_id = $4 and generation_id = $5`,
        [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-race"]
      );

      await freezeClient.query("begin");
      await setTenantContext(freezeClient);
      await freezeClient.query("set local lock_timeout = '200ms'");
      await assert.rejects(
        freezeClient.query(
          `update platform_data_connection_mirror_generations
              set status = 'sealed'
            where organization_id = $1 and space_id = $2 and namespace = $3
              and mirror_id = $4 and generation_id = $5`,
          [tenant.organizationId, tenant.spaceId, namespace, mirrorId, "generation-race"]
        ),
        /lock timeout/u
      );
    } finally {
      await freezeClient.query("rollback").catch(() => undefined);
      await childClient.query("rollback").catch(() => undefined);
      freezeClient.release();
      childClient.release();
    }

    const sealed = await generations.seal(sealInput("generation-race"));
    assert.equal(sealed.status, "sealed");
  });
});

function identity(generationId: string) {
  return { ...tenant, namespace, mirrorId, generationId };
}

function beginInput(generationId: string, runId: string, expectedRowCount: number) {
  const createdAt = new Date().toISOString();
  return {
    ...identity(generationId),
    runId,
    targetDatasetId: datasetId,
    expectedRowCount,
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + 60 * 60 * 1000).toISOString()
  };
}

function stageInput(generationId: string, rowEvent: DataConnectionMirroredDatasetRowEventRecord) {
  return { ...identity(generationId), events: [rowEvent] };
}

function sealInput(generationId: string) {
  return { ...identity(generationId), activeViewContentDigest: `digest:${generationId}`, sealedAt: new Date().toISOString() };
}

function activateOperation(generationId: string, expectedBaseGenerationId?: string) {
  return {
    kind: "data-connection.mirror-generation.activate" as const,
    ...identity(generationId),
    ...(expectedBaseGenerationId ? { expectedBaseGenerationId } : {}),
    activatedAt: new Date().toISOString()
  };
}

function event(
  generationId: string,
  runId: string,
  rowId: string,
  value: string
): DataConnectionMirroredDatasetRowEventRecord {
  const committedAt = new Date().toISOString();
  return {
    eventId: `event:${generationId}:${rowId}`,
    rowId,
    mirrorId,
    runId,
    sourceId: "source-one",
    sourcePrimaryKey: rowId,
    operation: "upsert",
    targetDatasetId: datasetId,
    contentDigest: `content:${value}`,
    payload: { id: rowId, value },
    committedAt,
    ingestedAt: committedAt,
    diagnostics: [],
    provenance: { provider: "source_mirror", registryVersion: "integration-test", sourceSystem: "test" }
  };
}

async function activeRows() {
  assert.ok(dataset);
  return dataset.listRows(namespace, 100, {
    ...tenant,
    mirrorId,
    active: true
  });
}

async function cleanup(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
      [tenant.organizationId, tenant.spaceId]
    );
    await client.query(
      "delete from platform_data_connection_mirror_heads where organization_id = $1 and space_id = $2 and namespace = $3",
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    await client.query(
      "delete from platform_data_connection_mirror_generations where organization_id = $1 and space_id = $2 and namespace = $3",
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function activate(operation: ReturnType<typeof activateOperation>): Promise<void> {
  assert.ok(pool);
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
    await activatePostgresDataConnectionMirrorGeneration(client, operation);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function tenantQuery(sql: string, params: unknown[]): Promise<pg.QueryResult> {
  assert.ok(pool);
  const client = await pool.connect();
  try {
    await client.query("begin");
    await setTenantContext(client);
    const result = await client.query(sql, params);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function setTenantContext(client: pg.PoolClient): Promise<void> {
  await client.query(
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    [tenant.organizationId, tenant.spaceId]
  );
}

async function installIsolatedGenerationSchema(target: pg.Pool): Promise<void> {
  if (!/^mirror_generation_it_[a-f0-9]{32}$/u.test(schemaName)) throw new Error("Unsafe integration schema name.");
  await target.query(`create schema "${schemaName}"`);
  const moduleSql = await readFile(
    join(process.cwd(), "apps/api/schema/baseline/94_data_connection_mirror_generations.sql"),
    "utf8"
  );
  const migrationMarker = "-- One-time, non-destructive migration";
  const migrationOffset = moduleSql.indexOf(migrationMarker);
  if (migrationOffset < 0) throw new Error("Mirror generation schema marker is missing.");
  const isolatedSql = moduleSql.slice(0, migrationOffset);
  const client = await target.connect();
  try {
    await client.query(`set search_path to "${schemaName}", public`);
    await client.query(`create table platform_dataset_kernel_primitives (
      organization_id text not null,
      space_id text not null,
      namespace text not null,
      primitive_type text not null,
      primitive_id text not null,
      payload jsonb not null,
      created_at timestamptz not null,
      updated_at timestamptz not null,
      primary key (organization_id, space_id, namespace, primitive_type, primitive_id)
    )`);
    await client.query(`create table platform_record_summary (
      organization_id text not null,
      space_id text not null,
      namespace text not null,
      area text not null,
      record_type text not null,
      records bigint not null,
      latest_updated_at timestamptz not null,
      refreshed_at timestamptz not null,
      primary key (organization_id, space_id, namespace, area, record_type)
    )`);
    await client.query(isolatedSql);
    const sealGuardSql = await readFile(
      join(process.cwd(), "apps/api/schema/baseline/99_data_connection_mirror_generation_seal_guard.sql"),
      "utf8"
    );
    await client.query(sealGuardSql);
  } finally {
    client.release();
  }
}

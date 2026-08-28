import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PostgresDataConnectionMirrorGenerationPersistence } from "../domains/platform_persistence_postgres_data_connection_mirror_generations.js";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const domainRoot = new URL("../domains/", import.meta.url);
const generationsSchema = readConsolidatedBaselineModule("94_data_connection_mirror_generations.sql");
const generationSealGuardSchema = readConsolidatedBaselineModule("99_data_connection_mirror_generation_seal_guard.sql");
const generations = readFileSync(
  new URL("platform_persistence_postgres_data_connection_mirror_generations.ts", domainRoot),
  "utf8"
);
const datasetReads = readFileSync(
  new URL("platform_persistence_postgres_data_connection_mirror_dataset.ts", domainRoot),
  "utf8"
);
const dispatch = readFileSync(
  new URL("../platform_persistence_postgres_write_operation_dispatch.ts", import.meta.url),
  "utf8"
);
const projection = readFileSync(
  new URL("../../../../data_connection/sync/mirror_projection.ts", import.meta.url),
  "utf8"
);

test("mirror generations are invisible until one authoritative head pointer is switched", () => {
  for (const table of [
    "platform_data_connection_mirror_generations",
    "platform_data_connection_mirror_generation_rows",
    "platform_data_connection_mirror_generation_events",
    "platform_data_connection_mirror_heads"
  ]) {
    assert.match(generationsSchema, new RegExp(`create table if not exists ${table}\\b`));
    assert.match(generationsSchema, new RegExp(`alter table ${table} force row level security`));
  }
  assert.match(datasetReads, /join platform_data_connection_mirror_heads heads/);
  assert.match(datasetReads, /generation_rows\.generation_id = heads\.active_generation_id/);
  assert.doesNotMatch(datasetReads, /from platform_data_connection_mirrored_dataset_rows`/);
  assert.match(generationsSchema, /create index if not exists platform_dc_mirror_heads_generation_idx/);
});

test("generation staging is bounded, retry-conflict checked, and Dataset Kernel proof-atomic", () => {
  assert.match(generations, /const MAX_STAGE_ROWS = 1_000/);
  assert.match(generations, /const MAX_STAGE_ENCODED_BYTES = 24 \* 1024 \* 1024/);
  assert.match(generations, /contains a conflicting row retry/);
  assert.match(generations, /stageKernelRowEventProofs/);
  assert.match(generations, /upsertPostgresRecords\(client, operations\)/);
  assert.match(generations, /staged_row_count \+ \$6 <= expected_row_count/);
  assert.match(generations, /createPlatformDatasetKernelFixedCollectionDigestAccumulator/);
  assert.match(generations, /lockSealableGeneration/);
  assert.match(generations, /mirrorGenerationEventIdsDigest/);
  assert.match(generations, /lockFrozenGeneration/);
});

test("generation sealing scans immutable event ids outside the freeze and finalize transactions", async () => {
  const queries: Array<{ sql: string; transactionDepth: number }> = [];
  let transactionDepth = 0;
  const baseRow = {
    generation_id: "generation-one",
    base_generation_id: null,
    expected_row_count: "2",
    staged_row_count: "2",
    publish_event_count: "0",
    status: "staging",
    artifact_sha256: null,
    artifact_size_bytes: null,
    active_view_content_digest: null,
    row_event_record_ids_digest: null
  };
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, transactionDepth });
      if (sql === "begin") transactionDepth += 1;
      if (sql === "commit" || sql === "rollback") transactionDepth -= 1;
      if (sql.includes("status in ('staging', 'sealed')")) {
        return { rows: [baseRow], rowCount: 1 };
      }
      if (sql.includes("set status = 'sealed', active_view_content_digest")) {
        return {
          rows: [{ ...baseRow, status: "sealed", active_view_content_digest: "active:digest" }],
          rowCount: 1
        };
      }
      if (sql.includes("from platform_data_connection_mirror_generation_events")) {
        return params?.[5] == null
          ? { rows: [{ event_id: "event-a" }, { event_id: "event-b" }], rowCount: 2 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes("status = 'sealed'") && sql.includes("select *")) {
        return {
          rows: [{ ...baseRow, status: "sealed", active_view_content_digest: "active:digest" }],
          rowCount: 1
        };
      }
      if (sql.includes("set publish_event_count")) {
        return {
          rows: [{
            ...baseRow,
            status: "sealed",
            publish_event_count: "2",
            active_view_content_digest: "active:digest",
            row_event_record_ids_digest: "dataset-kernel-row-event-record-ids:fnv1a128:0123456789abcdef0123456789abcdef"
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresDataConnectionMirrorGenerationPersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const result = await persistence.seal({
    organizationId: "platform",
    spaceId: "platform-default",
    namespace: "foundry",
    mirrorId: "mirror-one",
    generationId: "generation-one",
    activeViewContentDigest: "active:digest",
    sealedAt: "2026-08-21T00:00:00.000Z"
  });

  const eventScans = queries.filter((query) =>
    query.sql.includes("from platform_data_connection_mirror_generation_events")
  );
  assert.equal(queries.filter((query) => query.sql === "begin").length, 2);
  assert.equal(queries.filter((query) => query.sql === "commit").length, 2);
  assert.equal(eventScans.length, 2);
  assert.equal(eventScans.every((query) => query.transactionDepth === 0), true);
  assert.equal(result.publishEventCount, 2);
  assert.equal(result.status, "sealed");
});

test("database triggers make sealed generation rows and events immutable without blocking parent retirement", () => {
  assert.match(
    generationSealGuardSchema,
    /create or replace function platform_assert_data_connection_mirror_generation_transition\(\)/
  );
  assert.match(generationSealGuardSchema, /platform_dc_mirror_generations_transition_guard/);
  assert.match(generationSealGuardSchema, /old\.status = 'staging' and new\.status = 'sealed'/);
  assert.match(generationSealGuardSchema, /old\.status = 'sealed' and new\.status = 'published'/);
  assert.match(generationSealGuardSchema, /old\.status = 'published' and new\.status = 'retired'/);
  assert.match(
    generationSealGuardSchema,
    /create or replace function platform_assert_data_connection_mirror_generation_child_staging\(\)/
  );
  assert.match(generationSealGuardSchema, /if parent_status is not null and parent_status <> 'staging'/);
  assert.match(generationSealGuardSchema, /if parent_status <> 'staging'/);
  assert.equal((generationSealGuardSchema.match(/for share/g) ?? []).length, 2);
  assert.match(generationSealGuardSchema, /parent-driven ON DELETE CASCADE/);
  assert.match(generationSealGuardSchema, /platform_dc_mirror_generation_rows_staging_guard/);
  assert.match(generationSealGuardSchema, /platform_dc_mirror_generation_events_staging_guard/);
});

test("publication uses a sealed-generation CAS and the legacy row writer is not dispatched", () => {
  assert.match(dispatch, /data-connection\.mirror-generation\.activate/);
  assert.doesNotMatch(dispatch, /data-connection\.mirrored-dataset-rows\.write/);
  assert.doesNotMatch(dispatch, /writePostgresDataConnectionMirroredDatasetRows\(client, operation\)/);
  assert.match(generations, /changed while generation .* was staging/);
  assert.match(generations, /status = 'sealed'/);
  assert.match(projection, /inline full-row snapshots are no longer a production write path/);
  assert.match(projection, /batchBytes \+ eventBytes > DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES/);
  assert.match(projection, /eventBytes > DATA_CONNECTION_MIRROR_GENERATION_RECORD_MAX_BYTES/);
});

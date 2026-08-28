import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const dataConnectionBaseline = readConsolidatedBaselineModule("23_data_connection_mirror.sql");
const convergence = readConsolidatedBaselineModule("72_execution_kernel_logic_convergence.sql");
const mirrorGenerations = readConsolidatedBaselineModule("94_data_connection_mirror_generations.sql");
const mirrorLegacyRetirement = readConsolidatedBaselineModule("zz_data_connection_mirror_legacy_retirement.sql");
const immutableAppendLog = readConsolidatedBaselineModule("99_data_connection_immutable_append_log.sql");
const streamPersistence = readFileSync(
  new URL("../domains/platform_persistence_postgres_data_connection_stream.ts", import.meta.url),
  "utf8"
);
const writes = readFileSync(
  new URL("../domains/platform_persistence_postgres_data_connection_writes.ts", import.meta.url),
  "utf8"
);
const reads = readFileSync(
  new URL("../domains/platform_persistence_postgres_data_connection_audit.ts", import.meta.url),
  "utf8"
);

const legacyExecutionTables = [
  "platform_data_connection_operations",
  "platform_data_connection_sync_runs",
  "platform_data_connection_sync_snapshots",
  "platform_data_connection_source_mirror_runs"
];

test("Data Connection execution history is owned by the shared execution kernel", () => {
  for (const table of legacyExecutionTables) {
    assert.doesNotMatch(dataConnectionBaseline, new RegExp(`create table ${table}\\b`));
    assert.doesNotMatch(writes, new RegExp(`\\b${table}\\b`));
    assert.doesNotMatch(reads, new RegExp(`\\b${table}\\b`));
    assert.match(convergence, new RegExp(`to_regclass\\('public\\.${table}'\\)`));
    assert.match(convergence, new RegExp(`drop table ${table} cascade`));
  }

  for (const kind of [
    "platform.data-connection.operation",
    "platform.data-connection.sync-run",
    "platform.data-connection.sync-snapshot",
    "platform.data-connection.source-mirror-run"
  ]) {
    assert.match(convergence, new RegExp(kind.replaceAll(".", "\\.")));
  }

  assert.match(convergence, /without a governed project/);
  assert.match(convergence, /left % unmatched legacy rows/);
  assert.match(convergence, /platform_execution_attempt_refs/);
  assert.match(convergence, /platform_execution_attempts/);
});

test("Data Connection keeps control state and immutable projections in dedicated domain tables", () => {
  for (const table of [
    "platform_data_connection_source_mirrors",
    "platform_data_connection_source_mirror_checkpoints"
  ]) {
    assert.match(dataConnectionBaseline, new RegExp(`create table ${table}\\b`));
  }
  for (const table of [
    "platform_data_connection_mirror_generations",
    "platform_data_connection_mirror_generation_rows",
    "platform_data_connection_mirror_generation_events",
    "platform_data_connection_mirror_heads"
  ]) {
    assert.match(mirrorGenerations, new RegExp(`create table if not exists ${table} \\(`));
  }
});

test("Data Connection retires the mutable mirror tables only after exact immutable proofs", () => {
  assert.match(mirrorLegacyRetirement, /in access exclusive mode/);
  assert.match(mirrorLegacyRetirement, /active-row mismatch/);
  assert.match(mirrorLegacyRetirement, /immutable Dataset Kernel proof/);
  assert.match(mirrorLegacyRetirement, /primitive\.primitive_id = 'platform_storage_kernel\.primitive\.row_event:' \|\| legacy_event\.event_id/);
  for (const table of [
    "platform_data_connection_mirrored_dataset_row_event_refs",
    "platform_data_connection_mirrored_dataset_row_events",
    "platform_data_connection_mirrored_dataset_row_tombstones",
    "platform_data_connection_mirrored_dataset_rows"
  ]) {
    assert.match(mirrorLegacyRetirement, new RegExp(`drop table if exists ${table} cascade`));
  }
});

test("Data Connection Stream uses scoped immutable positions and deterministic forward replay", () => {
  assert.match(immutableAppendLog, /add column if not exists checkpoint_scope text not null default ''/);
  assert.match(immutableAppendLog, /add column if not exists source_event_id text not null default ''/);
  assert.match(immutableAppendLog, /add column if not exists append_sequence bigint/);
  assert.match(
    immutableAppendLog,
    /primary key \(organization_id, space_id, namespace, stream_id, partition_id, checkpoint_scope\)/
  );
  assert.match(
    immutableAppendLog,
    /checkpoint_scope, source_checkpoint, source_event_id/
  );
  assert.match(streamPersistence, /jsonb_to_recordset\(\$4::jsonb\) as rows/);
  assert.match(streamPersistence, /order by append_order/);
  assert.match(streamPersistence, /for update/);
  assert.match(streamPersistence, /compareDataConnectionSourceCheckpoints/);
  assert.match(streamPersistence, /order by append_sequence asc/);
  assert.doesNotMatch(
    streamPersistence,
    /for \(const record of operation\.records\)[\s\S]{0,1400}await client\.query\(\s*`insert into platform_data_connection_stream_records/
  );
});

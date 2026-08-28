import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  transactionProjectionHeadGapSql,
  transactionProjectionHeadReconcileSql,
  transactionDuplicateIdempotencyKeySql,
  transactionPayloadDigest,
  transactionPayloadInsertSql,
  transactionPayloadMigrationBatchJson,
  transactionPayloadSelectSql,
  transactionPayloadUpdateSql,
  transactionReceiptGapSql,
  transactionReceiptReconcileSql
} from "./platform_transaction_payload_migration.mjs";

test("transaction payload migration preserves bigint keys and exact JSON", () => {
  const payloadText = '{"dataset":{"datasetId":"large"},"rows":[1,2,3]}';
  const batch = transactionPayloadMigrationBatchJson([{
    transaction_seq: "90071992547409930",
    organization_id: "platform",
    space_id: "default",
    namespace: "foundry",
    area: "dataset-kernel",
    stream: "write-projections",
    transaction_id: "tx-large",
    transaction_type: "APPEND",
    subject_id: null,
    payload_digest: transactionPayloadDigest(payloadText),
    logical_bytes: Buffer.byteLength(payloadText),
    payload_text: payloadText,
    created_at: "2026-08-10T00:00:00.000Z",
    created_by: null
  }]);
  assert.match(batch, /"transaction_seq":90071992547409930/u);
  const parsed = JSON.parse(batch);
  assert.deepEqual(parsed[0].payload, JSON.parse(payloadText));
});

test("transaction payload backfill is keyset and byte bounded", () => {
  const sql = transactionPayloadSelectSql();
  assert.match(sql, /\(transaction_seq, created_at\) >/u);
  assert.match(sql, /octet_length\(payload::text\)/u);
  assert.match(sql, /sum\(logical_bytes\) over/u);
  assert.match(sql, /limit \$3/u);
  assert.match(sql, /for update of transactions/u);
});

test("Dataset Kernel projection reconciliation is resumable and byte bounded", () => {
  const sql = transactionProjectionHeadReconcileSql();
  assert.match(sql, /\(records\.transaction_seq, records\.created_at\) > \(\$1::bigint, \$2::timestamptz\)/u);
  assert.match(sql, /limit \$3/u);
  assert.match(sql, /running_bytes <= \$4 or ordinal = 1/u);
  assert.match(sql, /insert into platform_dataset_kernel_projection_heads/u);
  assert.match(sql, /excluded\.transaction_seq > platform_dataset_kernel_projection_heads\.transaction_seq/u);
  const gapSql = transactionProjectionHeadGapSql();
  assert.match(gapSql, /heads\.transaction_seq >= records\.transaction_seq/u);
  assert.doesNotMatch(`${sql}\n${gapSql}`, /\bdelete\b|\btruncate\b/u);
});

test("transaction payload backfill inserts missing receipts before clearing ledger payloads", () => {
  const insertSql = transactionPayloadInsertSql();
  const updateSql = transactionPayloadUpdateSql();
  assert.match(insertSql, /on conflict .* do nothing/us);
  assert.match(updateSql, /payloads\.payload = input\.payload/u);
  assert.match(updateSql, /updated_receipts as/u);
  assert.match(updateSql, /insert into platform_transaction_idempotency/u);
  assert.match(updateSql, /on conflict .*transaction_id\)/us);
  assert.match(updateSql, /updated_transactions as/u);
  assert.match(updateSql, /updated_projection_heads as/u);
  assert.match(updateSql, /receipts\.payload_digest = input\.payload_digest/u);
  assert.match(updateSql, /transactions\.payload = input\.payload/u);
  assert.doesNotMatch(`${insertSql}\n${updateSql}`, /\bdelete\b|\btruncate\b/u);
});

test("transaction receipt reconciliation covers already-addressed ledger rows", () => {
  const reconcileSql = transactionReceiptReconcileSql();
  assert.match(reconcileSql, /transactions\.payload is null/u);
  assert.match(reconcileSql, /transactions\.payload_digest is not null/u);
  assert.match(reconcileSql, /\(transactions\.transaction_seq, transactions\.created_at\) >/u);
  assert.match(reconcileSql, /for update of transactions/u);
  assert.match(reconcileSql, /insert into platform_transaction_idempotency/u);
  assert.match(reconcileSql, /platform_transaction_idempotency\.transaction_seq = excluded\.transaction_seq/u);
  assert.match(reconcileSql, /platform_transaction_idempotency\.payload_digest is null/u);
  assert.match(reconcileSql, /reconciled_rows/u);
  const gapSql = transactionReceiptGapSql();
  for (const field of [
    "transaction_seq",
    "ledger_created_at",
    "transaction_type",
    "subject_id",
    "payload_digest",
    "ledger_created_by"
  ]) assert.ok(gapSql.includes(field), `missing receipt invariant ${field}`);
  const duplicateSql = transactionDuplicateIdempotencyKeySql();
  assert.match(duplicateSql, /group by organization_id, space_id, namespace, area, stream, transaction_id/u);
  assert.match(duplicateSql, /having count\(\*\) > 1/u);
  assert.doesNotMatch(`${reconcileSql}\n${gapSql}\n${duplicateSql}`, /\bdelete\b|\btruncate\b/u);
});

test("protected payload runner includes transaction ledger migration and final inline verification", async () => {
  const source = await readFile(new URL("./migrate_foundry_platform_execution_payloads.ts", import.meta.url), "utf8");
  for (const token of [
    "migrateTransactionPayloads",
    "transactionPayloadMigrationBatchJson",
    "updated_transactions",
    "updated_receipts",
    "reconcileTransactionReceipts",
    "transactionReceiptGaps",
    "transactionDuplicateIdempotencyKeys",
    "reconcileTransactionProjectionHeads",
    "transactionProjectionHeadGaps",
    "after.transactionLedger.inline !== 0",
    "assertExecutionPayloadMigrationProtection"
  ]) assert.ok(source.includes(token), `missing protected migration token ${token}`);
});

test("transaction payload retention decouples receipts from archived blobs", async () => {
  const source = await readFile(new URL(
    "../../apps/api/schema/baseline/87_transaction_integrity_convergence.sql",
    import.meta.url
  ), "utf8");
  assert.match(source, /drop constraint if exists platform_transaction_idempotency_payload_digest_fk/u);
  assert.match(source, /platform_transaction_payload_gc_candidates/u);
  assert.match(source, /not exists \([\s\S]*from platform_transactions transactions/u);
  assert.doesNotMatch(source, /delete from/u);
});

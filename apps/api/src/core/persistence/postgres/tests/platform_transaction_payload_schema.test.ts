import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("87_transaction_integrity_convergence.sql");

test("transaction ledger separates payload blobs, replay records, and idempotency receipts", () => {
  assert.match(schema, /create table if not exists platform_transaction_payload_blobs/);
  assert.match(schema, /primary key \(organization_id, space_id, namespace, payload_digest\)/);
  assert.match(schema, /alter table platform_transaction_payload_blobs force row level security/);
  assert.match(schema, /check \(\(payload is null\) <> \(payload_digest is null\)\)/);
  assert.match(schema, /alter table platform_transaction_idempotency[\s\S]*add column if not exists payload_digest text/);
  assert.match(schema, /create or replace view platform_transaction_records/);
  assert.match(schema, /create or replace view platform_transaction_receipts/);
  assert.match(schema, /create or replace view platform_transaction_archive_candidates/);
  assert.match(schema, /heads\.transaction_seq > transactions\.transaction_seq/);
  assert.match(schema, /with \(security_invoker = true\)/);
  assert.doesNotMatch(schema, /security_barrier/);
  assert.match(schema, /drop index if exists platform_transactions_payload_gin_idx/);
});

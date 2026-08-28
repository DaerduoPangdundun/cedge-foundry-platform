import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import pg from "pg";

import {
  transactionDuplicateIdempotencyKeySql,
  transactionReceiptGapSql,
  transactionReceiptReconcileSql
} from "./platform_transaction_payload_migration.mjs";
import { transactionPayloadBlobGcSql } from "./enforce_foundry_platform_db_retention.mjs";

await loadDotEnv(new URL("../../.env", import.meta.url));
const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
  || process.env.FOUNDRY_DATABASE_URL
  || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_TRANSACTION_RECEIPT_POSTGRES_SMOKE === "1";

test("transaction receipt reconciliation is exact and conflict-safe in PostgreSQL", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_TRANSACTION_RECEIPT_POSTGRES_SMOKE=1 with a PostgreSQL URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await createTemporaryReceiptTables(client);

    await insertTransaction(client, 1, "missing-receipt", "a".repeat(64));
    assert.equal(await receiptGaps(client), 1);
    assert.deepEqual(await reconcile(client), { candidate_rows: 1, reconciled_rows: 1 });
    assert.equal(await receiptGaps(client), 0);

    await insertTransaction(client, 2, "legacy-receipt", "b".repeat(64));
    await client.query(
      `insert into platform_transaction_idempotency
        (organization_id, space_id, namespace, area, stream, transaction_id,
         transaction_seq, ledger_created_at, requested_created_at)
       select organization_id, space_id, namespace, area, stream, transaction_id,
              transaction_seq, created_at, created_at
       from platform_transactions where transaction_seq = 2`
    );
    assert.equal(await receiptGaps(client), 1);
    assert.deepEqual(await reconcile(client), { candidate_rows: 1, reconciled_rows: 1 });
    assert.equal(await receiptGaps(client), 0);

    await insertTransaction(client, 3, "conflicting-receipt", "c".repeat(64));
    await client.query(
      `insert into platform_transaction_idempotency
        (organization_id, space_id, namespace, area, stream, transaction_id,
         transaction_seq, ledger_created_at, requested_created_at,
         transaction_type, payload_digest)
       select organization_id, space_id, namespace, area, stream, transaction_id,
              transaction_seq, created_at, created_at, transaction_type, $1
       from platform_transactions where transaction_seq = 3`,
      ["d".repeat(64)]
    );
    assert.equal(await receiptGaps(client), 1);
    assert.deepEqual(await reconcile(client), { candidate_rows: 1, reconciled_rows: 0 });

    await insertTransaction(client, 4, "missing-receipt", "e".repeat(64));
    const duplicates = await client.query(transactionDuplicateIdempotencyKeySql());
    assert.equal(Number(duplicates.rows[0]?.duplicate_key_groups), 1);
    assert.equal(Number(duplicates.rows[0]?.duplicate_rows), 1);

    const gcDigest = "f".repeat(64);
    await client.query(
      `insert into platform_transaction_payload_blobs
        (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
       values ('org', 'space', 'foundry', $1, '{"archived":true}'::jsonb, 17)`,
      [gcDigest]
    );
    await insertTransaction(client, 10, "gc-receipt", gcDigest);
    await client.query(
      `insert into platform_transaction_idempotency
        (organization_id, space_id, namespace, area, stream, transaction_id,
         transaction_seq, ledger_created_at, requested_created_at,
         transaction_type, payload_digest, ledger_created_by)
       select organization_id, space_id, namespace, area, stream, transaction_id,
              transaction_seq, created_at, created_at, transaction_type, payload_digest, created_by
       from platform_transactions where transaction_seq = 10`
    );
    const deleted = await client.query(
      `delete from platform_transactions where transaction_seq = 10
       returning organization_id, space_id, namespace, payload_digest`
    );
    assert.equal((await client.query(transactionPayloadBlobGcSql(), [JSON.stringify(deleted.rows)])).rowCount, 1);
    assert.equal((await client.query(
      "select count(*)::integer as count from platform_transaction_idempotency where transaction_id = 'gc-receipt'"
    )).rows[0]?.count, 1);
    assert.equal((await client.query(
      "select count(*)::integer as count from platform_transaction_payload_blobs where payload_digest = $1",
      [gcDigest]
    )).rows[0]?.count, 0);

    await client.query(
      `insert into platform_transaction_payload_blobs
        (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
       values ('org', 'space', 'foundry', $1, '{"archived":true}'::jsonb, 17)
       on conflict (organization_id, space_id, namespace, payload_digest)
       do update set logical_bytes = platform_transaction_payload_blobs.logical_bytes
         where platform_transaction_payload_blobs.payload = excluded.payload`,
      [gcDigest]
    );
    assert.equal((await client.query(
      "select count(*)::integer as count from platform_transaction_payload_blobs where payload_digest = $1",
      [gcDigest]
    )).rows[0]?.count, 1);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

async function createTemporaryReceiptTables(client) {
  await client.query(`create temporary table platform_transactions (
    transaction_seq bigint not null,
    organization_id text not null,
    space_id text not null,
    namespace text not null,
    area text not null,
    stream text not null,
    transaction_id text not null,
    transaction_type text not null,
    subject_id text,
    payload jsonb,
    payload_digest text,
    created_at timestamptz not null,
    created_by text,
    primary key (transaction_seq, created_at)
  ) on commit drop`);
  await client.query(`create temporary table platform_transaction_idempotency (
    organization_id text not null,
    space_id text not null,
    namespace text not null,
    area text not null,
    stream text not null,
    transaction_id text not null,
    transaction_seq bigint not null,
    ledger_created_at timestamptz not null,
    requested_created_at timestamptz not null,
    claimed_at timestamptz not null default now(),
    transaction_type text,
    subject_id text,
    payload_digest text,
    ledger_created_by text,
    primary key (organization_id, space_id, namespace, area, stream, transaction_id)
  ) on commit drop`);
  await client.query(`create temporary table platform_transaction_payload_blobs (
    organization_id text not null,
    space_id text not null,
    namespace text not null,
    payload_digest text not null,
    payload jsonb not null,
    logical_bytes bigint not null,
    created_at timestamptz not null default now(),
    primary key (organization_id, space_id, namespace, payload_digest)
  ) on commit drop`);
}

async function insertTransaction(client, transactionSeq, transactionId, payloadDigest) {
  await client.query(
    `insert into platform_transactions
      (transaction_seq, organization_id, space_id, namespace, area, stream,
       transaction_id, transaction_type, payload, payload_digest, created_at, created_by)
     values ($1::bigint, 'org', 'space', 'foundry', 'area', 'stream', $2,
             'APPEND', null, $3, '2026-08-11T00:00:00Z'::timestamptz + $4::integer * interval '1 second', 'writer')`,
    [transactionSeq, transactionId, payloadDigest, transactionSeq]
  );
}

async function receiptGaps(client) {
  const result = await client.query(transactionReceiptGapSql());
  return Number(result.rows[0]?.receipt_gaps);
}

async function reconcile(client) {
  const result = await client.query(transactionReceiptReconcileSql(), [null, null, 64]);
  return {
    candidate_rows: Number(result.rows[0]?.candidate_rows),
    reconciled_rows: Number(result.rows[0]?.reconciled_rows)
  };
}

async function loadDotEnv(url) {
  let source;
  try {
    source = await readFile(url, "utf8");
  } catch {
    return;
  }
  for (const line of source.split(/\r?\n/u)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2] ?? "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

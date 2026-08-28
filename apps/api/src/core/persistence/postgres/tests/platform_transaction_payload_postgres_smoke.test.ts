import assert from "node:assert/strict";
import test from "node:test";

import pg from "pg";

import {
  appendPostgresTransaction,
  appendPostgresTransactions
} from "../platform_persistence_postgres_append.js";

const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_TRANSACTION_PAYLOAD_POSTGRES_SMOKE === "1";

test("transaction payload content addressing survives ledger-row archival for idempotent replay", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_TRANSACTION_PAYLOAD_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const suffix = `${Date.now()}-${process.pid}`;
  const scope = {
    organizationId: `transaction-payload-smoke-org-${suffix}`,
    spaceId: `transaction-payload-smoke-space-${suffix}`,
    namespace: `transaction-payload-smoke-${suffix}`
  };
  const transaction = {
    ...scope,
    area: "storage-smoke",
    stream: "content-addressing",
    transactionId: `transaction-payload-smoke/${suffix}`,
    transactionType: "APPEND" as const,
    subjectId: "payload-smoke",
    payload: { marker: "transaction-payload-smoke", content: "x".repeat(512 * 1024) },
    createdAt: new Date().toISOString(),
    createdBy: "transaction-payload-smoke"
  };

  try {
    await client.query("begin");
    const first = await appendPostgresTransaction(client, transaction);
    const replay = await appendPostgresTransaction(client, transaction);
    assert.equal(replay.transactionSeq, first.transactionSeq);
    assert.deepEqual(replay.payload, transaction.payload);

    const physical = await client.query<{
      payload: unknown;
      payload_digest: string;
      receipt_digest: string;
      transaction_type: string;
      ledger_created_by: string;
      blob_count: string;
    }>(
      `select transactions.payload, transactions.payload_digest,
              receipts.payload_digest as receipt_digest, receipts.transaction_type,
              receipts.ledger_created_by,
              (select count(*)::text from platform_transaction_payload_blobs blobs
                where blobs.organization_id = transactions.organization_id
                  and blobs.space_id = transactions.space_id
                  and blobs.namespace = transactions.namespace) as blob_count
       from platform_transactions transactions
       join platform_transaction_idempotency receipts
         on receipts.organization_id = transactions.organization_id
        and receipts.space_id = transactions.space_id
        and receipts.namespace = transactions.namespace
        and receipts.area = transactions.area
        and receipts.stream = transactions.stream
        and receipts.transaction_id = transactions.transaction_id
       where transactions.organization_id = $1 and transactions.space_id = $2
         and transactions.namespace = $3 and transactions.transaction_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, transaction.transactionId]
    );
    assert.equal(physical.rows[0]?.payload, null);
    assert.match(physical.rows[0]?.payload_digest ?? "", /^[0-9a-f]{64}$/u);
    assert.equal(physical.rows[0]?.receipt_digest, physical.rows[0]?.payload_digest);
    assert.equal(physical.rows[0]?.transaction_type, "APPEND");
    assert.equal(physical.rows[0]?.ledger_created_by, transaction.createdBy);
    assert.equal(physical.rows[0]?.blob_count, "1");

    const bulkInputs = ["bulk-a", "bulk-b"].map((id) => ({
      ...transaction,
      transactionId: `${transaction.transactionId}/${id}`
    }));
    const bulkSaved = await appendPostgresTransactions(client, bulkInputs);
    const bulkReplayed = await appendPostgresTransactions(client, bulkInputs);
    assert.deepEqual(
      bulkReplayed.map((item) => item.transactionSeq),
      bulkSaved.map((item) => item.transactionSeq)
    );
    const deduplicated = await client.query<{ blob_count: string; transaction_count: string }>(
      `select (select count(*)::text from platform_transaction_payload_blobs
                where organization_id = $1 and space_id = $2 and namespace = $3) as blob_count,
              (select count(*)::text from platform_transactions
                where organization_id = $1 and space_id = $2 and namespace = $3) as transaction_count`,
      [scope.organizationId, scope.spaceId, scope.namespace]
    );
    assert.equal(deduplicated.rows[0]?.blob_count, "1");
    assert.equal(deduplicated.rows[0]?.transaction_count, "3");

    const listed = await client.query<{ payload: unknown }>(
      `select payload from platform_transaction_records
       where organization_id = $1 and space_id = $2 and namespace = $3 and transaction_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, transaction.transactionId]
    );
    assert.deepEqual(listed.rows[0]?.payload, transaction.payload);

    const archived = await client.query<{
      organization_id: string;
      space_id: string;
      namespace: string;
      payload_digest: string;
    }>(
      `delete from platform_transactions
       where organization_id = $1 and space_id = $2 and namespace = $3 and transaction_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, transaction.transactionId]
    );
    assert.equal(archived.rowCount, 1);
    const pruneSql = `delete from platform_transaction_payload_blobs payloads
       where payloads.organization_id = $1 and payloads.space_id = $2
         and payloads.namespace = $3 and payloads.payload_digest = $4
         and not exists (
           select 1 from platform_transactions transactions
           where transactions.organization_id = payloads.organization_id
             and transactions.space_id = payloads.space_id
             and transactions.namespace = payloads.namespace
             and transactions.payload_digest = payloads.payload_digest
         )`;
    const sharedBlobStillLive = await client.query(
      pruneSql,
      [scope.organizationId, scope.spaceId, scope.namespace, physical.rows[0]?.payload_digest]
    );
    assert.equal(sharedBlobStillLive.rowCount, 0);
    await client.query(
      `delete from platform_transactions
       where organization_id = $1 and space_id = $2 and namespace = $3
         and transaction_id = any($4::text[])`,
      [scope.organizationId, scope.spaceId, scope.namespace, bulkInputs.map((item) => item.transactionId)]
    );
    const pruned = await client.query(
      pruneSql,
      [scope.organizationId, scope.spaceId, scope.namespace, physical.rows[0]?.payload_digest]
    );
    assert.equal(pruned.rowCount, 1);
    const replayAfterLedgerArchive = await appendPostgresTransaction(client, transaction);
    assert.equal(replayAfterLedgerArchive.transactionSeq, first.transactionSeq);
    assert.deepEqual(replayAfterLedgerArchive.payload, transaction.payload);
    const rehydrated = await client.query<{ count: string }>(
      `select count(*)::text as count from platform_transaction_payload_blobs
       where organization_id = $1 and space_id = $2 and namespace = $3 and payload_digest = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, physical.rows[0]?.payload_digest]
    );
    assert.equal(rehydrated.rows[0]?.count, "1");
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

import assert from "node:assert/strict";
import test from "node:test";

import pg from "pg";

import {
  transactionPayloadDigest,
  transactionPayloadInsertSql,
  transactionPayloadMigrationBatchJson,
  transactionPayloadSelectSql,
  transactionPayloadUpdateSql
} from "./platform_transaction_payload_migration.mjs";

const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_TRANSACTION_PAYLOAD_POSTGRES_SMOKE === "1";

test("legacy transaction payload backfill keeps receipts independent from archived ledger rows", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_TRANSACTION_PAYLOAD_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const suffix = `${Date.now()}-${process.pid}`;
  const scope = {
    organizationId: `transaction-migration-smoke-org-${suffix}`,
    spaceId: `transaction-migration-smoke-space-${suffix}`,
    namespace: `transaction-migration-smoke-${suffix}`
  };
  const createdAt = new Date().toISOString();
  const datasetId = `legacy-dataset-${suffix}`;
  const payload = {
    marker: "legacy-transaction",
    dataset: { datasetId },
    transaction: { transactionId: `dataset-transaction/${suffix}` },
    provider: "storage-smoke",
    rowEventCount: 0,
    projectionStatus: "ready",
    content: "y".repeat(256 * 1024)
  };
  const transactionId = `legacy-transaction/${suffix}`;

  try {
    await client.query("begin");
    await client.query(
      `insert into platform_transactions
        (organization_id, space_id, namespace, area, stream, transaction_id,
         transaction_type, subject_id, payload, created_at, created_by, transaction_seq)
       values ($1, $2, $3, 'dataset-kernel', 'write-projections', $4,
               'APPEND', 'legacy-subject', $5::jsonb, $6::timestamptz, 'legacy-writer', 12345)`,
      [scope.organizationId, scope.spaceId, scope.namespace, transactionId, JSON.stringify(payload), createdAt]
    );
    const selected = await client.query(transactionPayloadSelectSql(), [null, null, 64, 8 * 1024 * 1024]);
    assert.equal(selected.rowCount, 1);
    const row = selected.rows[0];
    const migrated = {
      ...row,
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
      logical_bytes: Number(row.logical_bytes),
      payload_digest: transactionPayloadDigest(row.payload_text)
    };
    const batchJson = transactionPayloadMigrationBatchJson([migrated]);
    await client.query(transactionPayloadInsertSql(), [batchJson]);
    const updated = await client.query(transactionPayloadUpdateSql(), [batchJson]);
    assert.equal(updated.rows[0]?.updated_transactions, 1);
    assert.equal(updated.rows[0]?.updated_receipts, 1);
    assert.equal(updated.rows[0]?.updated_projection_heads, 1);

    const verified = await client.query(
      `select transactions.payload as physical_payload, transactions.payload_digest,
              records.payload as resolved_payload, receipts.payload as receipt_payload,
              receipts.transaction_type, receipts.created_by
       from platform_transactions transactions
       join platform_transaction_records records
         on records.transaction_seq = transactions.transaction_seq
        and records.created_at = transactions.created_at
       join platform_transaction_receipts receipts
         on receipts.organization_id = transactions.organization_id
        and receipts.space_id = transactions.space_id
        and receipts.namespace = transactions.namespace
        and receipts.area = transactions.area
        and receipts.stream = transactions.stream
        and receipts.transaction_id = transactions.transaction_id
       where transactions.transaction_seq = 12345 and transactions.created_at = $1::timestamptz`,
      [createdAt]
    );
    assert.equal(verified.rows[0]?.physical_payload, null);
    assert.match(verified.rows[0]?.payload_digest ?? "", /^[0-9a-f]{64}$/u);
    assert.deepEqual(verified.rows[0]?.resolved_payload, payload);
    assert.deepEqual(verified.rows[0]?.receipt_payload, payload);
    assert.equal(verified.rows[0]?.transaction_type, "APPEND");
    assert.equal(verified.rows[0]?.created_by, "legacy-writer");

    const reconciledHead = await client.query(
      `select transaction_seq
       from platform_dataset_kernel_projection_heads
       where organization_id = $1 and space_id = $2 and namespace = $3 and dataset_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, datasetId]
    );
    assert.equal(reconciledHead.rows[0]?.transaction_seq, "12345");
    const candidateBeforeHead = await client.query(
      `select count(*)::integer as count
       from platform_transaction_archive_candidates
       where transaction_seq = 12345 and created_at = $1::timestamptz`,
      [createdAt]
    );
    assert.equal(candidateBeforeHead.rows[0]?.count, 0);

    await client.query(
      `insert into platform_dataset_kernel_projection_heads
        (organization_id, space_id, namespace, dataset_id, transaction_seq,
         ledger_transaction_id, dataset, provider, dataset_transaction_id,
         row_event_count, projection_status, created_at, created_by)
       values ($1, $2, $3, $4, 12346, $5, $6::jsonb, 'storage-smoke',
               $5, 0, 'ready', $7::timestamptz, 'legacy-writer')
       on conflict (organization_id, space_id, namespace, dataset_id)
       do update set transaction_seq = excluded.transaction_seq,
                     ledger_transaction_id = excluded.ledger_transaction_id,
                     dataset_transaction_id = excluded.dataset_transaction_id`,
      [scope.organizationId, scope.spaceId, scope.namespace, datasetId,
        `superseding-transaction/${suffix}`, JSON.stringify({ datasetId }), createdAt]
    );
    const candidateAfterHead = await client.query(
      `select superseding_transaction_seq
       from platform_transaction_archive_candidates
       where transaction_seq = 12345 and created_at = $1::timestamptz`,
      [createdAt]
    );
    assert.equal(candidateAfterHead.rows[0]?.superseding_transaction_seq, "12346");

    await client.query("delete from platform_transactions where transaction_seq = 12345 and created_at = $1::timestamptz", [createdAt]);
    const receiptAfterArchive = await client.query(
      `select payload from platform_transaction_receipts
       where organization_id = $1 and space_id = $2 and namespace = $3 and transaction_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, transactionId]
    );
    assert.deepEqual(receiptAfterArchive.rows[0]?.payload, payload);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

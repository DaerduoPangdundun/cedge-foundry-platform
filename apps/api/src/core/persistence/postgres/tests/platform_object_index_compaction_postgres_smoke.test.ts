import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_COMPACTION_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("Object Index compaction commits short phases and drains oversized primitive history incrementally", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_COMPACTION_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const namespace = `object-index-compaction-${Date.now()}`;
  const pool = new pg.Pool({ connectionString });
  const persistence = new PostgresPlatformObjectIndexPersistence(pool, async () => undefined);
  const previousMutationRowLimit = process.env.PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT;
  const oldTransactionId = "snapshot-old-primitive-transaction";
  process.env.PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT = "1000";
  try {
    await pool.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at,
         total_objects, total_links, payload, sealed_at)
       values ('platform', 'platform-default', $1, 'snapshot-latest', true, now(), 0, 0,
               jsonb_build_object('snapshotId', 'snapshot-latest'), now())`,
      [namespace]
    );
    await pool.query(
      `insert into platform_dataset_kernel_primitives
        (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
       values
         ('platform', 'platform-default', $1, 'platform_storage_kernel.primitive.active_view',
          'active-view',
          jsonb_build_object(
            'dataset', jsonb_build_object('datasetId', 'object-index'),
            'transactionId', 'snapshot-latest',
            'source', jsonb_build_object('provider', 'object_index')
          ), now(), now()),
         ('platform', 'platform-default', $1, 'platform_storage_kernel.primitive.dataset_transaction',
          'old-transaction',
          jsonb_build_object(
            'dataset', jsonb_build_object('datasetId', 'object-index'),
            'transactionId', $2::text,
            'source', jsonb_build_object('provider', 'object_index')
          ), now() - interval '2 days', now() - interval '2 days')`,
      [namespace, oldTransactionId]
    );
    await pool.query(
      `insert into platform_dataset_kernel_primitives
        (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
       select 'platform', 'platform-default', $1,
              'platform_storage_kernel.primitive.row_event',
              'old-row-' || generate_series,
              jsonb_build_object(
                'dataset', jsonb_build_object('datasetId', 'object-index'),
                'transactionId', $2::text,
                'recordId', 'row-' || generate_series,
                'source', jsonb_build_object('provider', 'object_index')
              ),
              now() - interval '2 days', now() - interval '2 days'
       from generate_series(1, 1500)`,
      [namespace, oldTransactionId]
    );

    const first = await persistence.compactSnapshots(namespace, {
      organizationId: "platform",
      spaceId: "platform-default",
      retainSnapshots: 1
    });
    assert.equal(first.committedTransactions, 4);
    assert.equal(first.transactionStatementTimeoutMs, 30_000);
    assert.equal(first.primitiveRowsDeleted, 1_000);
    assert.deepEqual(first.stalePrimitiveTransactionIds, []);
    assert.deepEqual(first.deferredPrimitiveTransactionIds, [oldTransactionId]);
    assert.deepEqual(await primitiveCounts(pool, namespace, oldTransactionId), {
      rowEvents: 500,
      transactions: 1
    });

    const second = await persistence.compactSnapshots(namespace, {
      organizationId: "platform",
      spaceId: "platform-default",
      retainSnapshots: 1
    });
    assert.equal(second.primitiveRowsDeleted, 500);
    assert.deepEqual(second.stalePrimitiveTransactionIds, []);
    assert.deepEqual(second.deferredPrimitiveTransactionIds, [oldTransactionId]);
    assert.deepEqual(await primitiveCounts(pool, namespace, oldTransactionId), {
      rowEvents: 0,
      transactions: 1
    });

    const third = await persistence.compactSnapshots(namespace, {
      organizationId: "platform",
      spaceId: "platform-default",
      retainSnapshots: 1
    });
    assert.equal(third.primitiveRowsDeleted, 1);
    assert.deepEqual(third.stalePrimitiveTransactionIds, [oldTransactionId]);
    assert.deepEqual(third.deferredPrimitiveTransactionIds, []);
    assert.deepEqual(await primitiveCounts(pool, namespace, oldTransactionId), {
      rowEvents: 0,
      transactions: 0
    });
  } finally {
    if (previousMutationRowLimit === undefined) {
      delete process.env.PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT;
    } else {
      process.env.PLATFORM_OBJECT_INDEX_COMPACTION_MUTATION_ROW_LIMIT = previousMutationRowLimit;
    }
    await pool.query("delete from platform_dataset_kernel_primitives where namespace = $1", [namespace]);
    await pool.query("delete from platform_object_index_snapshots where namespace = $1", [namespace]);
    await pool.end();
  }
});

async function primitiveCounts(pool: pg.Pool, namespace: string, transactionId: string) {
  const result = await pool.query(
    `select
       count(*) filter (where primitive_type = 'platform_storage_kernel.primitive.row_event')::integer as row_events,
       count(*) filter (where primitive_type = 'platform_storage_kernel.primitive.dataset_transaction')::integer as transactions
     from platform_dataset_kernel_primitives
     where organization_id = 'platform' and space_id = 'platform-default' and namespace = $1
       and payload_transaction_id = $2`,
    [namespace, transactionId]
  );
  return {
    rowEvents: Number(result.rows[0]?.row_events ?? 0),
    transactions: Number(result.rows[0]?.transactions ?? 0)
  };
}

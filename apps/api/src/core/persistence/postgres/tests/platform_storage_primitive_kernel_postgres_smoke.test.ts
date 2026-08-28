import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {
  getPostgresRecord,
  listPostgresRecords,
  upsertPostgresRecord
} from "../platform_persistence_postgres_core_store.js";

const enabled = process.env.FOUNDRY_STORAGE_PRIMITIVE_KERNEL_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("Dataset primitives use their governed store and materialization reviews use Resource Kernel", {
  skip: enabled && connectionString ? false : "Set FOUNDRY_STORAGE_PRIMITIVE_KERNEL_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  const namespace = `storage-primitive-kernel-smoke-${Date.now()}`;
  const at = "2026-07-17T00:00:00.000Z";
  try {
    await client.query("begin");
    await upsertPostgresRecord(client, {
      namespace,
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      recordId: "dataset-proof",
      payload: { dataset: { datasetId: "dataset-one" }, transactionId: "tx-one", status: "active" },
      createdAt: at,
      updatedAt: at
    });
    await upsertPostgresRecord(client, {
      namespace,
      area: "materializations",
      recordType: "platform_materialization.failure_review",
      recordId: "job-one",
      payload: {
        kind: "platform_materialization_failure_review_state",
        jobId: "job-one",
        materializationId: "materialization-one",
        jobKind: "object_set",
        status: "claimed",
        revision: 1,
        actor: "smoke",
        updatedAt: at
      },
      createdAt: at,
      updatedAt: at
    });
    await client.query("commit");

    const primitive = await getPostgresRecord<{ transactionId: string }>(pool, {
      namespace,
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      recordId: "dataset-proof"
    });
    assert.equal(primitive?.payload.transactionId, "tx-one");
    assert.equal((await listPostgresRecords(pool, {
      namespace,
      area: "dataset-kernel",
      recordType: "platform_storage_kernel.primitive.active_view",
      limit: 10
    })).length, 1);

    const review = await getPostgresRecord<{ status: string }>(pool, {
      namespace,
      area: "materializations",
      recordType: "platform_materialization.failure_review",
      recordId: "job-one"
    });
    assert.equal(review?.payload.status, "claimed");

    const evidence = await pool.query(
      `select
         (select count(*) from platform_dataset_kernel_primitives where namespace = $1) as primitives,
         (select count(*) from platform_resources where namespace = $1 and kind_id = 'platform.materialization.failure-review') as reviews,
         (select count(*) from platform_resource_versions where namespace = $1 and kind_id = 'platform.materialization.failure-review') as versions`,
      [namespace]
    );
    assert.deepEqual(evidence.rows[0], { primitives: "1", reviews: "1", versions: "1" });
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.query("delete from platform_resources where namespace = $1", [namespace]);
    await pool.query("delete from platform_dataset_kernel_primitives where namespace = $1", [namespace]);
    await pool.query("delete from platform_record_summary where namespace = $1", [namespace]);
    await pool.end();
  }
});

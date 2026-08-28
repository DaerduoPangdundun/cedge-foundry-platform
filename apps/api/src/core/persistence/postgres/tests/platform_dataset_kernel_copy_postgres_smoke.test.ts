import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

import type { PlatformPersistenceRecord } from "../../platform_persistence_primitives.js";
import {
  copyPostgresDatasetKernelPrimitives,
  type DatasetKernelPrimitiveCopyResultRow
} from "../platform_persistence_postgres_dataset_kernel_copy.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";

const enabled = process.env.FOUNDRY_DATASET_KERNEL_COPY_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("Dataset Kernel COPY upserts a bounded stream inside one rollback-only transaction", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_DATASET_KERNEL_COPY_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const namespace = `dataset-kernel-copy-smoke-${Date.now()}`;
  const tenant = { organizationId: "platform", spaceId: "platform-default" };
  try {
    await client.query("begin");
    await setPostgresTenantContext(client, tenant);
    const firstRows: DatasetKernelPrimitiveCopyResultRow[] = [];
    const first = await copyPostgresDatasetKernelPrimitives(client, tenant, [
      primitive(namespace, "event-1", { revision: 1 }),
      primitive(namespace, "event-2", { revision: 1 })
    ], {
      enabled: true,
      maxBatchRows: 1,
      maxBatchBytes: 1024,
      onRows: (rows) => { firstRows.push(...rows); }
    });
    assert.equal(first, true);
    assert.equal(firstRows.length, 2);
    assert.equal(firstRows.every((row) => row.inserted === true), true);

    const secondRows: DatasetKernelPrimitiveCopyResultRow[] = [];
    const second = await copyPostgresDatasetKernelPrimitives(client, tenant, [
      primitive(namespace, "event-1", { revision: 2 })
    ], { enabled: true, onRows: (rows) => { secondRows.push(...rows); } });
    assert.equal(second, true);
    assert.equal(secondRows.length, 1);
    assert.equal(secondRows[0]?.inserted, false);

    const evidence = await client.query(
      `select primitive_id, payload
       from platform_dataset_kernel_primitives
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by primitive_id`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    assert.deepEqual(evidence.rows, [
      { primitive_id: "event-1", payload: { revision: 2 } },
      { primitive_id: "event-2", payload: { revision: 1 } }
    ]);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

function primitive(namespace: string, recordId: string, payload: unknown): PlatformPersistenceRecord<unknown> {
  return {
    namespace,
    area: "dataset-kernel",
    recordType: "row_event",
    recordId,
    payload,
    createdAt: "2026-08-10T00:00:00.000Z",
    updatedAt: "2026-08-10T00:00:01.000Z",
    organizationId: "platform",
    spaceId: "platform-default"
  };
}

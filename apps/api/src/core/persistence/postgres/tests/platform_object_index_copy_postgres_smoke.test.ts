import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";

import { copyPostgresObjectIndexObjects } from "../domains/platform_persistence_postgres_object_index_copy.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";

const enabled = process.env.FOUNDRY_OBJECT_INDEX_COPY_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("Object Index COPY keeps multi-batch staging bounded in one rollback-only transaction", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_OBJECT_INDEX_COPY_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const tenant = { organizationId: "platform", spaceId: "platform-default" };
  const namespace = `object-index-copy-smoke-${Date.now()}`;
  const snapshotId = "snapshot-copy-smoke";
  const indexedAt = "2026-08-10T00:00:00.000Z";
  const records = objectRecords(2_500);
  records.push({ ...records[0]!, displayName: "latest duplicate" });
  try {
    await client.query("begin");
    await setPostgresTenantContext(client, tenant);
    await client.query(
      `insert into platform_object_index_snapshots
        (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links, payload)
       values ($1, $2, $3, $4, false, $5::timestamptz, $6, 0, '{}'::jsonb)`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, indexedAt, records.length - 1]
    );
    const copied = await copyPostgresObjectIndexObjects(
      client,
      tenant,
      namespace,
      snapshotId,
      records,
      indexedAt,
      {
        searchText: (record) => `${record.objectId} ${record.displayName ?? ""}`,
        propertyText: (record) => ({ objectId: record.objectId })
      },
      { enabled: true, maxBatchRows: 1_000, maxBatchBytes: 64 * 1024 }
    );
    assert.equal(copied, true);
    const evidence = await client.query(
      `select count(*)::integer as count,
              max(display_name) filter (where object_key = 'Type:object-0') as duplicate_display_name
       from platform_indexed_objects
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
    );
    assert.equal(evidence.rows[0]?.count, 2_500);
    assert.equal(evidence.rows[0]?.duplicate_display_name, "latest duplicate");
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

function objectRecords(count: number): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    objectTypeId: "Type",
    objectId: `object-${index}`,
    displayName: `Object ${index}`,
    properties: { value: index, description: `bounded-copy-${index}` },
    source: { dataSourceId: "dataset:copy-smoke", providerId: "copy-smoke" },
    updatedAt: "2026-08-10T00:00:00.000Z"
  }));
}

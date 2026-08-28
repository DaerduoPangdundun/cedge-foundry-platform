import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";

import { maintainExecutionPayloadBlobs } from "./maintain_foundry_platform_execution_payload_blobs.mjs";

const enabled = process.env.FOUNDRY_EXECUTION_PAYLOAD_BLOB_GC_POSTGRES_SMOKE === "1";

test("execution payload blob GC deletes only aged unreferenced blobs in PostgreSQL", { skip: !enabled }, async () => {
  const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL;
  assert.ok(connectionString, "FOUNDRY_MIGRATION_DATABASE_URL is required");
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const suffix = randomUUID();
  const scope = {
    organizationId: `gc-org-${suffix}`,
    spaceId: `gc-space-${suffix}`,
    namespace: `gc-namespace-${suffix}`
  };
  const orphanDigest = "1".repeat(64);
  const referencedDigest = "2".repeat(64);
  const kindId = `gc-kind-${suffix}`;
  const executionId = `gc-execution-${suffix}`;
  const oldAt = "2026-08-01T00:00:00.000Z";

  try {
    await client.query(
      `insert into platform_execution_payload_blobs
         (organization_id, space_id, namespace, payload_digest, payload, logical_bytes, created_at)
       values ($1, $2, $3, $4, '{"orphan":true}'::jsonb, 15, $6::timestamptz),
              ($1, $2, $3, $5, '{"referenced":true}'::jsonb, 19, $6::timestamptz)`,
      [scope.organizationId, scope.spaceId, scope.namespace, orphanDigest, referencedDigest, oldAt]
    );
    await client.query(
      `insert into platform_execution_kinds
         (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
          allowed_statuses, terminal_statuses, default_max_attempts, json_schema, metadata, created_at, updated_at)
       values ($1, $2, $3, $4, 'GC smoke', 'GC smoke', 'platform', 'run',
               array['completed'], array['completed'], 1, '{}'::jsonb, '{}'::jsonb, $5::timestamptz, $5::timestamptz)`,
      [scope.organizationId, scope.spaceId, scope.namespace, kindId, oldAt]
    );
    await client.query(
      `insert into platform_executions
         (organization_id, space_id, namespace, execution_id, kind_id, status, current_attempt, max_attempts,
          priority, queued_at, started_at, finished_at, body, body_digest, metadata, revision,
          created_at, created_by, updated_at, updated_by)
       values ($1, $2, $3, $4, $5, 'completed', 1, 1, 0, $6::timestamptz, $6::timestamptz,
               $6::timestamptz, null, $7, '{}'::jsonb, 1, $6::timestamptz, 'gc-smoke', $6::timestamptz, 'gc-smoke')`,
      [scope.organizationId, scope.spaceId, scope.namespace, executionId, kindId, oldAt, referencedDigest]
    );

    const result = await maintainExecutionPayloadBlobs(client, {
      dryRun: false,
      now: new Date("2026-08-21T00:00:00.000Z"),
      gracePeriodMs: 24 * 60 * 60 * 1000,
      batchSize: 10,
      maxBatches: 2
    });
    assert.equal(result.status, "ok");
    assert.equal(result.deletedRows, 1);

    const remaining = await client.query(
      `select payload_digest
       from platform_execution_payload_blobs
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by payload_digest`,
      [scope.organizationId, scope.spaceId, scope.namespace]
    );
    assert.deepEqual(remaining.rows.map((row) => row.payload_digest), [referencedDigest]);
  } finally {
    await client.query(
      `delete from platform_executions
       where organization_id = $1 and space_id = $2 and namespace = $3 and execution_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, executionId]
    ).catch(() => undefined);
    await client.query(
      `delete from platform_execution_payload_blobs
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [scope.organizationId, scope.spaceId, scope.namespace]
    ).catch(() => undefined);
    await client.query(
      `delete from platform_execution_kinds
       where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, kindId]
    ).catch(() => undefined);
    client.release();
    await pool.end();
  }
});

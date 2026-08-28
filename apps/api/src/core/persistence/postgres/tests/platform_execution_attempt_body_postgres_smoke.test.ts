import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution
} from "../domains/platform_persistence_postgres_execution_kernel.js";

const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
const enabled = process.env.FOUNDRY_EXECUTION_ATTEMPT_BODY_POSTGRES_SMOKE === "1";

test("execution head and attempt body can use different bounded representations", {
  skip: enabled && connectionString
    ? false
    : "Set FOUNDRY_EXECUTION_ATTEMPT_BODY_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL."
}, async () => {
  assert.ok(connectionString);
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const suffix = `${Date.now()}-${process.pid}`;
  const scope = {
    organizationId: `execution-attempt-smoke-org-${suffix}`,
    spaceId: `execution-attempt-smoke-space-${suffix}`,
    namespace: `execution-attempt-smoke-${suffix}`
  };
  const executionId = `execution-attempt-smoke/${suffix}`;
  const timestamp = new Date().toISOString();
  const body = {
    executionId,
    status: "completed",
    artifacts: [{ content: "x".repeat(2 * 1024 * 1024) }]
  };
  const attemptBody = { executionId, status: "completed" };

  try {
    await client.query("begin");
    await registerPostgresPlatformExecutionKind(client, {
      ...scope,
      kindId: "platform.storage.attempt-body-smoke",
      displayName: "Execution attempt body smoke",
      scope: "platform",
      lifecycle: "task",
      allowedStatuses: ["completed"],
      terminalStatuses: ["completed"],
      defaultMaxAttempts: 1,
      updatedAt: timestamp
    });
    const saved = await upsertPostgresPlatformExecution(client, {
      ...scope,
      executionId,
      kindId: "platform.storage.attempt-body-smoke",
      status: "completed",
      attempt: 1,
      maxAttempts: 1,
      queuedAt: timestamp,
      startedAt: timestamp,
      finishedAt: timestamp,
      body,
      attemptBody,
      changedAt: timestamp
    });
    assert.deepEqual(saved.body, body);

    const stored = await client.query<{
      head_body: unknown;
      attempt_body: unknown;
      physical_head_body: unknown;
      physical_attempt_body: unknown;
      head_digest: string;
      attempt_digest: string;
      head_bytes: number;
      attempt_bytes: number;
    }>(
      `select execution_records.body as head_body, attempt_records.body as attempt_body,
              executions.body as physical_head_body, attempts.body as physical_attempt_body,
              executions.body_digest as head_digest, attempts.body_digest as attempt_digest,
              pg_column_size(head_payload.payload)::int as head_bytes,
              pg_column_size(attempt_payload.payload)::int as attempt_bytes
       from platform_executions executions
       join platform_execution_records execution_records
         on execution_records.organization_id = executions.organization_id
        and execution_records.space_id = executions.space_id
        and execution_records.namespace = executions.namespace
        and execution_records.execution_id = executions.execution_id
       join platform_execution_attempt_refs refs
         on refs.organization_id = executions.organization_id
        and refs.space_id = executions.space_id
        and refs.namespace = executions.namespace
        and refs.execution_id = executions.execution_id
        and refs.attempt = executions.current_attempt
       join platform_execution_attempts attempts
         on attempts.organization_id = refs.organization_id
        and attempts.space_id = refs.space_id
        and attempts.namespace = refs.namespace
        and attempts.execution_id = refs.execution_id
        and attempts.attempt = refs.attempt
        and attempts.started_at = refs.attempt_started_at
       join platform_execution_attempt_records attempt_records
         on attempt_records.organization_id = attempts.organization_id
        and attempt_records.space_id = attempts.space_id
        and attempt_records.namespace = attempts.namespace
        and attempt_records.execution_id = attempts.execution_id
        and attempt_records.attempt = attempts.attempt
        and attempt_records.started_at = attempts.started_at
       join platform_execution_payload_blobs head_payload
         on head_payload.organization_id = executions.organization_id
        and head_payload.space_id = executions.space_id
        and head_payload.namespace = executions.namespace
        and head_payload.payload_digest = executions.body_digest
       join platform_execution_payload_blobs attempt_payload
         on attempt_payload.organization_id = attempts.organization_id
        and attempt_payload.space_id = attempts.space_id
        and attempt_payload.namespace = attempts.namespace
        and attempt_payload.payload_digest = attempts.body_digest
       where executions.organization_id = $1 and executions.space_id = $2
         and executions.namespace = $3 and executions.execution_id = $4`,
      [scope.organizationId, scope.spaceId, scope.namespace, executionId]
    );
    assert.equal(stored.rowCount, 1);
    assert.deepEqual(stored.rows[0]?.head_body, body);
    assert.deepEqual(stored.rows[0]?.attempt_body, attemptBody);
    assert.equal(stored.rows[0]?.physical_head_body, null);
    assert.equal(stored.rows[0]?.physical_attempt_body, null);
    assert.match(stored.rows[0]?.head_digest ?? "", /^[0-9a-f]{64}$/u);
    assert.match(stored.rows[0]?.attempt_digest ?? "", /^[0-9a-f]{64}$/u);
    assert.notEqual(stored.rows[0]?.head_digest, stored.rows[0]?.attempt_digest);
    assert.ok((stored.rows[0]?.head_bytes ?? 0) > (stored.rows[0]?.attempt_bytes ?? 0) * 100);
    const payloadCount = await client.query<{ count: string }>(
      `select count(*)::text as count from platform_execution_payload_blobs
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [scope.organizationId, scope.spaceId, scope.namespace]
    );
    assert.equal(payloadCount.rows[0]?.count, "2");
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.end();
  }
});

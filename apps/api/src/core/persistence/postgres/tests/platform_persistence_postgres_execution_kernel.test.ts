import assert from "node:assert/strict";
import test from "node:test";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "../domains/platform_persistence_postgres_execution_kernel.js";

const startedAt = "2026-07-17T07:00:00.000Z";
const finishedAt = "2026-07-17T07:01:00.000Z";

test("execution kernel writes a validated head and returns it after routing the immutable attempt", async () => {
  const queries: Query[] = [];
  const client = executionClient(queries);
  await registerPostgresPlatformExecutionKind(client as never, logicKind());
  const saved = await upsertPostgresPlatformExecution(client as never, logicRun("run-one"));

  assert.equal(saved.executionId, "logic/run/run-one");
  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_execution_kinds/);
  assert.match(sql, /\$8 = any\(allowed_statuses\)/);
  assert.match(sql, /insert into platform_executions/);
  assert.match(sql, /insert into platform_execution_attempt_refs/);
  assert.match(sql, /insert into platform_execution_attempts/);
  assert.match(sql, /insert into platform_execution_payload_blobs/);
  assert.match(sql, /body_digest = excluded\.body_digest/);
  assert.match(sql, /platform_execution_attempt_status_is_terminal/);
  assert.match(sql, /excluded\.current_attempt >= platform_executions\.current_attempt/);
  assert.doesNotMatch(sql, /returning \*/);
  assert.match(sql, /\$21::jsonb/);
  assert.match(sql, /select saved\.\* from saved join routed/);
});

test("execution kernel bulk writes retain catalog validation and attempt routing", async () => {
  const queries: Query[] = [];
  const client = executionClient(queries);
  await upsertPostgresPlatformExecutions(client as never, [logicRun("run-one"), logicRun("run-two")]);

  const payloadInsert = queries.find((query) => query.sql.includes("insert into platform_execution_payload_blobs"));
  const bulk = queries.find((query) => query.sql.includes("select count(*)::int as saved_count"));
  assert.ok(payloadInsert);
  assert.ok(bulk);
  assert.match(payloadInsert.sql, /distinct on \(organization_id, space_id, namespace, payload_digest\)/);
  assert.match(bulk.sql, /rows\.status = any\(kinds\.allowed_statuses\)/);
  assert.match(bulk.sql, /insert into platform_executions/);
  assert.match(bulk.sql, /insert into platform_execution_attempt_refs/);
  assert.match(bulk.sql, /insert into platform_execution_attempts/);
  const rows = JSON.parse(String(bulk.params?.[0])) as Array<Record<string, unknown>>;
  assert.deepEqual(rows.map((row) => row.execution_id), ["logic/run/run-one", "logic/run/run-two"]);
  assert.deepEqual(rows.map((row) => row.attempt_body), [null, null]);
  assert.equal(rows.every((row) => /^[a-f0-9]{64}$/u.test(String(row.body_digest))), true);
  assert.deepEqual(rows.map((row) => row.attempt_body_digest), rows.map((row) => row.body_digest));
});

interface Query {
  sql: string;
  params?: unknown[];
}

function executionClient(queries: Query[]) {
  return {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("select count(*)::int as saved_count")) {
        const rows = JSON.parse(String(params?.[0])) as unknown[];
        return { rows: [{ saved_count: rows.length }], rowCount: 1 };
      }
      if (sql.includes("select saved.* from saved join routed")) {
        return {
          rows: [{
            organization_id: params?.[0],
            space_id: params?.[1],
            namespace: params?.[2],
            execution_id: params?.[3],
            kind_id: params?.[4],
            parent_execution_id: params?.[5],
            project_id: params?.[6],
            resource_id: params?.[8],
            correlation_id: params?.[19],
            status: params?.[7],
            current_attempt: params?.[9],
            max_attempts: params?.[10] ?? 1,
            priority: params?.[11],
            queued_at: params?.[12],
            started_at: params?.[13],
            finished_at: params?.[14],
            body: JSON.parse(String(params?.[15])),
            metadata: JSON.parse(String(params?.[16])),
            revision: 1,
            created_at: params?.[13],
            created_by: params?.[18],
            updated_at: params?.[17],
            updated_by: params?.[18]
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    }
  };
}

function logicKind() {
  return {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    kindId: "platform.logic.run",
    displayName: "Logic run",
    scope: "mixed" as const,
    lifecycle: "run" as const,
    allowedStatuses: ["queued", "running", "completed", "blocked", "failed"],
    terminalStatuses: ["completed", "blocked", "failed"],
    defaultMaxAttempts: 1,
    updatedAt: startedAt
  };
}

function logicRun(runId: string) {
  return {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    executionId: `logic/run/${runId}`,
    kindId: "platform.logic.run",
    projectId: "project-a",
    resourceId: "logic-a",
    correlationId: "logic-function-a",
    status: "completed",
    attempt: 1,
    maxAttempts: 1,
    queuedAt: startedAt,
    startedAt,
    finishedAt,
    body: { runId, status: "completed", startedAt, completedAt: finishedAt },
    metadata: { functionId: "logic-a" },
    changedAt: finishedAt,
    changedBy: "tester"
  };
}

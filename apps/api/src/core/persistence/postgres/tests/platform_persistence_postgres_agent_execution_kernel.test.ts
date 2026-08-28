import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformAgentHarnessRunRecord, PlatformAgentRunRecord } from "#shared/agents";
import { PostgresPlatformAgentPersistence } from "../domains/platform_persistence_postgres_agents_repository.js";
import {
  AGENT_HARNESS_RUN_EXECUTION_KIND,
  AGENT_RUN_EXECUTION_KIND,
  agentHarnessRunExecutionInput,
  agentRunExecutionInput
} from "../domains/platform_persistence_postgres_agents_executions.js";

const generatedAt = "2026-07-17T10:00:00.000Z";
const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

test("Agent run and harness adapters use correlation-scoped execution heads", async () => {
  const queries: Query[] = [];
  const run = agentRun("run-one");
  const harnessRun = agentHarnessRun("harness-one");
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (params?.[3] === "agent/run/run-one" || params?.[3] === AGENT_RUN_EXECUTION_KIND) {
        return { rows: [{ body: run }], rowCount: 1 };
      }
      if (params?.[3] === "agent/harness-run/harness-one" || params?.[3] === AGENT_HARNESS_RUN_EXECUTION_KIND) {
        return { rows: [{ body: harnessRun }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformAgentPersistence({
    connect: async () => client
  } as never, async () => undefined);

  assert.equal((await persistence.getAgentRun("foundry", "run-one", TEST_TENANT))?.runId, "run-one");
  assert.equal((await persistence.listAgentRuns("foundry", "agent-one", 20, {
    ...TEST_TENANT,
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "dataset"
  }))[0]?.runId, "run-one");
  assert.equal((await persistence.getAgentHarnessRun("foundry", "harness-one", TEST_TENANT))?.harnessRunId, "harness-one");
  assert.equal((await persistence.listAgentHarnessRuns("foundry", "agent-one", 100, TEST_TENANT))[0]?.harnessRunId, "harness-one");

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /from platform_execution_records/);
  assert.match(sql, /correlation_id = \$5/);
  assert.match(sql, /metadata->>'resourceType'/);
  assert.match(sql, /order by started_at desc, execution_id desc/);
  assert.doesNotMatch(sql, /platform_agent_(?:run_refs|runs|harness_run_refs|harness_runs)/);
});

test("Agent execution inputs preserve domain identity through generic correlation", () => {
  const runInput = agentRunExecutionInput({
    ...TEST_TENANT,
    kind: "agent-run.upsert",
    namespace: "foundry",
    run: agentRun("run-one")
  });
  const harnessInput = agentHarnessRunExecutionInput({
    ...TEST_TENANT,
    kind: "agent-harness-run.upsert",
    namespace: "foundry",
    run: agentHarnessRun("harness-one")
  });

  assert.equal(runInput.executionId, "agent/run/run-one");
  assert.equal(runInput.correlationId, "agent-one");
  assert.equal(runInput.kindId, AGENT_RUN_EXECUTION_KIND);
  assert.equal(harnessInput.executionId, "agent/harness-run/harness-one");
  assert.equal(harnessInput.correlationId, "agent-one");
  assert.equal(harnessInput.kindId, AGENT_HARNESS_RUN_EXECUTION_KIND);
});

interface Query {
  sql: string;
  params?: unknown[];
}

function agentRun(runId: string): PlatformAgentRunRecord {
  return {
    runId,
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "dataset",
    status: "completed",
    createdAt: generatedAt,
    generatedAt,
    audit: { actor: "tester" }
  } as unknown as PlatformAgentRunRecord;
}

function agentHarnessRun(harnessRunId: string): PlatformAgentHarnessRunRecord {
  return {
    harnessRunId,
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "dataset",
    status: "passed",
    total: 1,
    passed: 1,
    failed: 0,
    cases: [],
    createdAt: generatedAt,
    generatedAt,
    actor: "tester"
  } as unknown as PlatformAgentHarnessRunRecord;
}

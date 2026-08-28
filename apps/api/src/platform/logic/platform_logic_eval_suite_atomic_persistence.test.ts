import assert from "node:assert/strict";
import { it } from "node:test";
import type { LogicEvalRunRecord, LogicFunctionRunRecord } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getPersistedLogicEvalRun,
  persistLogicEvalSuiteRun
} from "./platform_logic_eval_runs.js";
import { getPersistedLogicRun } from "./platform_logic_runs.js";

const STORAGE = { namespace: "logic-eval-suite-atomic-test" };
const TENANT = { organizationId: "org-logic", spaceId: "space-logic" };

it("commits all eval suite runs, events, and Dataset Kernel projections in one batch", async () => {
  const persistence = createMemoryPlatformPersistence();
  const originalWriteBatch = persistence.writeBatch.bind(persistence);
  const capturedBatches: Parameters<typeof persistence.writeBatch>[0][] = [];
  persistence.writeBatch = async (operations) => {
    capturedBatches.push(operations);
    throw new Error("injected eval suite batch failure");
  };
  const functionRuns = [logicRun("run-one"), logicRun("run-two")];
  const evalRun = logicEvalRun();

  await assert.rejects(
    persistLogicEvalSuiteRun("unused", functionRuns, evalRun, STORAGE, persistence, TENANT),
    /injected eval suite batch failure/
  );

  assert.equal(capturedBatches.length, 1);
  assert.deepEqual(
    capturedBatches[0]
      .filter((operation) => operation.kind === "logic-run.upsert")
      .map((operation) => operation.run.runId),
    ["run-one", "run-two"]
  );
  assert.equal(
    capturedBatches[0].filter((operation) => operation.kind === "logic-eval-run.upsert").length,
    1
  );
  const events = capturedBatches[0]
    .filter((operation) => operation.kind === "event.append")
    .map((operation) => operation.event);
  assert.equal(events.length, 3);
  assert.deepEqual(
    events.map((event) => ({
      organizationId: event.organizationId,
      spaceId: event.spaceId,
      recordId: event.recordId
    })),
    [
      { ...TENANT, recordId: "run-one" },
      { ...TENANT, recordId: "run-two" },
      { ...TENANT, recordId: "eval-one" }
    ]
  );

  persistence.writeBatch = originalWriteBatch;
  assert.equal(await getPersistedLogicRun("unused", "run-one", STORAGE, persistence, TENANT), null);
  assert.equal(await getPersistedLogicRun("unused", "run-two", STORAGE, persistence, TENANT), null);
  assert.equal(await getPersistedLogicEvalRun("unused", "eval-one", STORAGE, persistence, TENANT), null);
});

function logicRun(runId: string): LogicFunctionRunRecord {
  return {
    runId,
    functionId: "logic.test.one",
    projectId: "project-one",
    resourceId: "resource-one",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-07-22T00:00:00.000Z",
    completedAt: "2026-07-22T00:00:01.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function logicEvalRun(): LogicEvalRunRecord {
  return {
    evalRunId: "eval-one",
    suiteId: "suite-one",
    functionId: "logic.test.one",
    projectId: "project-one",
    resourceId: "resource-one",
    status: "passing",
    startedAt: "2026-07-22T00:00:00.000Z",
    completedAt: "2026-07-22T00:00:01.000Z",
    mode: "read_only",
    dryRun: true,
    cases: [],
    summary: { total: 0, passed: 0, failed: 0, blocked: 0, metrics: {} },
    problems: []
  };
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  assertPlatformExecutionKindDefinition,
  assertPlatformExecutionUpsert
} from "./platform_execution_kernel.js";

test("execution kinds keep business statuses in catalog data", () => {
  const kind = assertPlatformExecutionKindDefinition({
    namespace: "foundry-platform",
    kindId: "platform.logic.run",
    displayName: "Logic run",
    scope: "mixed",
    lifecycle: "run",
    allowedStatuses: ["queued", "running", "completed", "blocked", "failed"],
    terminalStatuses: ["completed", "blocked", "failed"],
    defaultMaxAttempts: 1
  });
  assert.deepEqual(kind.terminalStatuses, ["completed", "blocked", "failed"]);
  assert.throws(
    () => assertPlatformExecutionKindDefinition({ ...kind, terminalStatuses: ["unknown"] }),
    /subset/
  );
});

test("execution writes validate attempt and time invariants", () => {
  const execution = assertPlatformExecutionUpsert({
    namespace: "foundry-platform",
    executionId: "logic/run/run-one",
    kindId: "platform.logic.run",
    status: "completed",
    attempt: 1,
    queuedAt: "2026-07-17T00:00:00.000Z",
    startedAt: "2026-07-17T00:00:00.000Z",
    finishedAt: "2026-07-17T00:01:00.000Z",
    changedAt: "2026-07-17T00:01:00.000Z",
    body: { runId: "run-one" }
  });
  assert.equal(execution.executionId, "logic/run/run-one");
  assert.throws(() => assertPlatformExecutionUpsert({ ...execution, attempt: 2, maxAttempts: 1 }), /max attempts/);
  assert.throws(
    () => assertPlatformExecutionUpsert({ ...execution, finishedAt: "2026-07-16T23:59:00.000Z" }),
    /precede/
  );
});

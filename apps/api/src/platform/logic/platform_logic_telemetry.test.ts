import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { executeLogicRun } from "./platform_logic_execution.js";

test("automatically creates one request log and a root execution span", async () => {
  const definition = functionDefinition();
  const run = await executeLogicRun(
    definition,
    { functionId: definition.id, input: {}, mode: "read_only" },
    "read_only",
    { functionsById: new Map([[definition.id, definition]]), depth: 0 }
  );

  assert.equal(run.telemetry?.logs.length, 1);
  assert.equal(run.telemetry?.spans[0]?.name, "foundry.function.execute");
  assert.equal(run.telemetry?.spans[0]?.attributes["foundry.function.version"], "2.0.0");
  assert.equal(run.telemetry?.metrics.executionDurationMs, run.telemetry?.spans[0]?.durationMs);
  assert.equal(run.telemetry?.logs[0]?.attributes["foundry.function.run_id"], run.runId);
});

function functionDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.telemetry",
    title: "Telemetry",
    description: "Telemetry",
    version: "2.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}

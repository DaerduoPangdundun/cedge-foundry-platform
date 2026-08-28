import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  logicFunctionExecutionScope,
  logicHistoryRecordVisibleToActor
} from "./platform_logic_execution_scope.js";

describe("platform logic execution scope", () => {
  it("defaults missing definition scope to user scoped and preserves explicit project scope", () => {
    const definition = logicDefinition();
    assert.equal(logicFunctionExecutionScope(definition), "user_scoped");
    definition.execution.scope = "project_scoped";
    assert.equal(logicFunctionExecutionScope(definition), "project_scoped");
  });

  it("fails legacy and user-scoped history closed to the owning actor", () => {
    assert.equal(logicHistoryRecordVisibleToActor({ actor: "owner" }, { actorId: "owner" }), true);
    assert.equal(logicHistoryRecordVisibleToActor({ actor: "other" }, { actorId: "owner" }), false);
    assert.equal(logicHistoryRecordVisibleToActor({ executionScope: "user_scoped" }, { actorId: "owner" }), false);
    assert.equal(logicHistoryRecordVisibleToActor({
      actor: "other",
      executionScope: "project_scoped"
    }, { actorId: "owner" }), false);
    assert.equal(logicHistoryRecordVisibleToActor({
      actor: "other",
      executionScope: "project_scoped",
      executionPrincipal: { kind: "project", principalId: "project-runtime-one", projectId: "project-one" }
    }, { actorId: "owner" }), true);
  });
});

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.scope.test",
    title: "Scope test",
    description: "Execution scope fixture",
    version: "1.0.0",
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
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-08-23T00:00:00.000Z"
  };
}

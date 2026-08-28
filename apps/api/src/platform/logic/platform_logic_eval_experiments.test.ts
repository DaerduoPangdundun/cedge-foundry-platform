import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicEvalSuiteDefinition, LogicFunctionDefinition } from "#shared/logic";
import {
  createLogicEvalExperimentPlan,
  logicEvalExperimentRunMetadata,
  logicEvalSuiteWithExperimentParameters
} from "./platform_logic_eval_experiments.js";

describe("Logic Evaluation experiments", () => {
  it("builds a deterministic bounded grid in Function input order", () => {
    const plan = createLogicEvalExperimentPlan({
      name: "Prompt and model",
      parameters: {
        prompt: ["brief", "detailed"],
        model: ["model-a", "model-b"]
      }
    }, definition(), 2, 3)!;

    assert.deepEqual(plan.parameterOptions, {
      model: ["model-a", "model-b"],
      prompt: ["brief", "detailed"]
    });
    assert.deepEqual(plan.combinations, [
      { model: "model-a", prompt: "brief" },
      { model: "model-a", prompt: "detailed" },
      { model: "model-b", prompt: "brief" },
      { model: "model-b", prompt: "detailed" }
    ]);
    assert.deepEqual(logicEvalExperimentRunMetadata(plan, plan.combinations[1]!, 2), {
      experimentId: plan.experimentId,
      name: "Prompt and model",
      combinationIndex: 2,
      combinationCount: 4,
      parameters: { model: "model-a", prompt: "detailed" }
    });
  });

  it("overrides each case input without mutating the suite", () => {
    const suite = evalSuite();
    const overridden = logicEvalSuiteWithExperimentParameters(suite, definition(), {
      model: "model-b",
      prompt: "experiment"
    });
    assert.deepEqual(overridden.caseDefinitions?.[0]?.input, {
      model: "model-b",
      prompt: "experiment",
      untouched: true
    });
    assert.deepEqual(suite.caseDefinitions?.[0]?.input, {
      model: "case-default",
      prompt: "case-default",
      untouched: true
    });
  });

  it("applies experiment parameters to generated suite cases", () => {
    const suite = { ...evalSuite(), cases: 2, caseDefinitions: undefined };
    const overridden = logicEvalSuiteWithExperimentParameters(suite, definition(), { prompt: "generated experiment" });

    assert.equal(overridden.caseDefinitions?.length, 2);
    assert.deepEqual(overridden.caseDefinitions?.map((testCase) => testCase.input), [
      { prompt: "generated experiment" },
      { prompt: "generated experiment" }
    ]);
  });

  it("rejects unknown, duplicate, explosive, and over-budget grids", () => {
    assert.throws(() => createLogicEvalExperimentPlan({
      name: "Unknown",
      parameters: { missing: [1] }
    }, definition(), 1, 1), /unknown Function inputs/);
    assert.throws(() => createLogicEvalExperimentPlan({
      name: "Duplicate",
      parameters: { model: ["same", "same"] }
    }, definition(), 1, 1), /values must be unique/);
    assert.throws(() => createLogicEvalExperimentPlan({
      name: "Explosive",
      parameters: { model: Array.from({ length: 6 }, (_, index) => index), prompt: [1, 2, 3, 4, 5] }
    }, definition(), 1, 1), /must not exceed 25 combinations/);
    assert.throws(() => createLogicEvalExperimentPlan({
      name: "Work budget",
      parameters: { model: Array.from({ length: 11 }, (_, index) => index) }
    }, definition(), 50, 1), /must not exceed 500 case iterations/);
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.experiment",
    title: "Experiment",
    description: "Experiment",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "model", label: "Model", type: "string", required: false },
      { id: "prompt", label: "Prompt", type: "string", required: true }
    ],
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
    evalSuiteIds: ["eval.experiment"],
    tags: [],
    updatedAt: "2026-08-24T00:00:00.000Z"
  };
}

function evalSuite(): LogicEvalSuiteDefinition {
  return {
    id: "eval.experiment",
    functionId: "logic.experiment",
    title: "Experiment suite",
    status: "active",
    cases: 1,
    metrics: [],
    caseDefinitions: [{
      id: "case-one",
      title: "Case one",
      input: { model: "case-default", prompt: "case-default", untouched: true }
    }]
  };
}

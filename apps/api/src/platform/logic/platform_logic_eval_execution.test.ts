import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicEvalSuiteDefinition, LogicFunctionDefinition } from "#shared/logic";
import { simulateLogicEvalRun } from "./platform_logic_eval_execution.js";
import type { LogicExecutionRuntime } from "./platform_logic_execution.js";

describe("platform logic eval execution", () => {
  it("does not fabricate a legacy case for an explicitly empty materialized source", async () => {
    const definition = logicFunction();
    const { evalRun, functionRuns } = await simulateLogicEvalRun(
      { ...evalSuite(), cases: 0, caseDefinitions: [] },
      definition,
      { suiteId: "suite-1", functionId: definition.id, actor: "user_admin", dryRun: true },
      "read_only",
      runtime(),
      undefined,
      undefined,
      [{
        sourceId: "customers",
        kind: "object_set",
        objectTypeId: "customer",
        generatedCases: 0,
        resolution: "current_authorized_records"
      }]
    );
    assert.deepEqual(functionRuns, []);
    assert.deepEqual(evalRun.cases, []);
    assert.equal(evalRun.caseSources?.[0]?.generatedCases, 0);
    assert.equal(evalRun.status, "blocked");
    assert.equal(evalRun.problems[0]?.code, "logic_eval_no_materialized_cases");
  });

  it("does not synthesize generated eval case input", async () => {
    const definition = logicFunction();
    const { evalRun, functionRuns } = await simulateLogicEvalRun(
      evalSuite(),
      definition,
      { suiteId: "suite-1", functionId: definition.id, actor: "user_admin", dryRun: true },
      "read_only",
      { ...runtime(), principal: { id: "user_admin", source: "verified_session" } }
    );

    assert.deepEqual(functionRuns[0]?.input, {});
    assert.equal(functionRuns[0]?.status, "failed");
    assert.deepEqual(functionRuns[0]?.executionPrincipal, { kind: "user", principalId: "user_admin" });
    assert.deepEqual(evalRun.executionPrincipal, { kind: "user", principalId: "user_admin" });
    assert.equal(evalRun.cases[0]?.status, "failed");
    assert.ok(evalRun.problems.some((problem) => problem.code === "required_input_missing"));
  });

  it("runs a selected test case for each requested iteration", async () => {
    const definition = logicFunction();
    const suite: LogicEvalSuiteDefinition = {
      ...evalSuite(),
      cases: 2,
      caseDefinitions: [
        { id: "case-one", title: "First", input: { query: "one" }, expectedStatus: "completed" },
        { id: "case-two", title: "Second", input: { query: "two" }, expectedStatus: "completed" }
      ]
    };
    let runIndex = 0;
    const { evalRun, functionRuns } = await simulateLogicEvalRun(
      suite,
      definition,
      { suiteId: suite.id, functionId: definition.id, caseIds: ["case-two"], iterations: 3, dryRun: true },
      "read_only",
      runtime(),
      async (request) => ({
        runId: `run-${++runIndex}`,
        functionId: definition.id,
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-01T00:00:00.000Z",
        completedAt: "2026-08-01T00:00:00.010Z",
        input: request.input,
        outputs: { answer: "ok" },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      })
    );

    assert.equal(functionRuns.length, 3);
    assert.deepEqual(functionRuns.map((run) => run.input), [
      { query: "two" }, { query: "two" }, { query: "two" }
    ]);
    assert.deepEqual(evalRun.cases.map((item) => item.iteration), [1, 2, 3]);
    assert.equal(new Set(evalRun.cases.map((item) => item.caseRunId)).size, 3);
    assert.equal(evalRun.summary.total, 3);
  });

  it("keeps the evaluator actual value separate from whether its Boolean objective passed", async () => {
    const definition = logicFunction();
    const suite: LogicEvalSuiteDefinition = {
      ...evalSuite(),
      evaluatorObjectives: { completes_read_only: { kind: "boolean", expected: false } },
      caseDefinitions: [{ id: "case-one", title: "Expected block", input: { query: "one" } }]
    };
    const { evalRun } = await simulateLogicEvalRun(
      suite,
      definition,
      { suiteId: suite.id, functionId: definition.id, dryRun: true },
      "read_only",
      runtime(),
      async (request) => ({
        runId: "run-one",
        functionId: definition.id,
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-01T00:00:00.000Z",
        completedAt: "2026-08-01T00:00:00.010Z",
        input: request.input,
        outputs: { answer: "ok" },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      })
    );

    assert.equal(evalRun.cases[0]?.metricValues?.completes_read_only, true);
    assert.equal(evalRun.cases[0]?.metrics.completes_read_only, false);
    assert.equal(evalRun.cases[0]?.status, "failed");
    assert.ok(evalRun.cases[0]?.problems.some((problem) => problem.code === "metric_failed"));
  });

  it("executes Ontology cases with resolved records but persists only object identity", async () => {
    const definition = logicFunction();
    definition.inputs = [{
      id: "observation",
      label: "Observation",
      type: "object",
      objectTypeId: "Observation",
      required: true
    }];
    definition.ontologyBinding.objectTypeIds = ["Observation"];
    const suite: LogicEvalSuiteDefinition = {
      ...evalSuite(),
      caseDefinitions: [{
        id: "ontology-case",
        title: "Current observation",
        input: {
          observation: {
            objectTypeId: "Observation",
            objectId: "observation-one",
            properties: { status: "client-stale" }
          }
        }
      }]
    };
    let executedInput: Record<string, unknown> = {};
    const { functionRuns } = await simulateLogicEvalRun(
      suite,
      definition,
      { suiteId: suite.id, functionId: definition.id, actor: "user-one", dryRun: true },
      "read_only",
      runtime(),
      async (request) => {
        executedInput = request.input;
        return {
          runId: "run-ontology",
          functionId: definition.id,
          status: "completed",
          mode: "read_only",
          actor: request.actor,
          startedAt: "2026-08-23T00:00:00.000Z",
          completedAt: "2026-08-23T00:00:00.010Z",
          input: request.input,
          outputs: { answer: "ok" },
          blocks: [],
          trace: [],
          problems: [],
          proposalRequired: false,
          audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
        };
      },
      async (request) => ({
        ...request,
        input: {
          observation: {
            objectTypeId: "Observation",
            objectId: "observation-one",
            properties: { status: "server-current" }
          }
        }
      })
    );

    assert.deepEqual(executedInput.observation, {
      objectTypeId: "Observation",
      objectId: "observation-one",
      properties: { status: "server-current" }
    });
    assert.deepEqual(functionRuns[0]?.input.observation, {
      objectTypeId: "Observation",
      objectId: "observation-one"
    });
    assert.deepEqual(functionRuns[0]?.audit.ontologyInputs, {
      parameterIds: ["observation"],
      objectCount: 1,
      resolution: "current_authorized_records"
    });
  });

  it("evaluates a Function object output against an ObjectSet expected projection", async () => {
    const definition = logicFunction();
    definition.outputs = [
      {
        id: "selectedAccount",
        label: "Selected account",
        type: "object",
        objectTypeId: "Account",
        required: true
      },
      {
        id: "candidateAccounts",
        label: "Candidate accounts",
        type: "object_set",
        objectTypeId: "Account",
        required: true
      }
    ];
    definition.ontologyBinding.objectTypeIds = ["Account"];
    const suite: LogicEvalSuiteDefinition = {
      ...evalSuite(),
      metrics: ["selected_account_allowed", "candidate_account_count_valid"],
      builtInEvaluators: [{
        id: "selected-account-in-allowed-set",
        evaluatorId: "object_set_contains",
        outputMappings: { selected_account_allowed: { outputId: "value" } },
        actual: { kind: "tested_output", path: "selectedAccount" },
        expected: { kind: "expected", path: "allowedAccounts" }
      }, {
        id: "candidate-account-count-range",
        evaluatorId: "object_set_size_range",
        outputMappings: { candidate_account_count_valid: { outputId: "value" } },
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "static", value: { min: 1, max: 2 } }
      }],
      evaluatorObjectives: {
        selected_account_allowed: { kind: "boolean", expected: true },
        candidate_account_count_valid: { kind: "boolean", expected: true }
      },
      caseDefinitions: [{
        id: "object-set-case",
        title: "Current allowed accounts",
        input: { query: "select account" },
        expected: {
          allowedAccounts: [
            { objectTypeId: "Account", objectId: "account-one" },
            { objectTypeId: "Account", objectId: "account-two" }
          ]
        }
      }]
    };

    const { evalRun } = await simulateLogicEvalRun(
      suite,
      definition,
      { suiteId: suite.id, functionId: definition.id, dryRun: true },
      "read_only",
      runtime(),
      async (request) => ({
        runId: "run-object-set-membership",
        functionId: definition.id,
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-24T00:00:00.000Z",
        completedAt: "2026-08-24T00:00:00.010Z",
        input: request.input,
        outputs: {
          selectedAccount: {
            objectTypeId: "Account",
            objectId: "account-two",
            properties: { classification: "governed" }
          },
          candidateAccounts: [
            { objectTypeId: "Account", objectId: "account-one" },
            { objectTypeId: "Account", objectId: "account-two" }
          ]
        },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      })
    );

    assert.equal(evalRun.cases[0]?.metricValues?.selected_account_allowed, true);
    assert.equal(evalRun.cases[0]?.metrics.selected_account_allowed, true);
    assert.equal(evalRun.cases[0]?.metricValues?.candidate_account_count_valid, true);
    assert.equal(evalRun.cases[0]?.metrics.candidate_account_count_valid, true);
    assert.equal(evalRun.cases[0]?.status, "passed");
  });
});

function runtime(): LogicExecutionRuntime {
  return {
    depth: 0,
    functionsById: new Map()
  };
}

function evalSuite(): LogicEvalSuiteDefinition {
  return {
    id: "suite-1",
    functionId: "logic.eval.no-sample",
    title: "Generated eval",
    status: "active",
    cases: 1,
    metrics: ["completes_read_only"]
  };
}

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.eval.no-sample",
    title: "No sample eval",
    description: "Eval case generation should not invent inputs.",
    version: "1.0.0",
    status: "stable",
    inputs: [{ id: "query", label: "Query", type: "string", required: true }],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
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
    evalSuiteIds: ["suite-1"],
    tags: ["source-neutral"],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

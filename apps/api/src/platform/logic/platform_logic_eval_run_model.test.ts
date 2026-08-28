import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicEvalCaseDefinition,
  LogicEvalCaseRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "#shared/logic";
import {
  evaluateLogicEvalMetric,
  logicEvalEvaluatorCatalog,
  logicEvalCaseProblems,
  summarizeLogicEvalCases
} from "./platform_logic_eval_run_model.js";

describe("platform logic eval run model", () => {
  it("evaluates metrics and converts failed expectations into case problems", () => {
    const definition = logicFunction();
    const suite = evalSuite(["all_bound_tools_completed", "completes_read_only"]);
    const evalCase: LogicEvalCaseDefinition = {
      id: "case-1",
      title: "Case 1",
      input: {},
      expectedStatus: "completed",
      requiredOutputKeys: ["answer"],
      expectedAudit: { toolCalls: 1 }
    };
    const run = logicRun({
      outputs: {},
      audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 1 },
      blocks: [{ blockId: "semantic-search", kind: "execute_function", status: "failed", summary: "failed" }]
    });
    const metricResults = Object.fromEntries(suite.metrics.map((metric) => [
      metric,
      evaluateLogicEvalMetric(metric, suite, definition, run, evalCase)
    ]));

    assert.deepEqual(metricResults, {
      all_bound_tools_completed: false,
      completes_read_only: true
    });
    assert.deepEqual(logicEvalCaseProblems(suite, definition, run, evalCase, metricResults).map((problem) => problem.code), [
      "required_output_missing",
      "audit_count_mismatch",
      "metric_failed"
    ]);
  });

  it("summarizes eval case metric pass counts", () => {
    const cases: LogicEvalCaseRunRecord[] = [
      evalCaseRun("case-1", "passed", { exact: true, safety: true }),
      evalCaseRun("case-2", "failed", { exact: false, safety: true }),
      evalCaseRun("case-3", "blocked", { exact: false })
    ];

    assert.deepEqual(summarizeLogicEvalCases(cases, ["exact", "safety"]), {
      total: 3,
      passed: 1,
      failed: 1,
      blocked: 1,
      metrics: {
        exact: { passed: 1, total: 3 },
        safety: { passed: 2, total: 3 }
      }
    });
  });

  it("advertises only implemented evaluators and fails closed for an unknown evaluator", () => {
    const definition = logicFunction();
    assert.deepEqual(logicEvalEvaluatorCatalog(definition).map((evaluator) => evaluator.id), [
      "exact_match",
      "exact_boolean_match",
      "exact_boolean_array_match",
      "exact_string_match",
      "exact_string_array_match",
      "regex_match",
      "levenshtein_distance",
      "string_length",
      "keyword_checker",
      "exact_object_match",
      "exact_numeric_match",
      "exact_numeric_array_match",
      "integer_range",
      "floating_point_range",
      "temporal_range",
      "object_set_contains",
      "object_set_size_range",
      "completes_read_only",
      "does_not_require_source_connector",
      "all_bound_tools_completed"
    ]);
    const suite = evalSuite(["invented_metric"]);
    const evalCase: LogicEvalCaseDefinition = { id: "case-1", title: "Case 1", input: {} };
    const result = evaluateLogicEvalMetric("invented_metric", suite, definition, logicRun(), evalCase);
    assert.equal(result, false);
    assert.equal(logicEvalCaseProblems(suite, definition, logicRun(), evalCase, { invented_metric: result })[0]?.code,
      "unsupported_evaluator");
  });
});

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic-1",
    title: "Logic",
    description: "Logic",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "reportText", label: "Report", type: "string", required: true },
      { id: "priority", label: "Priority", type: "number", required: true },
      { id: "incident", label: "Incident", type: "object", required: false },
      { id: "relatedObjects", label: "Related", type: "object_set", required: false }
    ],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
    blocks: [{ id: "semantic-search", kind: "execute_function", label: "Search", toolName: "search.evidence" }],
    toolBindings: [{ toolName: "search.evidence", toolboxId: "search", permission: "read", reason: "Evidence" }],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: ["suite-1"],
    tags: ["source-neutral"],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

function evalSuite(metrics: string[]): LogicEvalSuiteDefinition {
  return {
    id: "suite-1",
    functionId: "logic-1",
    title: "Suite",
    status: "active",
    cases: 1,
    metrics
  };
}

function logicRun(overrides: Partial<LogicFunctionRunRecord> = {}): LogicFunctionRunRecord {
  return {
    runId: "run-1",
    functionId: "logic-1",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-05-24T00:00:00.000Z",
    completedAt: "2026-05-24T00:01:00.000Z",
    input: {},
    outputs: { answer: "ok" },
    blocks: [{ blockId: "semantic-search", kind: "execute_function", status: "completed", summary: "ok" }],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 1, actionProposals: 0, llmBlocks: 1 },
    ...overrides
  };
}

function evalCaseRun(
  caseId: string,
  status: LogicEvalCaseRunRecord["status"],
  metrics: Record<string, boolean>
): LogicEvalCaseRunRecord {
  return {
    caseId,
    title: caseId,
    status,
    functionRunId: `run-${caseId}`,
    metrics,
    durationMs: 10,
    problems: []
  };
}

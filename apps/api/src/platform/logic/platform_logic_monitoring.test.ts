import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionRunRecord, LogicRunProblem } from "#shared/logic";
import { summarizeLogicFunctionRuns } from "./platform_logic_monitoring.js";

test("summarizes official Function monitoring metrics without fabricating missing data", () => {
  const summary = summarizeLogicFunctionRuns(
    "logic.search",
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    [
      run("one", "completed", "1.0.0", 100),
      run("two", "failed", "1.0.0", 200, problem("INPUT_INVALID", "user")),
      run("three", "failed", "1.1.0", 300, problem("MODEL_UNAVAILABLE", "operator")),
      run("outside", "failed", "1.1.0", 400, problem("OUTSIDE", "operator"), "2026-07-20T00:00:00.000Z")
    ]
  );

  assert.equal(summary.runs, 3);
  assert.equal(summary.completed, 1);
  assert.equal(summary.failures, 2);
  assert.equal(summary.userFacingFailures, 1);
  assert.equal(summary.nonUserFacingFailures, 1);
  assert.equal(summary.durationP95Ms, 290);
  assert.deepEqual(summary.versions.map((version) => version.version), ["1.1.0", "1.0.0"]);
  assert.deepEqual(summary.daily, [{
    date: "2026-07-25",
    runs: 3,
    completed: 1,
    failures: 2,
    durationP95Ms: 290
  }]);
  assert.deepEqual(summary.versions.find((version) => version.version === "1.0.0")?.daily, [{
    date: "2026-07-25",
    runs: 2,
    completed: 1,
    failures: 1,
    durationP95Ms: 195
  }]);
});

test("returns no p95 when no persisted runs exist", () => {
  const summary = summarizeLogicFunctionRuns(
    "logic.search",
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    []
  );
  assert.equal(summary.runs, 0);
  assert.equal(summary.durationP95Ms, undefined);
  assert.deepEqual(summary.versions, []);
  assert.deepEqual(summary.daily, []);
});

test("classifies every official Function failure category", () => {
  const failures: Array<[string, string, NonNullable<LogicRunProblem["audience"]>]> = [
    ["user", "ANY_ERROR", "user"],
    ["snapshot", "CONSISTENT_SNAPSHOT_ERROR", "operator"],
    ["deployment", "DEPLOYMENT_ERROR", "operator"],
    ["structured", "STRUCTURED_ERROR", "operator"],
    ["undeclared", "UNDECLARED_OBJECT_TYPE", "operator"],
    ["loading", "DATA_LOADING_NOT_ALLOWED", "operator"],
    ["output", "INVALID_OUTPUT", "operator"],
    ["input", "INVALID_INPUT", "operator"],
    ["limit", "RESOURCE_LIMIT_EXCEEDED", "operator"],
    ["runtime", "RUNTIME_FAILURE", "operator"]
  ];
  const summary = summarizeLogicFunctionRuns(
    "logic.search",
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    failures.map(([id, code, audience], index) =>
      run(id, "failed", "1.0.0", 100 + index, problem(code, audience))
    )
  );

  assert.deepEqual(summary.failureCategories, {
    runtime_failure: 1,
    resource_limit_exceeded: 1,
    user_facing_error: 1,
    invalid_inputs_error: 1,
    invalid_output_error: 1,
    data_loading_not_allowed_error: 1,
    undeclared_object_types_edited_error: 1,
    structured_error: 1,
    deployment_error: 1,
    consistent_snapshot_error: 1
  });
  assert.deepEqual(summary.versions[0]?.failureCategories, summary.failureCategories);
});

function run(
  runId: string,
  status: LogicFunctionRunRecord["status"],
  functionVersion: string,
  durationMs: number,
  issue?: LogicRunProblem,
  startedAt = "2026-07-25T00:00:00.000Z"
): LogicFunctionRunRecord {
  return {
    runId,
    functionId: "logic.search",
    functionVersion,
    status,
    mode: "read_only",
    startedAt,
    completedAt: new Date(Date.parse(startedAt) + durationMs).toISOString(),
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: issue ? [issue] : [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function problem(code: string, audience: NonNullable<LogicRunProblem["audience"]>): LogicRunProblem {
  return {
    id: code,
    severity: "error",
    code,
    message: code,
    audience
  };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicEvalCaseRunRecord, LogicEvalRunRecord, LogicRunProblem } from "#shared/logic";
import { buildLogicEvalRunComparison, logicEvalComparisonId } from "./platform_logic_eval_comparison_model.js";

describe("platform logic eval comparison model", () => {
  it("compares eval run cases, metrics, and problem codes", () => {
    const comparison = buildLogicEvalRunComparison(
      logicEvalComparisonId("eval-baseline", "eval-candidate"),
      evalRun("eval-baseline", [
        evalCase("case-recovered", "failed", { exact: false }, [problem("format")]),
        evalCase("case-regressed", "passed", { exact: true }),
        evalCase("case-removed", "blocked", { exact: false }, [problem("timeout")])
      ]),
      evalRun("eval-candidate", [
        evalCase("case-recovered", "passed", { exact: true }),
        evalCase("case-regressed", "failed", { exact: false }, [problem("format"), problem("safety")]),
        evalCase("case-new", "failed", { exact: false }, [problem("safety")])
      ]),
      "2026-05-24T00:00:00.000Z"
    );

    assert.equal(comparison.comparisonId, "eval-baseline..eval-candidate");
    assert.equal(comparison.generatedAt, "2026-05-24T00:00:00.000Z");
    assert.deepEqual(comparison.cases.map((item) => [item.caseId, item.status]), [
      ["case-new", "new_failed"],
      ["case-recovered", "recovered"],
      ["case-regressed", "regressed"],
      ["case-removed", "removed"]
    ]);
    assert.equal(comparison.summary.recoveredCases, 1);
    assert.equal(comparison.summary.regressedCases, 1);
    assert.equal(comparison.summary.newFailedCases, 1);
    assert.equal(comparison.summary.removedCases, 1);
    assert.deepEqual(comparison.summary.metricDeltas, [{
      metric: "exact",
      baselinePassed: 1,
      baselineTotal: 3,
      candidatePassed: 1,
      candidateTotal: 3,
      passedDelta: 0,
      totalDelta: 0,
      passRateDelta: 0
    }]);
    assert.deepEqual(comparison.summary.problemCodeDeltas, [
      { code: "format", baselineCount: 1, candidateCount: 1, delta: 0 },
      { code: "safety", baselineCount: 0, candidateCount: 2, delta: 2 },
      { code: "timeout", baselineCount: 1, candidateCount: 0, delta: -1 }
    ]);
  });

  it("preserves every iteration when comparing repeated test cases", () => {
    const baselineCases = [1, 2, 3].map((iteration) => ({
      ...evalCase("case-repeat", "passed", { exact: true }),
      caseRunId: `case-repeat:iteration-${iteration}`,
      iteration,
      functionRunId: `baseline-${iteration}`
    }));
    const candidateCases = [1, 2, 3].map((iteration) => ({
      ...evalCase("case-repeat", iteration === 2 ? "failed" : "passed", { exact: iteration !== 2 }),
      caseRunId: `case-repeat:iteration-${iteration}`,
      iteration,
      functionRunId: `candidate-${iteration}`
    }));

    const comparison = buildLogicEvalRunComparison(
      "comparison-iterations",
      evalRun("baseline", baselineCases),
      evalRun("candidate", candidateCases)
    );

    assert.equal(comparison.cases.length, 3);
    assert.deepEqual(comparison.cases.map((item) => [item.iteration, item.status]), [
      [1, "unchanged_passed"],
      [2, "regressed"],
      [3, "unchanged_passed"]
    ]);
  });
});

function evalRun(evalRunId: string, cases: LogicEvalCaseRunRecord[]): LogicEvalRunRecord {
  return {
    evalRunId,
    suiteId: "suite-1",
    functionId: "function-1",
    status: "failing",
    startedAt: "2026-05-24T00:00:00.000Z",
    completedAt: "2026-05-24T00:01:00.000Z",
    mode: "read_only",
    dryRun: false,
    cases,
    summary: {
      total: cases.length,
      passed: cases.filter((item) => item.status === "passed").length,
      failed: cases.filter((item) => item.status === "failed").length,
      blocked: cases.filter((item) => item.status === "blocked").length,
      metrics: {
        exact: {
          passed: cases.filter((item) => item.metrics.exact).length,
          total: cases.length
        }
      }
    },
    problems: cases.flatMap((item) => item.problems)
  };
}

function evalCase(
  caseId: string,
  status: LogicEvalCaseRunRecord["status"],
  metrics: Record<string, boolean>,
  problems: LogicRunProblem[] = []
): LogicEvalCaseRunRecord {
  return {
    caseId,
    title: caseId,
    status,
    functionRunId: `run-${caseId}`,
    metrics,
    durationMs: 10,
    problems
  };
}

function problem(code: string): LogicRunProblem {
  return {
    id: `problem-${code}`,
    severity: "error",
    code,
    message: code
  };
}

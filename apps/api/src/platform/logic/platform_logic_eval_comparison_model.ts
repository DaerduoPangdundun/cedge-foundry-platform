import type {
  LogicEvalCaseRunRecord,
  LogicEvalMetricComparison,
  LogicEvalProblemCodeComparison,
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicRunProblem
} from "#shared/logic";

export function logicEvalComparisonId(baselineEvalRunId: string, candidateEvalRunId: string): string {
  return `${baselineEvalRunId}..${candidateEvalRunId}`;
}

export function buildLogicEvalRunComparison(
  comparisonId: string,
  baseline: LogicEvalRunRecord,
  candidate: LogicEvalRunRecord,
  generatedAt = new Date().toISOString()
): LogicEvalRunComparisonRecord {
  const baselineCases = new Map(baseline.cases.map((item) => [evalCaseRunKey(item), item]));
  const candidateCases = new Map(candidate.cases.map((item) => [evalCaseRunKey(item), item]));
  const caseRunIds = Array.from(new Set([...baselineCases.keys(), ...candidateCases.keys()])).sort();
  const cases = caseRunIds.map((caseRunId) => compareEvalCase(
    caseRunId,
    baselineCases.get(caseRunId),
    candidateCases.get(caseRunId)
  ));
  const metricDeltas = compareEvalMetrics(baseline.summary.metrics, candidate.summary.metrics);
  const problemCodeDeltas = compareProblemCodes(baseline.problems, candidate.problems);
  const unchangedCases = cases.filter((item) => item.status.startsWith("unchanged_")).length;
  return {
    comparisonId,
    baselineEvalRunId: baseline.evalRunId,
    candidateEvalRunId: candidate.evalRunId,
    suiteId: candidate.suiteId,
    functionId: candidate.functionId,
    generatedAt,
    summary: {
      baselinePassed: baseline.summary.passed,
      baselineTotal: baseline.summary.total,
      candidatePassed: candidate.summary.passed,
      candidateTotal: candidate.summary.total,
      passedDelta: candidate.summary.passed - baseline.summary.passed,
      failedDelta: candidate.summary.failed - baseline.summary.failed,
      blockedDelta: candidate.summary.blocked - baseline.summary.blocked,
      passRateDelta: passRate(candidate.summary) - passRate(baseline.summary),
      recoveredCases: cases.filter((item) => item.status === "recovered").length,
      regressedCases: cases.filter((item) => item.status === "regressed").length,
      newFailedCases: cases.filter((item) => item.status === "new_failed").length,
      removedCases: cases.filter((item) => item.status === "removed").length,
      unchangedCases,
      metricDeltas,
      problemCodeDeltas
    },
    cases
  };
}

function compareEvalCase(
  caseRunId: string,
  baseline: LogicEvalCaseRunRecord | undefined,
  candidate: LogicEvalCaseRunRecord | undefined
): LogicEvalRunComparisonRecord["cases"][number] {
  const baselineCodes = uniqueProblemCodes(baseline?.problems ?? []);
  const candidateCodes = uniqueProblemCodes(candidate?.problems ?? []);
  return {
    caseId: candidate?.caseId ?? baseline?.caseId ?? caseRunId,
    iteration: candidate?.iteration ?? baseline?.iteration,
    title: candidate?.title ?? baseline?.title ?? caseRunId,
    status: evalCaseComparisonStatus(baseline?.status, candidate?.status),
    baselineStatus: baseline?.status,
    candidateStatus: candidate?.status,
    baselineFunctionRunId: baseline?.functionRunId,
    candidateFunctionRunId: candidate?.functionRunId,
    metricDeltas: compareCaseMetrics(baseline?.metrics ?? {}, candidate?.metrics ?? {}),
    problemCodes: {
      baseline: baselineCodes,
      candidate: candidateCodes,
      added: candidateCodes.filter((code) => !baselineCodes.includes(code)),
      removed: baselineCodes.filter((code) => !candidateCodes.includes(code))
    }
  };
}

function evalCaseRunKey(item: LogicEvalCaseRunRecord): string {
  return item.caseRunId ?? `${item.caseId}\0${item.iteration ?? 1}`;
}

function evalCaseComparisonStatus(
  baseline: LogicEvalCaseRunRecord["status"] | undefined,
  candidate: LogicEvalCaseRunRecord["status"] | undefined
): LogicEvalRunComparisonRecord["cases"][number]["status"] {
  if (!baseline && candidate) return candidate === "passed" ? "new_passed" : candidate === "blocked" ? "new_blocked" : "new_failed";
  if (baseline && !candidate) return "removed";
  if (!baseline || !candidate) return "changed";
  if (baseline === candidate) {
    if (candidate === "passed") return "unchanged_passed";
    if (candidate === "blocked") return "unchanged_blocked";
    return "unchanged_failed";
  }
  if (baseline !== "passed" && candidate === "passed") return "recovered";
  if (baseline === "passed" && candidate !== "passed") return "regressed";
  return "changed";
}

function compareCaseMetrics(
  baselineMetrics: Record<string, boolean>,
  candidateMetrics: Record<string, boolean>
): LogicEvalMetricComparison[] {
  const metricIds = Array.from(new Set([...Object.keys(baselineMetrics), ...Object.keys(candidateMetrics)])).sort();
  return metricIds.map((metric) => {
    const baselinePassed = baselineMetrics[metric] ? 1 : 0;
    const candidatePassed = candidateMetrics[metric] ? 1 : 0;
    return {
      metric,
      baselinePassed,
      baselineTotal: metric in baselineMetrics ? 1 : 0,
      candidatePassed,
      candidateTotal: metric in candidateMetrics ? 1 : 0,
      passedDelta: candidatePassed - baselinePassed,
      totalDelta: Number(metric in candidateMetrics) - Number(metric in baselineMetrics),
      passRateDelta: candidatePassed - baselinePassed
    };
  });
}

function compareEvalMetrics(
  baselineMetrics: LogicEvalRunRecord["summary"]["metrics"],
  candidateMetrics: LogicEvalRunRecord["summary"]["metrics"]
): LogicEvalMetricComparison[] {
  const metricIds = Array.from(new Set([...Object.keys(baselineMetrics), ...Object.keys(candidateMetrics)])).sort();
  return metricIds.map((metric) => {
    const baselineMetric = baselineMetrics[metric] ?? { passed: 0, total: 0 };
    const candidateMetric = candidateMetrics[metric] ?? { passed: 0, total: 0 };
    return {
      metric,
      baselinePassed: baselineMetric.passed,
      baselineTotal: baselineMetric.total,
      candidatePassed: candidateMetric.passed,
      candidateTotal: candidateMetric.total,
      passedDelta: candidateMetric.passed - baselineMetric.passed,
      totalDelta: candidateMetric.total - baselineMetric.total,
      passRateDelta: metricPassRate(candidateMetric) - metricPassRate(baselineMetric)
    };
  });
}

function compareProblemCodes(
  baselineProblems: LogicRunProblem[],
  candidateProblems: LogicRunProblem[]
): LogicEvalProblemCodeComparison[] {
  const baselineCounts = countProblemCodes(baselineProblems);
  const candidateCounts = countProblemCodes(candidateProblems);
  const codes = Array.from(new Set([...baselineCounts.keys(), ...candidateCounts.keys()])).sort();
  return codes.map((code) => {
    const baselineCount = baselineCounts.get(code) ?? 0;
    const candidateCount = candidateCounts.get(code) ?? 0;
    return {
      code,
      baselineCount,
      candidateCount,
      delta: candidateCount - baselineCount
    };
  });
}

function countProblemCodes(problems: LogicRunProblem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const problem of problems) {
    counts.set(problem.code, (counts.get(problem.code) ?? 0) + 1);
  }
  return counts;
}

function uniqueProblemCodes(problems: LogicRunProblem[]): string[] {
  return Array.from(new Set(problems.map((problem) => problem.code))).sort();
}

function passRate(summary: LogicEvalRunRecord["summary"]): number {
  return summary.total ? summary.passed / summary.total : 0;
}

function metricPassRate(metric: { passed: number; total: number }): number {
  return metric.total ? metric.passed / metric.total : 0;
}

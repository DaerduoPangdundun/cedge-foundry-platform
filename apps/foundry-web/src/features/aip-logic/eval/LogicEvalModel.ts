import type { I18nApi } from "../../../i18n";
import type {
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicRunProblem
} from "../../../shared/types";
import { logicDisplayText, logicMetricLabel } from "../shared/logic-format";

export type LogicEvalCaseFilter = "all" | "passed" | "failed" | "blocked";

export const logicEvalCaseFilters: LogicEvalCaseFilter[] = ["all", "failed", "blocked", "passed"];

export interface LogicEvalProblemGroup {
  id: string;
  severity: LogicRunProblem["severity"];
  code: string;
  message: string;
  count: number;
  caseTitles: string[];
}

export function groupEvalRunsBySuiteId(evalRuns: LogicEvalRunRecord[]): Map<string, LogicEvalRunRecord[]> {
  const grouped = new Map<string, LogicEvalRunRecord[]>();
  for (const run of evalRuns) {
    const suiteRuns = grouped.get(run.suiteId) ?? [];
    suiteRuns.push(run);
    grouped.set(run.suiteId, suiteRuns);
  }
  for (const suiteRuns of grouped.values()) {
    suiteRuns.sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt));
  }
  return grouped;
}

export function selectedEvalRunForSuite(
  suiteEvalRuns: LogicEvalRunRecord[],
  selectedEvalRunId?: string
): LogicEvalRunRecord | null {
  return suiteEvalRuns.find((run) => run.evalRunId === selectedEvalRunId) ?? suiteEvalRuns[0] ?? null;
}

export function comparisonBaselineForSelection(
  suiteEvalRuns: LogicEvalRunRecord[],
  selectedEvalRun: LogicEvalRunRecord | null
): LogicEvalRunRecord | null {
  const latest = suiteEvalRuns[0] ?? null;
  if (!latest || !selectedEvalRun) return null;
  return selectedEvalRun.evalRunId === latest.evalRunId ? suiteEvalRuns[1] ?? null : selectedEvalRun;
}

export function evalMetricSummaryText(
  suite: LogicEvalSuiteDefinition,
  selectedEvalRun: LogicEvalRunRecord | null,
  i18n: I18nApi
): string {
  if (selectedEvalRun) {
    return Object.entries(selectedEvalRun.summary.metrics)
      .slice(0, 2)
      .map(([metric, value]) => `${logicMetricLabel(metric, i18n)} ${value.passed}/${value.total}`)
      .join(" | ");
  }
  return suite.metrics.slice(0, 2).map((metric) => logicMetricLabel(metric, i18n)).join(" | ");
}

export function countEvalCases(cases: LogicEvalRunRecord["cases"]): Record<LogicEvalCaseFilter, number> {
  const counts: Record<LogicEvalCaseFilter, number> = { all: cases.length, passed: 0, failed: 0, blocked: 0 };
  for (const item of cases) counts[item.status] += 1;
  return counts;
}

export function filterEvalCases(
  cases: LogicEvalRunRecord["cases"],
  filter: LogicEvalCaseFilter
): LogicEvalRunRecord["cases"] {
  return filter === "all" ? cases : cases.filter((item) => item.status === filter);
}

export function initialExpandedEvalCaseId(cases: LogicEvalRunRecord["cases"]): string | null {
  return cases.find((item) => item.status !== "passed")?.caseId ?? cases[0]?.caseId ?? null;
}

export function aggregateEvalCaseProblems(
  cases: LogicEvalRunRecord["cases"],
  caseDefinitionsById: Map<string, NonNullable<LogicEvalSuiteDefinition["caseDefinitions"]>[number]>,
  i18n: I18nApi
): LogicEvalProblemGroup[] {
  const groups = new Map<string, LogicEvalProblemGroup>();
  for (const item of cases) {
    const caseTitle = logicDisplayText(caseDefinitionsById.get(item.caseId)?.title, i18n, item.title);
    for (const problem of item.problems) {
      const key = `${problem.severity}:${problem.code}:${problem.message}`;
      const existing = groups.get(key);
      if (existing) {
        existing.count += 1;
        existing.caseTitles.push(caseTitle);
      } else {
        groups.set(key, {
          id: key,
          severity: problem.severity,
          code: problem.code,
          message: problem.message,
          count: 1,
          caseTitles: [caseTitle]
        });
      }
    }
  }
  return [...groups.values()].sort((left, right) => {
    const severityRank = { error: 0, warning: 1, info: 2 };
    return severityRank[left.severity] - severityRank[right.severity] || right.count - left.count || left.code.localeCompare(right.code);
  });
}

export function changedComparisonCases(comparison: LogicEvalRunComparisonRecord | null): LogicEvalRunComparisonRecord["cases"] {
  return comparison ? comparison.cases.filter((item) => !item.status.startsWith("unchanged_")).slice(0, 4) : [];
}

export function signedNumber(value: number): string {
  if (value > 0) return `+${value}`;
  return String(value);
}

export function signedPercent(value: number): string {
  const percent = Math.round(value * 1000) / 10;
  return `${percent > 0 ? "+" : ""}${percent}%`;
}

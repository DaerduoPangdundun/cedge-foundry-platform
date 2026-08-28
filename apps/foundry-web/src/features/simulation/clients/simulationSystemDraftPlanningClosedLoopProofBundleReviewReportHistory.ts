import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";
import {
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel,
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelReader";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction,
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry {
  generatedAt: string;
  viewModel: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory {
  allowMerge: boolean;
  entryCount: number;
  failCount: number;
  latest?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry;
  messages: string[];
  passCount: number;
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction;
  rejectedCount: number;
  warnCount: number;
  worstSeverity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult {
  history?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
}

export function summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory(
  reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult {
  return summarizeEntries(reports.map((report) => ({
    generatedAt: report.generatedAt,
    read: readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel(report)
  })));
}

export function summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson(
  reportJsons: string[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult {
  return summarizeEntries(reportJsons.map((reportJson, index) => ({
    generatedAt: `report[${index}]`,
    read: readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson(reportJson)
  })));
}

function summarizeEntries(
  entries: Array<{
    generatedAt: string;
    read: ReturnType<typeof readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel>;
  }>
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult {
  const issues = entries.flatMap((entry, index) => entry.read.issues.map((issue) => `reports[${index}]: ${issue}`));
  if (issues.length > 0) return { issueCount: issues.length, issues, status: "rejected" };
  const historyEntries = entries.flatMap((entry) => entry.read.report && entry.read.viewModel
    ? [{ generatedAt: entry.read.report.generatedAt, viewModel: entry.read.viewModel }]
    : []);
  return {
    history: historyFromEntries(historyEntries),
    issueCount: 0,
    issues: [],
    status: "accepted"
  };
}

function historyFromEntries(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory {
  return {
    allowMerge: entries.every((entry) => entry.viewModel.allowMerge),
    entryCount: entries.length,
    failCount: entries.filter((entry) => entry.viewModel.policyStatus === "fail").length,
    latest: entries.at(-1),
    messages: historyMessages(entries),
    passCount: entries.filter((entry) => entry.viewModel.policyStatus === "pass").length,
    primaryAction: primaryActionForHistory(entries),
    rejectedCount: entries.filter((entry) => entry.viewModel.reviewStatus === "rejected").length,
    warnCount: entries.filter((entry) => entry.viewModel.policyStatus === "warn").length,
    worstSeverity: worstSeverity(entries)
  };
}

function primaryActionForHistory(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction {
  if (entries.some((entry) => entry.viewModel.primaryAction === "inspect_issues")) return "inspect_issues";
  if (entries.some((entry) => entry.viewModel.primaryAction === "review_bundle_changes")) {
    return "review_bundle_changes";
  }
  return "accept_review";
}

function historyMessages(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry[]
): string[] {
  const messages = entries.flatMap((entry) => entry.viewModel.messages);
  return messages.length > 0
    ? [...new Set(messages)]
    : ["simulation closed-loop proof bundle review history is empty"];
}

function worstSeverity(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity {
  return entries.reduce(
    (worst, entry) => severityRank(entry.viewModel.severity) > severityRank(worst) ? entry.viewModel.severity : worst,
    "none" as SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
  );
}

function severityRank(severity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity): number {
  if (severity === "critical") return 3;
  if (severity === "warning") return 2;
  if (severity === "info") return 1;
  return 0;
}

import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeReader";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction,
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry {
  generatedAt: string;
  viewModel: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory {
  allowMerge: boolean;
  entryCount: number;
  failCount: number;
  latest?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry;
  messages: string[];
  passCount: number;
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction;
  rejectedCount: number;
  warnCount: number;
  worstSeverity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryResult {
  history?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
}

export function summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory(
  envelopes: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryResult {
  return summarizeEntries(envelopes.map((envelope) => ({
    generatedAt: envelope.generatedAt,
    read: readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(envelope)
  })));
}

export function summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryJson(
  envelopeJsons: string[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryResult {
  return summarizeEntries(envelopeJsons.map((envelopeJson, index) => ({
    generatedAt: `envelope[${index}]`,
    read: readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson(envelopeJson)
  })));
}

function summarizeEntries(
  entries: Array<{
    generatedAt: string;
    read: ReturnType<typeof readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope>;
  }>
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryResult {
  const issues = entries.flatMap((entry, index) => entry.read.issues.map((issue) => `envelopes[${index}]: ${issue}`));
  if (issues.length > 0) return { issueCount: issues.length, issues, status: "rejected" };
  const historyEntries = entries.flatMap((entry) => entry.read.auditEnvelope
    ? [{ generatedAt: entry.read.auditEnvelope.generatedAt, viewModel: entry.read.auditEnvelope.viewModel }]
    : []);
  return {
    history: historyFromEntries(historyEntries),
    issueCount: 0,
    issues: [],
    status: "accepted"
  };
}

function historyFromEntries(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory {
  return {
    allowMerge: entries.every((entry) => entry.viewModel.allowMerge),
    entryCount: entries.length,
    failCount: entries.filter((entry) => entry.viewModel.policyStatus === "fail").length,
    latest: entries.at(-1),
    messages: historyMessages(entries),
    passCount: entries.filter((entry) => entry.viewModel.policyStatus === "pass").length,
    primaryAction: primaryActionForHistory(entries),
    rejectedCount: entries.filter((entry) => entry.viewModel.historyStatus === "rejected").length,
    warnCount: entries.filter((entry) => entry.viewModel.policyStatus === "warn").length,
    worstSeverity: worstSeverity(entries)
  };
}

function primaryActionForHistory(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction {
  if (entries.some((entry) => entry.viewModel.primaryAction === "inspect_history_issues")) return "inspect_history_issues";
  if (entries.some((entry) => entry.viewModel.primaryAction === "review_history_warnings")) {
    return "review_history_warnings";
  }
  return "accept_history_policy";
}

function historyMessages(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry[]
): string[] {
  const messages = entries.flatMap((entry) => entry.viewModel.messages);
  return messages.length > 0
    ? [...new Set(messages)]
    : ["simulation closed-loop proof bundle review history policy audit envelope history is empty"];
}

function worstSeverity(
  entries: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryEntry[]
): SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity {
  return entries.reduce(
    (worst, entry) => severityRank(entry.viewModel.worstSeverity) > severityRank(worst)
      ? entry.viewModel.worstSeverity
      : worst,
    "none" as SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
  );
}

function severityRank(severity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity): number {
  if (severity === "critical") return 3;
  if (severity === "warning") return 2;
  if (severity === "info") return 1;
  return 0;
}

import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction =
  | "accept_history_policy"
  | "inspect_history_issues"
  | "review_history_warnings";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel {
  allowMerge: boolean;
  entryCount: number;
  failCount: number;
  historyStatus: "accepted" | "rejected";
  issueCount: number;
  messages: string[];
  passCount: number;
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction;
  rejectedCount: number;
  warnCount: number;
  worstSeverity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export function viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel {
  return {
    allowMerge: report.allowMerge,
    entryCount: report.entryCount,
    failCount: report.failCount,
    historyStatus: report.historyStatus,
    issueCount: report.issueCount,
    messages: reportMessages(report),
    passCount: report.passCount,
    policyStatus: report.policyStatus,
    primaryAction: primaryActionForReport(report),
    rejectedCount: report.rejectedCount,
    warnCount: report.warnCount,
    worstSeverity: report.worstSeverity ?? "critical"
  };
}

function primaryActionForReport(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportPrimaryAction {
  if (report.historyStatus === "rejected" || report.policyStatus === "fail") return "inspect_history_issues";
  if (report.policyStatus === "warn" || report.warnCount > 0 || report.rejectedCount > 0) {
    return "review_history_warnings";
  }
  return "accept_history_policy";
}

function reportMessages(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
): string[] {
  const messages = [...report.issues, ...report.reasons];
  if (messages.length > 0) return [...new Set(messages)];
  return [`simulation closed-loop proof bundle review history policy is ${report.historyStatus}`];
}

import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportPrimaryAction =
  | "accept_audit_envelope_history"
  | "inspect_audit_envelope_history_issues"
  | "review_audit_envelope_history_warnings";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel {
  allowMerge: boolean;
  entryCount: number;
  failCount: number;
  historyStatus: "accepted" | "rejected";
  issueCount: number;
  messages: string[];
  passCount: number;
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportPrimaryAction;
  rejectedCount: number;
  warnCount: number;
  worstSeverity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export function viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel {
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
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportPrimaryAction {
  if (report.historyStatus === "rejected" || report.policyStatus === "fail") return "inspect_audit_envelope_history_issues";
  if (report.policyStatus === "warn" || report.warnCount > 0 || report.rejectedCount > 0) {
    return "review_audit_envelope_history_warnings";
  }
  return "accept_audit_envelope_history";
}

function reportMessages(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
): string[] {
  const messages = [...report.issues, ...report.reasons];
  if (messages.length > 0) return [...new Set(messages)];
  return [`simulation closed-loop proof bundle review history policy audit envelope history policy is ${report.historyStatus}`];
}

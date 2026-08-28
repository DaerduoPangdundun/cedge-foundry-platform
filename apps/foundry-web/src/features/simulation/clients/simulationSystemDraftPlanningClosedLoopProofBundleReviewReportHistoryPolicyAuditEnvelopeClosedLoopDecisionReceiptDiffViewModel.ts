import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffPrimaryAction =
  | "accept_receipt_replay"
  | "inspect_receipt_replay_issues"
  | "review_receipt_replay_changes";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffViewModel {
  counterChangeCount: number;
  hasChanges: boolean;
  messageChangeCount: number;
  messages: string[];
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffPrimaryAction;
  severity: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff["severity"];
  stateChangeCount: number;
  totalChangeCount: number;
}

export function viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
  diff: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffViewModel {
  return {
    counterChangeCount: diff.counterChanges.length,
    hasChanges: diff.hasChanges,
    messageChangeCount: diff.messageChanges.length,
    messages: diff.summaries,
    primaryAction: primaryActionForDiff(diff),
    severity: diff.severity,
    stateChangeCount: diff.stateChanges.length,
    totalChangeCount: diff.totalChangeCount
  };
}

function primaryActionForDiff(
  diff: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffPrimaryAction {
  if (diff.severity === "critical") return "inspect_receipt_replay_issues";
  if (diff.hasChanges) return "review_receipt_replay_changes";
  return "accept_receipt_replay";
}

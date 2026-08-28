import {
  diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRun {
  afterReceipt?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt;
  beforeReceipt?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt;
  diff?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff;
  issueCount: number;
  issues: string[];
  status: "accepted" | "rejected";
}

export function runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
  before: unknown,
  after: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRun {
  return diffRunFromReceipts(
    validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(before),
    validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(after)
  );
}

export function runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffJson(
  beforeJson: string,
  afterJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRun {
  return diffRunFromReceipts(
    parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(beforeJson),
    parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(afterJson)
  );
}

function diffRunFromReceipts(
  beforeResult: ReturnType<typeof validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt>,
  afterResult: ReturnType<typeof validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt>
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRun {
  const issues = [
    ...beforeResult.issues.map((issue) => `before: ${issue}`),
    ...afterResult.issues.map((issue) => `after: ${issue}`)
  ];
  if (issues.length > 0 || !beforeResult.receipt || !afterResult.receipt) {
    return {
      issueCount: issues.length,
      issues,
      status: "rejected"
    };
  }
  return {
    afterReceipt: afterResult.receipt,
    beforeReceipt: beforeResult.receipt,
    diff: diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts(
      beforeResult.receipt,
      afterResult.receipt
    ),
    issueCount: 0,
    issues,
    status: "accepted"
  };
}

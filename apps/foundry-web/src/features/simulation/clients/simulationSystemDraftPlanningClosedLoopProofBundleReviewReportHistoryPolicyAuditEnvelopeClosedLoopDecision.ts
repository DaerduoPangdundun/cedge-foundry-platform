import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRun
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRunner";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionAction =
  | "accept_audit_closed_loop"
  | "fix_audit_closed_loop_source"
  | "inspect_audit_closed_loop_issues"
  | "review_audit_closed_loop_warnings";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision {
  action: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionAction;
  allowMerge: boolean;
  blockers: string[];
  canProceed: boolean;
  messages: string[];
  warnings: string[];
}

export function decideSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopNextAction(
  run: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRun
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision {
  const viewModel = run.auditHistoryRun.viewModel;
  if (run.auditEnvelopeRun.auditEnvelope.status === "rejected") {
    return decision(
      "fix_audit_closed_loop_source",
      false,
      viewModel.allowMerge,
      viewModel.messages,
      [],
      viewModel.messages
    );
  }
  if (
    viewModel.historyStatus === "rejected"
    || viewModel.issueCount > 0
    || viewModel.policyStatus === "fail"
    || !viewModel.allowMerge
  ) {
    return decision(
      "inspect_audit_closed_loop_issues",
      false,
      viewModel.allowMerge,
      viewModel.messages,
      [],
      viewModel.messages
    );
  }
  if (viewModel.policyStatus === "warn" || viewModel.warnCount > 0 || viewModel.rejectedCount > 0) {
    return decision(
      "review_audit_closed_loop_warnings",
      true,
      viewModel.allowMerge,
      [],
      viewModel.messages,
      viewModel.messages
    );
  }
  return decision("accept_audit_closed_loop", true, viewModel.allowMerge, [], [], viewModel.messages);
}

function decision(
  action: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionAction,
  canProceed: boolean,
  allowMerge: boolean,
  blockers: string[],
  warnings: string[],
  messages: string[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision {
  return {
    action,
    allowMerge,
    blockers,
    canProceed,
    messages,
    warnings
  };
}

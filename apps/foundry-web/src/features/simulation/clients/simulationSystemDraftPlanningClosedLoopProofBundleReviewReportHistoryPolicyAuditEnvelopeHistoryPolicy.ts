import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory";
import type {
  SimulationSystemDraftPlanningRegressionPolicyResult,
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyResult =
  SimulationSystemDraftPlanningRegressionPolicyResult;

export function evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyResult {
  const status = policyStatus(history);
  return {
    allowMerge: status !== "fail",
    reasons: policyReasons(history, status),
    status
  };
}

function policyStatus(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory
): SimulationSystemDraftPlanningRegressionStatus {
  if (!history.allowMerge || history.rejectedCount > 0 || history.failCount > 0 || history.worstSeverity === "critical") {
    return "fail";
  }
  if (history.warnCount > 0 || history.worstSeverity === "warning" || history.worstSeverity === "info") return "warn";
  return "pass";
}

function policyReasons(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory,
  status: SimulationSystemDraftPlanningRegressionStatus
): string[] {
  if (status === "pass") return ["simulation closed-loop proof review history policy audit envelope history clean"];
  const reasons: string[] = [];
  if (!history.allowMerge) reasons.push("simulation proof review history policy audit envelope history blocks merge");
  if (history.rejectedCount > 0) reasons.push(`${history.rejectedCount} rejected simulation proof review history policies`);
  if (history.failCount > 0) reasons.push(`${history.failCount} failed simulation proof review history policies`);
  if (history.warnCount > 0) reasons.push(`${history.warnCount} warning simulation proof review history policies`);
  if (history.worstSeverity !== "none") reasons.push(`worst simulation proof review history severity is ${history.worstSeverity}`);
  return reasons.length > 0 ? reasons : history.messages;
}

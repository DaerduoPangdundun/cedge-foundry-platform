import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory";
import type {
  SimulationSystemDraftPlanningRegressionPolicyResult,
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyResult =
  SimulationSystemDraftPlanningRegressionPolicyResult;

export function evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyResult {
  const status = policyStatus(history);
  return {
    allowMerge: status !== "fail",
    reasons: policyReasons(history, status),
    status
  };
}

function policyStatus(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory
): SimulationSystemDraftPlanningRegressionStatus {
  if (history.rejectedCount > 0 || history.failCount > 0 || history.worstSeverity === "critical") return "fail";
  if (history.warnCount > 0 || history.worstSeverity === "warning" || history.worstSeverity === "info") return "warn";
  return "pass";
}

function policyReasons(
  history: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory,
  status: SimulationSystemDraftPlanningRegressionStatus
): string[] {
  if (status === "pass") return ["simulation closed-loop proof review history clean"];
  const reasons: string[] = [];
  if (history.rejectedCount > 0) reasons.push(`${history.rejectedCount} rejected simulation proof reviews`);
  if (history.failCount > 0) reasons.push(`${history.failCount} failed simulation proof review policies`);
  if (history.warnCount > 0) reasons.push(`${history.warnCount} warning simulation proof review policies`);
  if (history.worstSeverity !== "none") reasons.push(`worst simulation proof review severity is ${history.worstSeverity}`);
  return reasons.length > 0 ? reasons : history.messages;
}

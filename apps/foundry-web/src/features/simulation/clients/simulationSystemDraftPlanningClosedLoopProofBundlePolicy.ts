import type {
  SimulationSystemDraftPlanningRegressionPolicyResult,
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";

export type SimulationSystemDraftPlanningClosedLoopProofBundlePolicyResult =
  SimulationSystemDraftPlanningRegressionPolicyResult;

export function evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy(
  diff: SimulationSystemDraftPlanningClosedLoopProofBundleDiff
): SimulationSystemDraftPlanningClosedLoopProofBundlePolicyResult {
  const status = policyStatus(diff);
  return {
    allowMerge: status !== "fail",
    reasons: policyReasons(diff, status),
    status
  };
}

function policyStatus(
  diff: SimulationSystemDraftPlanningClosedLoopProofBundleDiff
): SimulationSystemDraftPlanningRegressionStatus {
  if (diff.severity === "none") return "pass";
  if (diff.severity === "critical") return "fail";
  return "warn";
}

function policyReasons(
  diff: SimulationSystemDraftPlanningClosedLoopProofBundleDiff,
  status: SimulationSystemDraftPlanningRegressionStatus
): string[] {
  if (status === "pass") return ["simulation closed-loop proof bundle unchanged"];
  const reasons: string[] = [];
  if (diff.summary.statusChanged) reasons.push("simulation closed-loop proof status changed");
  if (diff.summary.gateChanged) reasons.push("simulation closed-loop proof gate changed");
  if (diff.summary.mergeDecisionChanged) {
    reasons.push("simulation closed-loop proof merge decision changed");
  }
  if (diff.summary.totalChangeCount > 0) {
    reasons.push(`${diff.summary.totalChangeCount} simulation closed-loop proof bundle changes`);
  }
  return reasons.length > 0 ? reasons : diff.summaries;
}

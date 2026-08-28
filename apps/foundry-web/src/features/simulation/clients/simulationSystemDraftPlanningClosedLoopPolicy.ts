import type {
  SimulationSystemDraftPlanningClosedLoopReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export interface SimulationSystemDraftPlanningClosedLoopPolicyResult {
  allowMerge: boolean;
  reasons: string[];
  status: SimulationSystemDraftPlanningRegressionStatus;
}

export function evaluateSimulationSystemDraftPlanningClosedLoopPolicy(
  diff: SimulationSystemDraftPlanningClosedLoopReceiptDiff
): SimulationSystemDraftPlanningClosedLoopPolicyResult {
  const status = policyStatus(diff);
  return {
    allowMerge: status !== "fail",
    reasons: policyReasons(diff, status),
    status
  };
}

function policyStatus(
  diff: SimulationSystemDraftPlanningClosedLoopReceiptDiff
): SimulationSystemDraftPlanningRegressionStatus {
  if (diff.severity === "none") return "pass";
  if (diff.severity === "critical") return "fail";
  return "warn";
}

function policyReasons(
  diff: SimulationSystemDraftPlanningClosedLoopReceiptDiff,
  status: SimulationSystemDraftPlanningRegressionStatus
): string[] {
  if (status === "pass") return ["simulation closed-loop receipt unchanged"];
  const reasons: string[] = [];
  if (diff.stopReasonChanged) reasons.push("simulation closed-loop stop reason changed");
  if (diff.statusChanged) reasons.push("simulation closed-loop status changed");
  if (diff.surfaceChanges.length > 0) {
    reasons.push(`${diff.surfaceChanges.length} simulation closed-loop surface changes`);
  }
  if (diff.counterChanges.length > 0) {
    reasons.push(`${diff.counterChanges.length} simulation closed-loop counter changes`);
  }
  if (diff.summaryChanges.length > 0) {
    reasons.push(`${diff.summaryChanges.length} simulation closed-loop summary changes`);
  }
  return reasons.length > 0 ? reasons : diff.summaries;
}

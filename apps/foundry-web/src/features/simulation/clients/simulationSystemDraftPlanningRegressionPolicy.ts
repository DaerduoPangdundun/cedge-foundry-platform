import type {
  SimulationSystemDraftPlanningSnapshotDiffViewModel
} from "./simulationSystemDraftPlanningSnapshotDiffViewModel";

export type SimulationSystemDraftPlanningRegressionStatus =
  | "pass"
  | "warn"
  | "fail";

export interface SimulationSystemDraftPlanningRegressionPolicyResult {
  allowMerge: boolean;
  reasons: string[];
  status: SimulationSystemDraftPlanningRegressionStatus;
}

export function evaluateSimulationSystemDraftPlanningRegressionPolicy(
  viewModel: SimulationSystemDraftPlanningSnapshotDiffViewModel
): SimulationSystemDraftPlanningRegressionPolicyResult {
  const status = policyStatus(viewModel);
  return {
    allowMerge: status !== "fail",
    reasons: policyReasons(viewModel, status),
    status
  };
}

function policyStatus(
  viewModel: SimulationSystemDraftPlanningSnapshotDiffViewModel
): SimulationSystemDraftPlanningRegressionStatus {
  if (viewModel.severity === "none") return "pass";
  if (viewModel.severity === "critical") return "fail";
  return "warn";
}

function policyReasons(
  viewModel: SimulationSystemDraftPlanningSnapshotDiffViewModel,
  status: SimulationSystemDraftPlanningRegressionStatus
): string[] {
  if (status === "pass") return ["simulation planning snapshot unchanged"];
  const reasons: string[] = [];
  if (viewModel.targetChanged) reasons.push("simulation planning target changed");
  if (viewModel.profileChangeCount > 0) {
    reasons.push(`${viewModel.profileChangeCount} simulation profile changes`);
  }
  if (viewModel.kindGroupChangeCount > 0) {
    reasons.push(`${viewModel.kindGroupChangeCount} simulation kind group changes`);
  }
  if (viewModel.actionChangeCount > 0) {
    reasons.push(`${viewModel.actionChangeCount} simulation action changes`);
  }
  return reasons.length > 0 ? reasons : viewModel.summaries;
}

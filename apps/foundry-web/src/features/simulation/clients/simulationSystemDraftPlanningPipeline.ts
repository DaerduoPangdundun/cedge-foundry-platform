import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import {
  diffSimulationSystemDraftPlanningSnapshots,
  type SimulationSystemDraftPlanningSnapshotDiff
} from "./simulationSystemDraftPlanningSnapshotDiff";
import {
  evaluateSimulationSystemDraftPlanningRegressionPolicy,
  type SimulationSystemDraftPlanningRegressionPolicyResult
} from "./simulationSystemDraftPlanningRegressionPolicy";
import {
  planSimulationSystemDraftProfiles,
  type SimulationSystemDraftPlanningOptions,
  type SimulationSystemDraftPlanningResult
} from "./simulationSystemDraftPlanningOrchestrator";
import {
  snapshotSimulationSystemDraftPlanning,
  type SimulationSystemDraftPlanningSnapshot
} from "./simulationSystemDraftPlanningSnapshot";
import {
  viewModelForSimulationSystemDraftPlanningSnapshotDiff,
  type SimulationSystemDraftPlanningSnapshotDiffViewModel
} from "./simulationSystemDraftPlanningSnapshotDiffViewModel";
import {
  evaluateSimulationSystemDraftRuntimeReadiness,
  type SimulationSystemDraftRuntimeReadiness
} from "./simulationSystemDraftRuntimeReadiness";

export interface SimulationSystemDraftPlanningPipelineOptions extends SimulationSystemDraftPlanningOptions {
  previousSnapshot?: SimulationSystemDraftPlanningSnapshot;
}

export interface SimulationSystemDraftPlanningPipelineResult {
  diff?: SimulationSystemDraftPlanningSnapshotDiff;
  diffViewModel?: SimulationSystemDraftPlanningSnapshotDiffViewModel;
  planning: SimulationSystemDraftPlanningResult;
  policy?: SimulationSystemDraftPlanningRegressionPolicyResult;
  readiness: SimulationSystemDraftRuntimeReadiness;
  snapshot: SimulationSystemDraftPlanningSnapshot;
  status: SimulationSystemDraftPlanningPipelineStatus;
}

export type SimulationSystemDraftPlanningPipelineStatus =
  | "blocked"
  | "changed"
  | "degraded"
  | "ready";

export function runSimulationSystemDraftPlanningPipeline(
  capabilities: SimulationCapabilitiesResponse,
  options: SimulationSystemDraftPlanningPipelineOptions = {}
): SimulationSystemDraftPlanningPipelineResult {
  const planning = planSimulationSystemDraftProfiles(options);
  const snapshot = snapshotSimulationSystemDraftPlanning(planning);
  const readiness = evaluateSimulationSystemDraftRuntimeReadiness(capabilities, planning);
  const regression = options.previousSnapshot
    ? planningRegressionArtifacts(options.previousSnapshot, snapshot)
    : {};

  return {
    ...regression,
    planning,
    readiness,
    snapshot,
    status: pipelineStatus(readiness, regression.policy)
  };
}

function planningRegressionArtifacts(
  previousSnapshot: SimulationSystemDraftPlanningSnapshot,
  snapshot: SimulationSystemDraftPlanningSnapshot
): Pick<SimulationSystemDraftPlanningPipelineResult, "diff" | "diffViewModel" | "policy"> {
  const diff = diffSimulationSystemDraftPlanningSnapshots(previousSnapshot, snapshot);
  const diffViewModel = viewModelForSimulationSystemDraftPlanningSnapshotDiff(diff);
  return {
    diff,
    diffViewModel,
    policy: evaluateSimulationSystemDraftPlanningRegressionPolicy(diffViewModel)
  };
}

function pipelineStatus(
  readiness: SimulationSystemDraftRuntimeReadiness,
  policy: SimulationSystemDraftPlanningRegressionPolicyResult | undefined
): SimulationSystemDraftPlanningPipelineStatus {
  if (readiness.status === "blocked" || policy?.status === "fail") return "blocked";
  if (policy?.status === "warn") return "changed";
  if (readiness.status === "degraded") return "degraded";
  return "ready";
}

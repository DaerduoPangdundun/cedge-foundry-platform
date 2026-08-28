import {
  simulationMinimalClosedLoopPlan,
  simulationMinimalClosedLoopRequestIssues,
  simulationMinimalClosedLoopRequiredSurfaces,
  type SimulationMinimalClosedLoopRequest,
  type SimulationMinimalClosedLoopStep,
  type SimulationMinimalClosedLoopSurface
} from "./simulationMinimalClosedLoopClient";

export interface SimulationMinimalClosedLoopPreview {
  includesDerivedEvidenceReads: boolean;
  mutatingStepCount: number;
  hasRequestIssues: boolean;
  plan: SimulationMinimalClosedLoopStep[];
  readOnlyStepCount: number;
  requestIssues: string[];
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
  stepCount: number;
}

export function previewSimulationMinimalClosedLoop(
  request: SimulationMinimalClosedLoopRequest
): SimulationMinimalClosedLoopPreview {
  const plan = simulationMinimalClosedLoopPlan(request);
  const mutatingStepCount = plan.filter((step) => step.mutatesLedger).length;
  const requestIssues = simulationMinimalClosedLoopRequestIssues(request);
  const requiredSurfaces = simulationMinimalClosedLoopRequiredSurfaces(request);
  return {
    hasRequestIssues: requestIssues.length > 0,
    includesDerivedEvidenceReads: requiredSurfaces.some((surface) =>
      surface === "rollups" || surface === "spatial" || surface === "proposal_evidence"
      || surface === "workers" || surface === "replay_evidence"
    ),
    mutatingStepCount,
    plan,
    readOnlyStepCount: plan.length - mutatingStepCount,
    requestIssues,
    requiredSurfaces,
    stepCount: plan.length
  };
}

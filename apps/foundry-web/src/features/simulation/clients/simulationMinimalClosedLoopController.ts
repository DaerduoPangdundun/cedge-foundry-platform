import {
  decideSimulationMinimalClosedLoopNextAction,
  type SimulationMinimalClosedLoopDecision
} from "./simulationMinimalClosedLoopDecision";
import {
  buildSimulationMinimalClosedLoopPreviewReportFromDraft,
  buildSimulationMinimalClosedLoopRequestFromDraft,
  type SimulationMinimalClosedLoopDraft
} from "./simulationMinimalClosedLoopDraft";
import type { SimulationMinimalClosedLoopRequest } from "./simulationMinimalClosedLoopClient";
import type { SimulationMinimalClosedLoopReport } from "./simulationMinimalClosedLoopReport";
import type {
  SimulationMinimalClosedLoopReadinessWorkflowResult,
  SimulationMinimalClosedLoopWorkflowResult
} from "./simulationMinimalClosedLoopWorkflow";

export interface SimulationMinimalClosedLoopControllerState {
  decision: SimulationMinimalClosedLoopDecision;
  report: SimulationMinimalClosedLoopReport;
  request: SimulationMinimalClosedLoopRequest;
  workflow?: SimulationMinimalClosedLoopWorkflowResult;
}

export function createSimulationMinimalClosedLoopControllerState(
  draft: SimulationMinimalClosedLoopDraft
): SimulationMinimalClosedLoopControllerState {
  const request = buildSimulationMinimalClosedLoopRequestFromDraft(draft);
  const report = buildSimulationMinimalClosedLoopPreviewReportFromDraft(draft);
  return {
    decision: decideSimulationMinimalClosedLoopNextAction(report),
    report,
    request
  };
}

export function applySimulationMinimalClosedLoopReadinessWorkflow(
  state: SimulationMinimalClosedLoopControllerState,
  workflow: SimulationMinimalClosedLoopReadinessWorkflowResult
): SimulationMinimalClosedLoopControllerState {
  return {
    ...state,
    decision: workflow.decision,
    report: workflow.report
  };
}

export function applySimulationMinimalClosedLoopRunWorkflow(
  state: SimulationMinimalClosedLoopControllerState,
  workflow: SimulationMinimalClosedLoopWorkflowResult
): SimulationMinimalClosedLoopControllerState {
  return {
    ...state,
    decision: workflow.decision,
    report: workflow.report,
    workflow
  };
}

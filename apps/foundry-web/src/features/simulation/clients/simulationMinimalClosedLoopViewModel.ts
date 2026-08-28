import type {
  SimulationMinimalClosedLoopControllerRun,
  SimulationMinimalClosedLoopControllerRunSummary,
  SimulationMinimalClosedLoopControllerTimelineItem
} from "./simulationMinimalClosedLoopControllerExecutor";
import {
  summarizeSimulationMinimalClosedLoopControllerRun,
  timelineSimulationMinimalClosedLoopControllerRun
} from "./simulationMinimalClosedLoopControllerExecutor";
import type { SimulationMinimalClosedLoopControllerState } from "./simulationMinimalClosedLoopController";
import type { SimulationMinimalClosedLoopDecisionAction } from "./simulationMinimalClosedLoopDecision";
import type {
  SimulationMinimalClosedLoopReportStage,
  SimulationMinimalClosedLoopReportStatus
} from "./simulationMinimalClosedLoopReport";

export type SimulationMinimalClosedLoopViewStatus =
  | "blocked"
  | "completed"
  | "ready"
  | "needs_readiness";

export interface SimulationMinimalClosedLoopViewModel {
  disabledReason?: SimulationMinimalClosedLoopDecisionAction;
  primaryAction: SimulationMinimalClosedLoopDecisionAction;
  primaryActionEnabled: boolean;
  reportStage: SimulationMinimalClosedLoopReportStage;
  reportStatus: SimulationMinimalClosedLoopReportStatus;
  status: SimulationMinimalClosedLoopViewStatus;
}

export interface SimulationMinimalClosedLoopRunViewModel extends SimulationMinimalClosedLoopViewModel {
  runSummary: SimulationMinimalClosedLoopControllerRunSummary;
  timeline: SimulationMinimalClosedLoopControllerTimelineItem[];
}

export function viewModelForSimulationMinimalClosedLoopState(
  state: SimulationMinimalClosedLoopControllerState
): SimulationMinimalClosedLoopViewModel {
  return {
    disabledReason: state.decision.canProceed ? undefined : state.decision.action,
    primaryAction: state.decision.action,
    primaryActionEnabled: state.decision.canProceed,
    reportStage: state.report.stage,
    reportStatus: state.report.status,
    status: statusForState(state)
  };
}

export function viewModelForSimulationMinimalClosedLoopRun(
  run: SimulationMinimalClosedLoopControllerRun
): SimulationMinimalClosedLoopRunViewModel {
  return {
    ...viewModelForSimulationMinimalClosedLoopState(run.finalState),
    runSummary: summarizeSimulationMinimalClosedLoopControllerRun(run),
    timeline: timelineSimulationMinimalClosedLoopControllerRun(run)
  };
}

function statusForState(
  state: SimulationMinimalClosedLoopControllerState
): SimulationMinimalClosedLoopViewStatus {
  if (state.report.status === "completed") return "completed";
  if (!state.decision.canProceed) return "blocked";
  if (state.decision.action === "load_readiness") return "needs_readiness";
  return "ready";
}

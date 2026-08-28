import type { ScopedSimulationUrl } from "./simulationClientUrl";
import type { SimulationMinimalClosedLoopRequest } from "./simulationMinimalClosedLoopClient";
import type {
  SimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import type { SimulationMinimalClosedLoopDecision } from "./simulationMinimalClosedLoopDecision";
import type { SimulationMinimalClosedLoopWorkflowResult } from "./simulationMinimalClosedLoopWorkflow";

export type SimulationMinimalClosedLoopCommand =
  | {
      decision: SimulationMinimalClosedLoopDecision;
      kind: "blocked";
      request: SimulationMinimalClosedLoopRequest;
    }
  | {
      decision: SimulationMinimalClosedLoopDecision;
      kind: "load_readiness";
      request: SimulationMinimalClosedLoopRequest;
    }
  | {
      decision: SimulationMinimalClosedLoopDecision;
      kind: "run";
      request: SimulationMinimalClosedLoopRequest;
      scopedSimulationUrl: ScopedSimulationUrl;
    }
  | {
      decision: SimulationMinimalClosedLoopDecision;
      kind: "inspect_result";
      request: SimulationMinimalClosedLoopRequest;
      workflow: SimulationMinimalClosedLoopWorkflowResult;
    };

export function commandSimulationMinimalClosedLoopControllerState(
  state: SimulationMinimalClosedLoopControllerState,
  scopedSimulationUrl?: ScopedSimulationUrl
): SimulationMinimalClosedLoopCommand {
  if (state.decision.action === "load_readiness") {
    return {
      decision: state.decision,
      kind: "load_readiness",
      request: state.request
    };
  }
  if (state.decision.action === "run" && scopedSimulationUrl) {
    return {
      decision: state.decision,
      kind: "run",
      request: state.request,
      scopedSimulationUrl
    };
  }
  if (state.decision.action === "inspect_result" && state.workflow) {
    return {
      decision: state.decision,
      kind: "inspect_result",
      request: state.request,
      workflow: state.workflow
    };
  }
  return {
    decision: state.decision,
    kind: "blocked",
    request: state.request
  };
}

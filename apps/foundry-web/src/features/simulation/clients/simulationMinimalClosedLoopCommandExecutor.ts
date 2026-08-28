import type { SimulationMinimalClosedLoopCommand } from "./simulationMinimalClosedLoopCommand";
import type {
  SimulationMinimalClosedLoopReadinessWorkflowResult,
  SimulationMinimalClosedLoopWorkflowResult
} from "./simulationMinimalClosedLoopWorkflow";
import {
  loadSimulationMinimalClosedLoopReadinessWorkflow,
  runAndSummarizeSimulationMinimalClosedLoop
} from "./simulationMinimalClosedLoopWorkflow";

export type SimulationMinimalClosedLoopCommandExecution =
  | {
      command: SimulationMinimalClosedLoopCommand;
      kind: "blocked";
    }
  | {
      command: SimulationMinimalClosedLoopCommand;
      kind: "readiness";
      workflow: SimulationMinimalClosedLoopReadinessWorkflowResult;
    }
  | {
      command: SimulationMinimalClosedLoopCommand;
      kind: "run";
      workflow: SimulationMinimalClosedLoopWorkflowResult;
    }
  | {
      command: SimulationMinimalClosedLoopCommand;
      kind: "inspect_result";
      workflow: SimulationMinimalClosedLoopWorkflowResult;
    };

export async function executeSimulationMinimalClosedLoopCommand(
  command: SimulationMinimalClosedLoopCommand
): Promise<SimulationMinimalClosedLoopCommandExecution> {
  if (command.kind === "load_readiness") {
    return {
      command,
      kind: "readiness",
      workflow: await loadSimulationMinimalClosedLoopReadinessWorkflow(command.request)
    };
  }
  if (command.kind === "run") {
    return {
      command,
      kind: "run",
      workflow: await runAndSummarizeSimulationMinimalClosedLoop(command.scopedSimulationUrl, command.request)
    };
  }
  if (command.kind === "inspect_result") {
    return {
      command,
      kind: "inspect_result",
      workflow: command.workflow
    };
  }
  return {
    command,
    kind: "blocked"
  };
}

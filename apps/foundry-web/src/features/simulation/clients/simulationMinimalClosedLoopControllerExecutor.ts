import type { ScopedSimulationUrl } from "./simulationClientUrl";
import {
  commandSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopCommand";
import {
  executeSimulationMinimalClosedLoopCommand,
  type SimulationMinimalClosedLoopCommandExecution
} from "./simulationMinimalClosedLoopCommandExecutor";
import {
  applySimulationMinimalClosedLoopReadinessWorkflow,
  applySimulationMinimalClosedLoopRunWorkflow,
  type SimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";

export interface SimulationMinimalClosedLoopControllerStep {
  execution: SimulationMinimalClosedLoopCommandExecution;
  state: SimulationMinimalClosedLoopControllerState;
}

export type SimulationMinimalClosedLoopControllerRunStopReason =
  | "blocked"
  | "completed"
  | "max_steps";

export interface SimulationMinimalClosedLoopControllerRun {
  finalState: SimulationMinimalClosedLoopControllerState;
  steps: SimulationMinimalClosedLoopControllerStep[];
  stopReason: SimulationMinimalClosedLoopControllerRunStopReason;
}

export interface SimulationMinimalClosedLoopControllerRunSummary {
  blockedStepCount: number;
  finalDecisionAction: SimulationMinimalClosedLoopControllerState["decision"]["action"];
  readinessStepCount: number;
  runStepCount: number;
  stepCount: number;
  stopReason: SimulationMinimalClosedLoopControllerRunStopReason;
}

export interface SimulationMinimalClosedLoopControllerTimelineItem {
  commandKind: SimulationMinimalClosedLoopCommandExecution["command"]["kind"];
  decisionAction: SimulationMinimalClosedLoopControllerState["decision"]["action"];
  executionKind: SimulationMinimalClosedLoopCommandExecution["kind"];
  index: number;
  reportStage: SimulationMinimalClosedLoopControllerState["report"]["stage"];
  reportStatus: SimulationMinimalClosedLoopControllerState["report"]["status"];
}

export async function runSimulationMinimalClosedLoopControllerStep(
  state: SimulationMinimalClosedLoopControllerState,
  scopedSimulationUrl?: ScopedSimulationUrl
): Promise<SimulationMinimalClosedLoopControllerStep> {
  const execution = await executeSimulationMinimalClosedLoopCommand(
    commandSimulationMinimalClosedLoopControllerState(state, scopedSimulationUrl)
  );
  return {
    execution,
    state: stateAfterExecution(state, execution)
  };
}

export async function runSimulationMinimalClosedLoopControllerUntilSettled(
  initialState: SimulationMinimalClosedLoopControllerState,
  options: {
    maxSteps?: number;
    scopedSimulationUrl?: ScopedSimulationUrl;
  } = {}
): Promise<SimulationMinimalClosedLoopControllerRun> {
  const maxSteps = options.maxSteps ?? 3;
  const steps: SimulationMinimalClosedLoopControllerStep[] = [];
  let state = initialState;

  for (let index = 0; index < maxSteps; index += 1) {
    if (state.decision.action === "inspect_result") {
      return { finalState: state, steps, stopReason: "completed" };
    }
    const step = await runSimulationMinimalClosedLoopControllerStep(state, options.scopedSimulationUrl);
    steps.push(step);
    state = step.state;
    if (step.execution.kind === "blocked") {
      return { finalState: state, steps, stopReason: "blocked" };
    }
  }

  return {
    finalState: state,
    steps,
    stopReason: state.decision.action === "inspect_result" ? "completed" : "max_steps"
  };
}

export function summarizeSimulationMinimalClosedLoopControllerRun(
  run: SimulationMinimalClosedLoopControllerRun
): SimulationMinimalClosedLoopControllerRunSummary {
  return {
    blockedStepCount: countSteps(run, "blocked"),
    finalDecisionAction: run.finalState.decision.action,
    readinessStepCount: countSteps(run, "readiness"),
    runStepCount: countSteps(run, "run"),
    stepCount: run.steps.length,
    stopReason: run.stopReason
  };
}

export function timelineSimulationMinimalClosedLoopControllerRun(
  run: SimulationMinimalClosedLoopControllerRun
): SimulationMinimalClosedLoopControllerTimelineItem[] {
  return run.steps.map((step, index) => ({
    commandKind: step.execution.command.kind,
    decisionAction: step.state.decision.action,
    executionKind: step.execution.kind,
    index,
    reportStage: step.state.report.stage,
    reportStatus: step.state.report.status
  }));
}

function stateAfterExecution(
  state: SimulationMinimalClosedLoopControllerState,
  execution: SimulationMinimalClosedLoopCommandExecution
): SimulationMinimalClosedLoopControllerState {
  if (execution.kind === "readiness") {
    return applySimulationMinimalClosedLoopReadinessWorkflow(state, execution.workflow);
  }
  if (execution.kind === "run" || execution.kind === "inspect_result") {
    return applySimulationMinimalClosedLoopRunWorkflow(state, execution.workflow);
  }
  return state;
}

function countSteps(
  run: SimulationMinimalClosedLoopControllerRun,
  kind: SimulationMinimalClosedLoopCommandExecution["kind"]
): number {
  return run.steps.filter((step) => step.execution.kind === kind).length;
}

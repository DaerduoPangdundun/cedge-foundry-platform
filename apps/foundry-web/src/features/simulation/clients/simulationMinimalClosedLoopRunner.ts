import type { ScopedSimulationUrl } from "./simulationClientUrl";
import {
  createSimulationMinimalClosedLoopControllerState,
  type SimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import {
  runSimulationMinimalClosedLoopControllerUntilSettled,
  type SimulationMinimalClosedLoopControllerRun
} from "./simulationMinimalClosedLoopControllerExecutor";
import type { SimulationMinimalClosedLoopDraft } from "./simulationMinimalClosedLoopDraft";
import {
  viewModelForSimulationMinimalClosedLoopState,
  viewModelForSimulationMinimalClosedLoopRun,
  type SimulationMinimalClosedLoopViewModel,
  type SimulationMinimalClosedLoopRunViewModel
} from "./simulationMinimalClosedLoopViewModel";

export interface SimulationMinimalClosedLoopPreparedDraft {
  state: SimulationMinimalClosedLoopControllerState;
  viewModel: SimulationMinimalClosedLoopViewModel;
}

export interface SimulationMinimalClosedLoopSettledRun {
  run: SimulationMinimalClosedLoopControllerRun;
  viewModel: SimulationMinimalClosedLoopRunViewModel;
}

export function prepareSimulationMinimalClosedLoopDraft(
  draft: SimulationMinimalClosedLoopDraft
): SimulationMinimalClosedLoopPreparedDraft {
  const state = createSimulationMinimalClosedLoopControllerState(draft);
  return {
    state,
    viewModel: viewModelForSimulationMinimalClosedLoopState(state)
  };
}

export async function runSimulationMinimalClosedLoopDraftUntilSettled(
  draft: SimulationMinimalClosedLoopDraft,
  options: {
    maxSteps?: number;
    scopedSimulationUrl?: ScopedSimulationUrl;
  } = {}
): Promise<SimulationMinimalClosedLoopSettledRun> {
  const run = await runSimulationMinimalClosedLoopControllerUntilSettled(
    createSimulationMinimalClosedLoopControllerState(draft),
    options
  );
  return {
    run,
    viewModel: viewModelForSimulationMinimalClosedLoopRun(run)
  };
}

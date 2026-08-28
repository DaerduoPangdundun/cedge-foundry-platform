import {
  mergeSimulationPolicySummaryMetrics,
  type SimulationEventInput,
  type SimulationMetricInput,
  type SimulationObjectStatePatch,
  type SimulationRunnerDiagnostic
} from "#shared/simulation";
import type {
  SimulationTickRunner,
  SimulationTickRunnerInput
} from "./simulation_adapters.js";
import { normalizeSimulationRunnerDiagnostics } from "./simulation_runner_diagnostics.js";

export interface SimulationTickRunnerMergeResult {
  diagnostics: SimulationRunnerDiagnostic[];
  events: SimulationEventInput[];
  metrics: SimulationMetricInput[];
  statePatches: SimulationObjectStatePatch[];
}

export async function runSimulationTickRunner(
  runner: SimulationTickRunner,
  input: SimulationTickRunnerInput
): Promise<SimulationTickRunnerMergeResult> {
  const manual = manualTickOutput(input);
  if (runner.mode === "none") {
    return {
      ...manual,
      diagnostics: []
    };
  }

  const output = await runner.advance(input);
  const counts = {
    events: output.events.length,
    metrics: output.metrics.length,
    statePatches: output.statePatches.length
  };
  return {
    diagnostics: normalizeSimulationRunnerDiagnostics(output.diagnostics, {
      counts,
      limits: input.limits,
      runnerMode: runner.mode
    }),
    events: [
      ...manual.events,
      ...output.events
    ],
    metrics: mergeSimulationPolicySummaryMetrics([
      ...manual.metrics,
      ...output.metrics
    ]),
    statePatches: [
      ...manual.statePatches,
      ...output.statePatches
    ]
  };
}

function manualTickOutput(input: SimulationTickRunnerInput): Omit<SimulationTickRunnerMergeResult, "diagnostics"> {
  return {
    events: input.request.events ?? [],
    metrics: input.request.metrics ?? [],
    statePatches: input.request.statePatches ?? []
  };
}

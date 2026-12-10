import type { SimulationLimits } from "#shared/simulation";
import { SimulationServiceError } from "./simulation_errors.js";

export const DEFAULT_SIMULATION_LIMITS: SimulationLimits = {
  defaultListLimit: 50,
  maxListLimit: 500,
  maxEventsPerTick: 1000,
  maxMetricsPerTick: 2000,
  maxStatePatchesPerTick: 2000,
  maxRunnerDiagnosticsPerTick: 50,
  maxRunnerDiagnosticMessageLength: 1000,
  maxEventsPerRun: 100000,
  maxMetricsPerRun: 250000,
  maxObjectStatesPerRun: 50000,
  maxRunsPerScenario: 2000
};

export function clampLimit(limit: number | undefined, limits: SimulationLimits): number {
  if (limit === undefined) return limits.defaultListLimit;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new SimulationServiceError("limit must be a positive integer", 400);
  }
  return Math.min(limit, limits.maxListLimit);
}

import { normalizeSimulationScenarioSet, type SimulationScenarioSet } from "../../scenario-set/simulation_scenario_set.js";

export const MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER = "maritimePortCallResilienceScenarioSet";

export function maritimePortCallResilienceScenarioSetFromParameters(
  parameters: Readonly<Record<string, unknown>>
): SimulationScenarioSet | undefined {
  const value = parameters[MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER];
  return value === undefined ? undefined : normalizeSimulationScenarioSet(value);
}

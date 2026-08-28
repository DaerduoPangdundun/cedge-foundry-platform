import type { SimulationProfileCapability } from "../../profile-registry/simulation_profile.js";
import { createMaritimePortCallResilienceTickRunner } from "./maritime_port_call_resilience_runner.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE } from "./maritime_port_call_scenario_set.js";
import {
  MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER,
  maritimePortCallResilienceScenarioSetFromParameters
} from "./maritime_port_call_resilience_input.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST } from "./maritime_port_call_resilience_profile_manifest.js";

export function createMaritimePortCallResilienceProfile(): SimulationProfileCapability {
  return {
    manifest: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST,
    tickRunner: createMaritimePortCallResilienceTickRunner(),
    validateScenario(scenario) {
      return validateParameters(scenario.parameters);
    },
    validateRun(run) {
      return validateParameters(run.parameters);
    }
  };
}

export { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST };

function validateParameters(parameters: Readonly<Record<string, unknown>>) {
  try {
    const scenarioSet = maritimePortCallResilienceScenarioSetFromParameters(parameters);
    if (!scenarioSet) return [{ code: "maritime_resilience_input_missing", field: `parameters.${MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER}`, message: "a frozen maritime resilience ScenarioSet is required" }];
    if (scenarioSet.profileId !== MARITIME_PORT_CALL_RESILIENCE_PROFILE) return [{ code: "maritime_resilience_profile_mismatch", field: `parameters.${MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER}.profileId`, message: "ScenarioSet profile does not match the resilience capability" }];
    return [];
  } catch (error) {
    return [{
      code: "maritime_resilience_input_invalid",
      field: `parameters.${MARITIME_PORT_CALL_RESILIENCE_SCENARIO_SET_PARAMETER}`,
      message: error instanceof Error ? error.message : "the frozen maritime resilience ScenarioSet is invalid"
    }];
  }
}

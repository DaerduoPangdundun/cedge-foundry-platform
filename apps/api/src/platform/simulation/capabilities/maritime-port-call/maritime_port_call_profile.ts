import type { SimulationProfileCapability } from "../../profile-registry/simulation_profile.js";
import {
  validateMaritimePortCallParameters
} from "./maritime_port_call_input.js";
import {
  createMaritimePortCallTickRunner
} from "./maritime_port_call_runner.js";
import {
  MARITIME_PORT_CALL_PROFILE_ID,
  MARITIME_PORT_CALL_PROFILE_MANIFEST,
  MARITIME_PORT_CALL_RECOMMENDATION_ACTION_TYPE_ID
} from "./maritime_port_call_profile_manifest.js";

export {
  MARITIME_PORT_CALL_PROFILE_ID,
  MARITIME_PORT_CALL_RECOMMENDATION_ACTION_TYPE_ID as MARITIME_PORT_CALL_ACTION_TYPE_ID
};

export function createMaritimePortCallProfile(): SimulationProfileCapability {
  return {
    manifest: MARITIME_PORT_CALL_PROFILE_MANIFEST,
    tickRunner: createMaritimePortCallTickRunner(),
    validateScenario(scenario) {
      return validateMaritimePortCallParameters(scenario.parameters);
    },
    validateRun(run) {
      return validateMaritimePortCallParameters(run.parameters);
    }
  };
}

import {
  townResourceNetworkScenarioFromParameters
} from "../../scenario-factories/town_resource_network_scenario_factory.js";
import {
  createTownResourceNetworkTickRunner,
  TOWN_RESOURCE_NETWORK_RULE_PACK_ID,
  TOWN_RESOURCE_NETWORK_RULE_PACK_VERSION
} from "../../rule-runners/town_resource_network_tick_runner.js";
import { TOWN_SIMULATION_ALLOWED_ACTION_TYPE_IDS } from "../../runtime/town_simulation_bootstrap.js";
import type { SimulationProfileCapability } from "../../profile-registry/simulation_profile.js";

export const TOWN_RESOURCE_NETWORK_PROFILE_ID = "town.resource_network/v1";

export function createTownResourceNetworkProfile(): SimulationProfileCapability {
  return {
    manifest: {
      profileId: TOWN_RESOURCE_NETWORK_PROFILE_ID,
      profileVersion: "1",
      aliases: ["city", "town"],
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: {
        id: TOWN_RESOURCE_NETWORK_RULE_PACK_ID,
        version: TOWN_RESOURCE_NETWORK_RULE_PACK_VERSION
      },
      supportedObjectTypeIds: [
        "town",
        "town_district",
        "town_facility",
        "town_resident",
        "town_policy_effect"
      ],
      eventTypePrefixes: ["town."],
      metricKeyPrefixes: ["town."],
      allowedActionTypeIds: [...TOWN_SIMULATION_ALLOWED_ACTION_TYPE_IDS]
    },
    tickRunner: createTownResourceNetworkTickRunner(),
    validateRun(run) {
      return townResourceNetworkScenarioFromParameters(run.parameters)
        ? []
        : [{
            code: "town_resource_network_input_missing",
            field: "parameters.townResourceNetworkScenario",
            message: "town resource network run parameters are required"
          }];
    }
  };
}

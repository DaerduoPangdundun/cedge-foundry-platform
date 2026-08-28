import type { SimulationProfileCapability } from "./simulation_profile.js";

export const MANUAL_SIMULATION_PROFILE_ID = "custom.manual/v1";

export function createManualSimulationProfile(): SimulationProfileCapability {
  return {
    manifest: {
      profileId: MANUAL_SIMULATION_PROFILE_ID,
      profileVersion: "1",
      aliases: ["custom", "operations", "throughput", "factory", "supply_chain", "quality"],
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: {
        id: "simulation.manual",
        version: "1"
      },
      supportedObjectTypeIds: ["*"],
      eventTypePrefixes: ["*"],
      metricKeyPrefixes: ["*"],
      allowedActionTypeIds: ["*"]
    },
    tickRunner: {
      mode: "inline",
      async advance(input) {
        return {
          events: [],
          metrics: [],
          statePatches: [],
          diagnostics: [{
            code: "simulation.manual.tick",
            message: `accepted manual simulation tick ${input.request.tickIndex ?? input.run.currentTick + 1}`,
            rulePackId: "simulation.manual",
            rulePackVersion: "1",
            source: "rule_pack"
          }]
        };
      }
    }
  };
}

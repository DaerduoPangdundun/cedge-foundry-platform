import type { SimulationProfileManifest } from "../../profile-registry/simulation_profile.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE } from "./maritime_port_call_scenario_set.js";
import configuredManifest from "./maritime_port_call_resilience_profile_manifest.json" with { type: "json" };

if (configuredManifest.schemaVersion !== "platform.simulation-profile-manifest/v1") {
  throw new Error("maritime resilience profile manifest schemaVersion is unsupported");
}

export const MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST = configuredManifest.manifest as SimulationProfileManifest;

if (MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.profileId !== MARITIME_PORT_CALL_RESILIENCE_PROFILE) {
  throw new Error("maritime resilience profile manifest identity diverges from its solver");
}

import { createMaritimePortCallProfile } from "../../platform/simulation/capabilities/maritime-port-call/maritime_port_call_profile.js";
import { createMaritimePortCallResilienceProfile } from "../../platform/simulation/capabilities/maritime-port-call/maritime_port_call_resilience_profile.js";
import {
  createPlatformCoreSimulationProfileRuntime,
  type PlatformCoreSimulationProfileRuntime
} from "../core/platform_core_simulation_profiles.js";

/**
 * Product distribution preset. Domain capabilities belong here rather than in
 * the source-neutral core profile registry.
 */
export function createPlatformDefaultSimulationProfileRuntime(): PlatformCoreSimulationProfileRuntime {
  return createPlatformCoreSimulationProfileRuntime([
    createMaritimePortCallProfile(),
    createMaritimePortCallResilienceProfile()
  ]);
}

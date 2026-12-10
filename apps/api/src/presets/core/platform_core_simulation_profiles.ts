import type { SimulationTickRunner } from "../../platform/simulation/runtime/simulation_adapters.js";
import { createTownResourceNetworkProfile } from "../../platform/simulation/capabilities/town-resource-network/town_resource_network_profile.js";
import { createManualSimulationProfile } from "../../platform/simulation/profile-registry/manual_simulation_profile.js";
import { createSimulationProfileDispatcher } from "../../platform/simulation/profile-registry/simulation_profile_dispatcher.js";
import { createSimulationProfileRegistry } from "../../platform/simulation/profile-registry/simulation_profile_registry.js";
import type {
  SimulationProfileCapability,
  SimulationProfileRegistry
} from "../../platform/simulation/profile-registry/simulation_profile.js";

export interface PlatformCoreSimulationProfileRuntime {
  readonly registry: SimulationProfileRegistry;
  readonly tickRunner: SimulationTickRunner;
}

export function createPlatformCoreSimulationProfileRuntime(
  additionalCapabilities: readonly SimulationProfileCapability[] = []
): PlatformCoreSimulationProfileRuntime {
  const registry = createSimulationProfileRegistry([
    createManualSimulationProfile(),
    createTownResourceNetworkProfile(),
    ...additionalCapabilities
  ]);
  return {
    registry,
    tickRunner: createSimulationProfileDispatcher(registry)
  };
}

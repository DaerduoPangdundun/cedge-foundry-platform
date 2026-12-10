import {
  runtimePluginsStorageMetadata,
  type RuntimePluginsResponse
} from "#shared/runtime";
import type { PlatformPluginRegistryStatus } from "../../plugins/platform_plugin_registry.js";
import type { PlatformPluginDescriptor, PlatformPluginSummary } from "../../plugins/platform_plugins.js";
import type { PlatformRuntime } from "../platform_runtime_core.js";
import { runtimePluginStates } from "../composition/platform_runtime_composition.js";

export interface RuntimePluginsSummaryInput {
  runtime: PlatformRuntime;
  plugins: PlatformPluginSummary[];
  pluginDescriptors: PlatformPluginDescriptor[];
  pluginRegistry: PlatformPluginRegistryStatus;
}

export function buildRuntimePluginsResponse(input: RuntimePluginsSummaryInput): RuntimePluginsResponse {
  const pluginStates = runtimePluginStates(input.runtime, input.pluginDescriptors);
  const stateById = new Map(pluginStates.map((state) => [state.id, state]));
  return {
    ok: true,
    runtimeId: input.runtime.id,
    registry: input.pluginRegistry,
    activePluginIds: pluginStates.filter((state) => state.active).map((state) => state.id),
    plugins: input.plugins.map((plugin) => ({
      ...plugin,
      active: stateById.get(plugin.id)?.active ?? false
    })),
    pluginStates,
    storage: runtimePluginsStorageMetadata({
      generatedAt: input.pluginRegistry.loadedAt,
      registry: input.pluginRegistry
    })
  };
}

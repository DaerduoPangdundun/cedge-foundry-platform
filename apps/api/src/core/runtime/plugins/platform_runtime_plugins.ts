import {
  platformPluginSummary,
  type PlatformPluginDescriptor,
  type PlatformPluginSummary
} from "../../plugins/platform_plugins.js";
import {
  platformPluginRegistry,
  platformPlugins
} from "../../../plugins/index.js";
import {
  loadPlatformPluginRegistry,
  platformPluginRegistryStatus,
  type PlatformPluginRegistryStatus
} from "../../plugins/platform_plugin_registry.js";

export interface PlatformPluginRegistrySnapshot {
  plugins: PlatformPluginSummary[];
  pluginDescriptors: PlatformPluginDescriptor[];
  pluginRegistry: PlatformPluginRegistryStatus;
}

export function listPlatformPlugins(): PlatformPluginSummary[] {
  return platformPlugins.map(platformPluginSummary);
}

export function listPlatformPluginDescriptors(): PlatformPluginDescriptor[] {
  return platformPlugins;
}

export function getPlatformPluginRegistryStatus(): PlatformPluginRegistryStatus {
  return platformPluginRegistryStatus(platformPluginRegistry);
}

export async function loadPlatformPluginRegistrySnapshot(appRoot?: string): Promise<PlatformPluginRegistrySnapshot> {
  const registry = await loadPlatformPluginRegistry(appRoot ? { appRoot } : {});
  return {
    plugins: registry.plugins.map(platformPluginSummary),
    pluginDescriptors: registry.plugins,
    pluginRegistry: platformPluginRegistryStatus(registry)
  };
}

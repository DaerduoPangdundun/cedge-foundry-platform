import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import type { PlatformRuntimePresetDescriptor } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";

export const platformPluginRegistry = await loadPlatformPluginRegistry();
export const platformPlugins: PlatformPluginDescriptor[] = platformPluginRegistry.plugins;
export const platformPluginRuntimePresets: PlatformRuntimePresetDescriptor[] = platformPluginRegistry.runtimePresets;

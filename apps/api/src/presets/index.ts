import type { PlatformRuntimePresetDescriptor } from "../core/runtime/platform_runtime_core.js";
import { platformPluginRuntimePresets } from "../plugins/index.js";
import { foundryPlatformRuntimePreset } from "./platform/foundry_platform_runtime.js";
import { platformDemoRuntimePreset } from "./demo/platform_demo_runtime.js";
import { platformMinimalRuntimePreset } from "./minimal/platform_minimal_runtime.js";

export const platformRuntimePresets: PlatformRuntimePresetDescriptor[] = [
  foundryPlatformRuntimePreset,
  platformDemoRuntimePreset,
  platformMinimalRuntimePreset,
  ...platformPluginRuntimePresets
];

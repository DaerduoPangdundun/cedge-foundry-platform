import type { PlatformRuntime, PlatformRuntimeCompositionOptions, PlatformRuntimePresetDescriptor, PlatformRuntimePresetSummary } from "./platform_runtime_core.js";
import { platformRuntimePresets } from "../../presets/index.js";
import { platformPresetId } from "./runtime_env.js";

const PLATFORM_RUNTIME_PRESETS: PlatformRuntimePresetDescriptor[] = platformRuntimePresets;

const PLATFORM_RUNTIME_PRESET_BY_ID = new Map(
  PLATFORM_RUNTIME_PRESETS.map((preset) => [preset.id, preset])
);

function presetSummary(preset: PlatformRuntimePresetDescriptor): PlatformRuntimePresetSummary {
  return {
    id: preset.id,
    title: preset.title,
    description: preset.description,
    category: preset.category,
    pluginIds: preset.pluginIds,
    sourceSystem: preset.sourceSystem,
    capabilities: preset.capabilities
  };
}

export function listPlatformRuntimePresets(): PlatformRuntimePresetSummary[] {
  return PLATFORM_RUNTIME_PRESETS.map(presetSummary);
}

export function getPlatformRuntimePreset(presetId: string): PlatformRuntimePresetDescriptor | undefined {
  return PLATFORM_RUNTIME_PRESET_BY_ID.get(presetId);
}

export async function createPlatformRuntime(
  appRoot: string,
  requestedPresetId = platformPresetId() ?? PLATFORM_RUNTIME_PRESETS[0]?.id,
  options?: PlatformRuntimeCompositionOptions
): Promise<PlatformRuntime> {
  if (!requestedPresetId) {
    throw new Error("No runtime presets are registered.");
  }
  const preset = getPlatformRuntimePreset(requestedPresetId);
  if (!preset) {
    const supported = PLATFORM_RUNTIME_PRESETS.map((item) => item.id).join(", ");
    throw new Error(`Unsupported runtime preset: ${requestedPresetId}. Supported presets: ${supported}`);
  }
  return preset.create(appRoot, options);
}

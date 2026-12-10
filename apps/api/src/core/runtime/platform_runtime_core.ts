import type {
  PlatformRuntimeResponse
} from "#shared/runtime";
import type {
  PlatformRuntimeLocalizedText,
} from "./platform_runtime_metadata.js";
import type {
  PlatformRuntimeCapabilityDescriptor,
  PlatformRuntimeCapabilityRegistry
} from "./platform_runtime_capabilities.js";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import type { PlatformRuntimeToolProvider } from "./platform_runtime_tool_provider.js";

export interface PlatformRuntimeMetadata extends Omit<PlatformRuntimeResponse, "capabilityDescriptors"> {
  capabilityDescriptors?: PlatformRuntimeCapabilityDescriptor[];
}

export interface PlatformRuntimePresetSummary {
  id: string;
  title: PlatformRuntimeLocalizedText;
  description?: PlatformRuntimeLocalizedText;
  category?: string;
  pluginIds?: string[];
  sourceSystem?: {
    id: string;
    name: PlatformRuntimeLocalizedText;
    description?: PlatformRuntimeLocalizedText;
  };
  capabilities?: string[];
}

export interface PlatformRuntimePresetDescriptor extends PlatformRuntimePresetSummary {
  create(appRoot: string, options?: PlatformRuntimeCompositionOptions): Promise<PlatformRuntime>;
}

export type PlatformRuntimeCompositionOptions = { toolProviders?: readonly PlatformRuntimeToolProvider[] };

export interface PlatformRuntimePluginState {
  id: string;
  active: boolean;
  capabilityIds: string[];
  routeIds: string[];
  sourceSystemId?: string;
  reason?: string;
}

export interface PlatformRuntime {
  id: string;
  title: string;
  dataLabel?: string;
  services: PlatformRuntimeServices;
  capabilities: PlatformRuntimeCapabilityRegistry;
  pluginStates?: PlatformRuntimePluginState[];
  pluginContexts?: Record<string, unknown>;
  getPluginContext?(pluginId: string): unknown;
  metadata(): Promise<PlatformRuntimeMetadata>;
  rebuildIndexes(): Promise<void>;
}

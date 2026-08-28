import type { PlatformRuntimeLocalizedText } from "./platform_runtime_metadata.js";
import type { RuntimeCapabilityReadinessProfile } from "#shared/runtime";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";

export type PlatformRuntimeCapabilityCategory =
  | "core"
  | "content"
  | "governance"
  | "logic"
  | "quality"
  | "preset";

export type PlatformRuntimeCapabilityServiceKey = keyof PlatformRuntimeServices;

export interface PlatformRuntimeCapabilityDescriptor {
  id: string;
  title: PlatformRuntimeLocalizedText;
  description?: PlatformRuntimeLocalizedText;
  category: PlatformRuntimeCapabilityCategory;
  service?: PlatformRuntimeCapabilityServiceKey;
  routes?: string[];
  readiness?: RuntimeCapabilityReadinessProfile;
}

export interface PlatformRuntimeCapabilityRegistry {
  list(): PlatformRuntimeCapabilityDescriptor[];
  has(capabilityId: string): boolean;
  getDescriptor(capabilityId: string): PlatformRuntimeCapabilityDescriptor | undefined;
  getService<K extends PlatformRuntimeCapabilityServiceKey>(service: K): NonNullable<PlatformRuntimeServices[K]> | undefined;
}

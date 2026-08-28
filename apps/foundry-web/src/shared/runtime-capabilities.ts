import type {
  PlatformRuntimeResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilityDescriptor,
  RuntimeNavigationAsset,
  SectionId
} from "./types";
import { isSectionId, sectionCapabilityRequirements } from "./section-registry";

export type { RuntimeCapabilitiesResponse } from "#shared/runtime";

export function runtimeCapabilityIds(runtime: PlatformRuntimeResponse | null): Set<string> {
  const ids = new Set(runtime?.capabilities ?? []);
  for (const capability of runtimeCapabilityDescriptors(runtime)) {
    ids.add(capability.id);
  }
  return ids;
}

export function runtimeCapabilityDescriptors(runtime: PlatformRuntimeResponse | null): RuntimeCapabilityDescriptor[] {
  return runtime?.capabilityDescriptors ?? [];
}

export function hasRuntimeCapability(runtime: PlatformRuntimeResponse | null, capabilityId: string): boolean {
  if (!runtime) return false;
  return runtimeCapabilityIds(runtime).has(capabilityId);
}

export function hasRuntimeService(runtime: PlatformRuntimeResponse | null, service: string): boolean {
  if (!runtime) return false;
  return runtimeCapabilityDescriptors(runtime).some((capability) => capability.service === service);
}

export function isSectionAvailable(runtime: PlatformRuntimeResponse | null, section: SectionId): boolean {
  if (!runtime) return false;
  const capabilityIds = runtimeCapabilityIds(runtime);
  return sectionCapabilityRequirements[section].every((capabilityId) => capabilityIds.has(capabilityId));
}

export function availableSectionIds(runtime: PlatformRuntimeResponse | null): Set<SectionId> {
  return new Set(
    (Object.keys(sectionCapabilityRequirements) as SectionId[]).filter((section) => isSectionAvailable(runtime, section))
  );
}

export function filterRuntimeForCapabilities(runtime: PlatformRuntimeResponse | null): PlatformRuntimeResponse | null {
  if (!runtime) return runtime;
  const keepAsset = (asset: RuntimeNavigationAsset): boolean => {
    if (!asset.section) return true;
    if (!isSectionId(asset.section)) return false;
    return isSectionAvailable(runtime, asset.section);
  };
  const keepAction = (action: { section?: string; action?: string }): boolean => {
    if (action.action === "assist") return hasRuntimeService(runtime, "assistant");
    if (!action.section) return true;
    if (!isSectionId(action.section)) return false;
    return isSectionAvailable(runtime, action.section);
  };

  return {
    ...runtime,
    sections: runtime.sections.filter(keepAsset),
    applications: runtime.applications.filter(keepAsset),
    homeActions: runtime.homeActions.filter(keepAction),
    scenarioAssets: hasRuntimeCapability(runtime, "core.ai-scenarios") ? runtime.scenarioAssets : [],
    assetPacks: runtime.assetPacks.map((pack) => ({
      ...pack,
      applicationIds: pack.applicationIds.filter((applicationId) =>
        runtime.applications.some((application) => application.id === applicationId && keepAsset(application))
      ),
      scenarioIds: hasRuntimeCapability(runtime, "core.ai-scenarios") ? pack.scenarioIds : []
    })),
    toolModules: hasRuntimeService(runtime, "tools") ? runtime.toolModules : []
  };
}

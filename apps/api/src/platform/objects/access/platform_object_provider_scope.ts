import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectProviderRegistryScope,
  PlatformObjectSetAccessRequest
} from "../../../core/runtime/platform_runtime_services.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import { accessCanUseFullObjectScope } from "./platform_object_scope_access.js";
import { platformDatasetKernelReadModelFromObjectProviders } from "#shared/platform-dataset-kernel";

export type PlatformObjectProviderRegistrySource =
  | PlatformObjectProviderRegistryResponse
  | ((scope?: PlatformObjectProviderRegistryScope) => PlatformObjectProviderRegistryResponse);

export function providerRegistrySnapshot(
  source?: PlatformObjectProviderRegistrySource,
  scope?: PlatformObjectProviderRegistryScope
): PlatformObjectProviderRegistryResponse | undefined {
  return typeof source === "function" ? source(scope) : source;
}

export function scopedProviderRegistrySnapshot(
  source: PlatformObjectProviderRegistrySource | undefined,
  scope: PlatformObjectProviderRegistryScope | undefined
): PlatformObjectProviderRegistryResponse | undefined {
  if (!source || scope === undefined) return providerRegistrySnapshot(source);
  return providerRegistryForScope(source, scope);
}

export function providerRegistryForScope(
  source: PlatformObjectProviderRegistrySource,
  scope: PlatformObjectProviderRegistryScope = {},
  access?: PlatformObjectSetAccessRequest
): PlatformObjectProviderRegistryResponse {
  const registry = typeof source === "function" ? source({
    ...scope,
    ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access?.spaceId ? { spaceId: access.spaceId } : {})
  }) : source;
  if (scope.scope === "all" && accessCanUseFullObjectScope(access)) {
    return objectProviderRegistryWithKernel(registry, registry.providers);
  }
  const providers = registry.providers.filter((provider) => objectProviderVisibleForScope(provider.dataSourceId, scope));
  return objectProviderRegistryWithKernel({
    ...registry,
    summary: objectProviderRegistrySummary(providers),
    providers
  }, providers);
}

function objectProviderRegistryWithKernel(
  registry: PlatformObjectProviderRegistryResponse,
  providers: PlatformObjectProviderRegistryResponse["providers"]
): PlatformObjectProviderRegistryResponse {
  const kernel = platformDatasetKernelReadModelFromObjectProviders(providers, {
    generatedAt: registry.generatedAt
  });
  // An empty projection has no lineage. Never carry the wider registry snapshot across a scope change.
  const { kernel: _previousKernel, ...scoped } = registry;
  return {
    ...scoped,
    ...(kernel ? { kernel } : {})
  };
}

function objectProviderVisibleForScope(dataSourceId: string, scope: PlatformObjectProviderRegistryScope): boolean {
  const binding = parseOntologyProjectDatasetDataSourceId(dataSourceId);
  if (!binding) return true;
  if (scope.scope === "global") return false;
  if (!scope.projectId) return false;
  if (binding.projectId !== scope.projectId) return false;
  return !scope.resourceId || binding.resourceId === scope.resourceId;
}

function objectProviderRegistrySummary(
  providers: PlatformObjectProviderRegistryResponse["providers"]
): PlatformObjectProviderRegistryResponse["summary"] {
  const modes: Record<string, number> = {};
  for (const provider of providers) {
    modes[provider.mode] = (modes[provider.mode] ?? 0) + 1;
  }
  return {
    providers: providers.length,
    objectTypes: new Set(providers.map((provider) => provider.objectTypeId)).size,
    dataSources: new Set(providers.map((provider) => provider.dataSourceId)).size,
    links: providers.reduce((sum, provider) => sum + provider.links.length, 0),
    modes
  };
}

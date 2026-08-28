import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformOntologyOverlayRefreshResult,
  PlatformOntologyOverlayStore
} from "../storage/platform_ontology_overlays.js";

import type { PlatformObjectProviderRegistryScope } from "../../core/runtime/platform_runtime_services.js";

export interface PlatformOntologyRegistryProvider {
  registry(scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse;
  refresh?(): Promise<PlatformOntologyOverlayRefreshResult>;
  overlayStatus?(): PlatformOntologyOverlayRefreshResult | undefined;
}

export function createRuntimeOntologyRegistryProvider(
  buildRegistry: (scope?: PlatformObjectProviderRegistryScope) => OntologyRegistryResponse,
  overlays?: PlatformOntologyOverlayStore,
  options: { maxCacheEntries?: number } = {}
): PlatformOntologyRegistryProvider {
  const registryCache = new Map<string, OntologyRegistryResponse>();
  const maxCacheEntries = Math.max(1, Math.min(Math.floor(options.maxCacheEntries ?? 128), 1024));
  let refreshRequest: Promise<PlatformOntologyOverlayRefreshResult> | undefined;

  const registry = (scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse => {
    const cacheKey = ontologyRegistryScopeCacheKey(scope);
    const cached = registryCache.get(cacheKey);
    if (cached) {
      registryCache.delete(cacheKey);
      registryCache.set(cacheKey, cached);
      return cached;
    }
    const next = overlays ? overlays.apply(buildRegistry(scope)) : buildRegistry(scope);
    while (registryCache.size >= maxCacheEntries) {
      const oldestKey = registryCache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      registryCache.delete(oldestKey);
    }
    registryCache.set(cacheKey, next);
    return next;
  };

  return {
    registry,
    ...(overlays
      ? {
          refresh: () => {
            if (!refreshRequest) {
              const started = overlays.refresh().then((result) => {
                registryCache.clear();
                return result;
              });
              const shared = started.finally(() => {
                if (refreshRequest === shared) refreshRequest = undefined;
              });
              refreshRequest = shared;
            }
            return refreshRequest;
          },
          overlayStatus: () => overlays.snapshot()
        }
      : {})
  };
}

function ontologyRegistryScopeCacheKey(scope?: PlatformObjectProviderRegistryScope): string {
  if (!scope) return "default";
  return JSON.stringify(
    Object.entries(scope)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .sort(([left], [right]) => left.localeCompare(right))
  );
}

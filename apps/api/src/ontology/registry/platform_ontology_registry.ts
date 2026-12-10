import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformOntologyOverlayRefreshResult,
  PlatformOntologyOverlayStore
} from "../storage/platform_ontology_overlays.js";

import type { PlatformObjectProviderRegistryScope } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {markOntologyAuthoringRegistry} from "./ontology_authoring_registry.js";
import {applyPublishedOntologyOverlays} from "../storage/platform_ontology_overlays.js";
import type {OntologyCodeDependencySelection} from "./ontology_code_dependencies.js";

export interface PlatformOntologyRegistryProvider {
  registry(scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse;
  registryForAuthoring?(scope?: PlatformObjectProviderRegistryScope): OntologyRegistryResponse;
  readRegistryForAuthoring?(scope?: PlatformObjectProviderRegistryScope): Promise<OntologyRegistryResponse>;
  readRegistry?(scope?: PlatformObjectProviderRegistryScope, options?: { fresh?: boolean }): Promise<OntologyRegistryResponse>;
  registryForCodeDependencies?(selection:OntologyCodeDependencySelection,scope?:PlatformObjectProviderRegistryScope):Promise<OntologyRegistryResponse>;
  withRegistry?<T>(scope: PlatformObjectProviderRegistryScope | undefined, operation: () => Promise<T>): Promise<T>;
  refresh?(tenant?: PlatformTenantScope): Promise<PlatformOntologyOverlayRefreshResult>;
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
    const next = overlays ? overlays.apply(buildRegistry(scope), scope) : buildRegistry(scope);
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
    async registryForCodeDependencies(selection,scope){
      if(overlays){const refreshed=await overlays.refresh();if(!refreshed.ok||!overlays.applyForCodeDependencies)throw Object.assign(new Error("Native Code dependency overlays are unavailable."),{status:503});}
      const base=buildRegistry(scope);
      const result=overlays?overlays.applyForCodeDependencies!(base,selection,scope):applyPublishedOntologyOverlays(base,[],"native-code-dependencies",{ok:true,generatedAt:new Date().toISOString(),overlays:0,errors:[],warnings:[]},scope,{codeSelection:selection});
      if(!result.ok||!result.configuration.validation.ok)throw Object.assign(new Error("Native Code dependency closure is invalid."),{status:503});return result;
    },
    registryForAuthoring: (scope) => {
      const base = buildRegistry(scope);
      if (!base.ok || !base.configuration.validation.ok) throw Object.assign(new Error("Ontology authoring base registry is unavailable."), {status: 503});
      if (overlays?.applyForAuthoring) return markOntologyAuthoringRegistry(overlays.applyForAuthoring(base, scope));
      const result = overlays ? overlays.apply(base, scope) : base;
      if (!result.ok) throw Object.assign(new Error("Ontology authoring registry is unavailable."), {status: 503});
      return markOntologyAuthoringRegistry(result);
    },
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

import type { OntologyOverlayRefreshResult, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectProviderRegistryScope } from "../../core/runtime/platform_runtime_services.js";
import { platformTenantScope, type ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformOntologyRegistryProvider } from "./platform_ontology_registry.js";

interface TenantRegistryEntry {
  provider: PlatformOntologyRegistryProvider;
  ready: boolean;
  active: number;
  refresh?: Promise<OntologyOverlayRefreshResult>;
}

/** No ambient current-tenant state: concurrent reads retain their own bound provider. */
export function createTenantOntologyRegistryProvider(options: {
  defaultTenant: ResolvedPlatformTenantScope;
  defaultProvider: PlatformOntologyRegistryProvider;
  createProvider: (tenant: ResolvedPlatformTenantScope) => PlatformOntologyRegistryProvider;
  maxTenants?: number;
}): PlatformOntologyRegistryProvider {
  const defaultTenant = platformTenantScope(options.defaultTenant);
  const keyOf = (tenant: ResolvedPlatformTenantScope) => JSON.stringify([tenant.organizationId, tenant.spaceId]);
  const defaultKey = keyOf(defaultTenant);
  const defaultEntry: TenantRegistryEntry = { provider: options.defaultProvider, ready: true, active: 0 };
  const entries = new Map<string, TenantRegistryEntry>();
  const configuredLimit = options.maxTenants ?? 32;
  const maxTenants = Number.isFinite(configuredLimit) ? Math.max(1, Math.min(Math.floor(configuredLimit), 256)) : 32;
  const scopeTenant = (scope?: PlatformObjectProviderRegistryScope) => {
    if (scope?.organizationId === undefined && scope?.spaceId === undefined) return defaultTenant;
    if (!scope.organizationId?.trim() || !scope.spaceId?.trim()) throw unavailable("Ontology tenant scope is incomplete.");
    return platformTenantScope(scope);
  };
  const entryFor = (scope: PlatformObjectProviderRegistryScope | undefined, create: boolean): TenantRegistryEntry => {
    const tenant = scopeTenant(scope);
    const key = keyOf(tenant);
    if (key === defaultKey) return defaultEntry;
    const cached = entries.get(key);
    if (cached) {
      entries.delete(key);
      entries.set(key, cached);
      return cached;
    }
    if (!create) throw unavailable("Ontology tenant registry must be prepared before synchronous reads.");
    if (entries.size >= maxTenants) {
      const idle = [...entries].find(([, entry]) => !entry.refresh && entry.active === 0);
      if (!idle) throw unavailable("Ontology tenant registry capacity is busy.");
      entries.delete(idle[0]);
    }
    let provider: PlatformOntologyRegistryProvider;
    try { provider = options.createProvider(tenant); }
    catch { throw unavailable("Ontology tenant registry could not be initialized."); }
    const entry = { provider, ready: false, active: 0 };
    entries.set(key, entry);
    return entry;
  };
  const registryScope = (scope?: PlatformObjectProviderRegistryScope): PlatformObjectProviderRegistryScope | undefined => {
    if (!scope) return undefined;
    return {
      ...scopeTenant(scope),
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      ...(scope.projectId ? { scope: "project" } : scope.scope ? { scope: scope.scope } : {})
    };
  };
  const snapshot = (entry: TenantRegistryEntry, scope?: PlatformObjectProviderRegistryScope) => {
    const result = entry.provider.registry(registryScope(scope));
    if (entry.provider.overlayStatus?.()?.overlays && result.ok === false) {
      throw unavailable("Published ontology definitions are invalid in this scope.");
    }
    return result;
  };
  const refreshEntry = (entry: TenantRegistryEntry): Promise<OntologyOverlayRefreshResult> => {
    if (!entry.refresh) {
      const pending = Promise.resolve().then(async () => {
        const result = await entry.provider.refresh?.() ?? {
          ok: true, generatedAt: new Date().toISOString(), overlays: 0, errors: [], warnings: []
        };
        entry.ready = result.ok && result.errors.length === 0;
        return result;
      }).catch(() => {
        entry.ready = false;
        throw unavailable("Published ontology definitions are unavailable for this tenant.");
      });
      entry.refresh = pending.finally(() => { entry.refresh = undefined; });
    }
    return entry.refresh;
  };
  const prepare = async (entry: TenantRegistryEntry, fresh = false): Promise<OntologyOverlayRefreshResult> => {
    // A refresh already reading the database can predate the caller's publication lock or commit.
    const pending = entry.refresh;
    if (fresh && pending) await pending.catch(() => undefined);
    return refreshEntry(entry);
  };
  const requireReady = (entry: TenantRegistryEntry): void => {
    if (!entry.ready) throw unavailable("Published ontology definitions are unavailable for this tenant.");
  };
  const authoringSnapshot = (entry: TenantRegistryEntry, scope?: PlatformObjectProviderRegistryScope) => {
    if (!entry.ready || entry.provider.overlayStatus?.()?.ok === false) throw unavailable("Ontology authoring registry is unavailable.");
    return entry.provider.registryForAuthoring ? entry.provider.registryForAuthoring(registryScope(scope)) : snapshot(entry, scope);
  };
  return {
    registryForAuthoring(scope) {
      return authoringSnapshot(entryFor(scope, false), scope);
    },
    async readRegistryForAuthoring(scope) {
      const entry = entryFor(scope, true);
      entry.active++;
      try {
        await prepare(entry, true);
        return authoringSnapshot(entry, scope);
      } finally {
        entry.active--;
      }
    },
    registry(scope): OntologyRegistryResponse {
      const entry = entryFor(scope, false);
      if (!entry.ready) throw unavailable("Ontology tenant registry is unavailable.");
      return snapshot(entry, scope);
    },
    async readRegistry(scope, options) {
      const entry = entryFor(scope, true);
      entry.active++;
      try {
        await prepare(entry, options?.fresh);
        requireReady(entry);
        return snapshot(entry, scope);
      } finally {
        entry.active--;
      }
    },
    async registryForCodeDependencies(selection,scope){
      const entry=entryFor(scope,true);entry.active++;
      try{await prepare(entry);requireReady(entry);if(!entry.provider.registryForCodeDependencies)throw unavailable("Native Code dependency reader is unavailable.");return await entry.provider.registryForCodeDependencies(selection,registryScope(scope));}
      finally{entry.active--;}
    },
    async withRegistry(scope, operation) {
      const entry = entryFor(scope, true);
      entry.active++;
      try {
        await prepare(entry);
        requireReady(entry);
        return await operation();
      } finally {
        entry.active--;
      }
    },
    refresh: async (tenant) => {
      const entry = entryFor(tenant, true);
      entry.active++;
      try {
        return await prepare(entry, true);
      } finally {
        entry.active--;
      }
    },
    overlayStatus: () => options.defaultProvider.overlayStatus?.()
  };
}

function unavailable(message: string): Error & { status: number; publicMessage: string } {
  return Object.assign(new Error(message), { status: 503, publicMessage: message });
}

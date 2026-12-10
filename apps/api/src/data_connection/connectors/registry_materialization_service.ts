import { createHash } from "node:crypto";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceInstance
} from "#shared/data-connection";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { encodeProjectResourceCursor } from "../../platform/projects/resources/platform_project_resource_persistence.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  platformDataConnectionConfig,
  type LoadedDataConnectionConfig
} from "../config/config_types.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import {
  projectServiceAccessElevation,
  propagatedProjectAccessElevation
} from "../../platform/projects/access/platform_project_access_elevation.js";
import { scopeDataConnectionRegistry } from "../scope/scope.js";
import { dataConnectionSourceProjectBindings } from "../scope/project_bindings.js";
import {
  applyDataConnectionProjectSourceResources,
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
  DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE
} from "../resources/project_source_resources.js";
import { applyDataConnectionStreamDefinitions } from "../streaming/stream_registry_projection.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import { createDataConnectionRegistryFromConnectors } from "./registry_builder.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformRedisService } from "../../core/redis/platform_redis.js";

export interface DataConnectionConnectorRegistryMaterializer {
  loadFullRegistry(): Promise<DataConnectionRegistryResponse>;
  loadScopedRegistry(filters?: DataConnectionProjectScope): Promise<DataConnectionRegistryResponse>;
  invalidate(): void;
}

export interface DataConnectionConnectorRegistryMaterializerOptions {
  appRoot: string;
  adapters: DataConnectionConnectorAdapter[];
  loadedConfig?: LoadedDataConnectionConfig;
  now?: () => number;
  registryCacheTtlMs?: number;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  projects?: Pick<PlatformProjectService, "getProject">;
  version?: string;
  syncSchedulerEnabled?: boolean;
  credentialVaultEnabled?: boolean;
  /** Cross-replica catalog snapshot and lock coordination. Scoped authorization projections stay node-local. */
  registryCoordination?: Pick<PlatformRedisService, "delete" | "getJson" | "setJson" | "withLock">;
  /** Explicit control-plane ceiling; registry listing is not a bulk data export. */
  scopedRegistryResourceLimit?: number;
  /** Explicit control-plane ceiling for persisted Stream definitions. */
  scopedRegistryStreamDefinitionLimit?: number;
}

const DATA_CONNECTION_SCOPED_REGISTRY_RESOURCE_PAGE_SIZE = 500;
const DATA_CONNECTION_SCOPED_REGISTRY_DEFAULT_RESOURCE_LIMIT = 10_000;
const DATA_CONNECTION_SCOPED_REGISTRY_DEFAULT_STREAM_DEFINITION_LIMIT = 10_000;
const DATA_CONNECTION_SCOPED_REGISTRY_MAX_CONTROL_PLANE_LIMIT = 50_000;
const DATA_CONNECTION_CONNECTOR_CATALOG_SNAPSHOT_TTL_MS = 30_000;
const DATA_CONNECTION_REGISTRY_COORDINATION_LOCK_TTL_MS = 10_000;
const DATA_CONNECTION_REGISTRY_COORDINATION_WAIT_MS = 5_000;
const DATA_CONNECTION_REGISTRY_COORDINATION_POLL_MS = 50;
export const DATA_CONNECTION_REGISTRY_PROJECT_LOOKUP_CONCURRENCY = 4;

class DataConnectionRegistryMaterializationError extends Error {
  constructor(readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "DataConnectionRegistryMaterializationError";
  }
}

export function mapDataConnectionRegistryProjectLookups<T>(
  projectIds: readonly string[],
  lookup: (projectId: string, index: number) => Promise<T>
): Promise<T[]> {
  return mapWithConcurrency(
    projectIds,
    DATA_CONNECTION_REGISTRY_PROJECT_LOOKUP_CONCURRENCY,
    lookup
  );
}

export function createDataConnectionConnectorRegistryMaterializer(
  options: DataConnectionConnectorRegistryMaterializerOptions
): DataConnectionConnectorRegistryMaterializer {
  const now = options.now ?? Date.now;
  const registryCacheTtlMs = Math.max(0, Math.floor(
    options.registryCacheTtlMs ?? DATA_CONNECTION_CONNECTOR_CATALOG_SNAPSHOT_TTL_MS
  ));
  const loadedConfig = options.loadedConfig ?? platformDataConnectionConfig();
  const sharedCacheKey = dataConnectionRegistrySharedCacheKey(options, loadedConfig);
  const sharedLockKey = `${sharedCacheKey}:materialize`;
  let cached: { registry: DataConnectionRegistryResponse; expiresAt: number } | null = null;
  let inFlight: Promise<DataConnectionRegistryResponse> | null = null;
  const scopedInFlight = new Map<string, Promise<DataConnectionRegistryResponse>>();

  const loadFullRegistry = async (): Promise<DataConnectionRegistryResponse> => {
    const currentTime = now();
    if (cached && cached.expiresAt > currentTime) return cached.registry;
    if (inFlight) return inFlight;

    inFlight = loadCoordinatedFullRegistry()
      .then((registry) => {
        cached = {
          registry,
          expiresAt: now() + registryCacheTtlMs
        };
        return registry;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };

  const materializeFullRegistry = (): Promise<DataConnectionRegistryResponse> =>
    createDataConnectionRegistryFromConnectors({
      adapters: options.adapters,
      loadedConfig,
      ...(options.version ? { version: options.version } : {}),
      ...(options.syncSchedulerEnabled !== undefined ? { syncSchedulerEnabled: options.syncSchedulerEnabled } : {}),
      ...(options.credentialVaultEnabled !== undefined ? { credentialVaultEnabled: options.credentialVaultEnabled } : {})
    });

  const loadSharedRegistry = async (): Promise<DataConnectionRegistryResponse | null> => {
    if (!options.registryCoordination || registryCacheTtlMs <= 0) return null;
    try {
      const value = await options.registryCoordination.getJson<unknown>(sharedCacheKey);
      return isDataConnectionRegistryResponse(value) ? value : null;
    } catch {
      return null;
    }
  };

  const loadCoordinatedFullRegistry = async (): Promise<DataConnectionRegistryResponse> => {
    const coordination = options.registryCoordination;
    if (!coordination || registryCacheTtlMs <= 0) return materializeFullRegistry();
    const shared = await loadSharedRegistry();
    if (shared) return shared;

    try {
      return await coordination.withLock(
        sharedLockKey,
        Math.max(DATA_CONNECTION_REGISTRY_COORDINATION_LOCK_TTL_MS, registryCacheTtlMs),
        async () => {
          const current = await loadSharedRegistry();
          if (current) return current;
          const materialized = await materializeFullRegistry().catch((error) => {
            throw new DataConnectionRegistryMaterializationError(error);
          });
          const registry = canonicalRegistryResponse(materialized);
          await coordination.setJson(sharedCacheKey, registry, {
            ttlSeconds: Math.max(1, Math.ceil(registryCacheTtlMs / 1000))
          }).catch(() => undefined);
          return registry;
        }
      );
    } catch (error) {
      if (error instanceof DataConnectionRegistryMaterializationError) throw error.original;
      if (!isRedisLockHeldError(error)) return materializeFullRegistry();
      const deadline = Date.now() + DATA_CONNECTION_REGISTRY_COORDINATION_WAIT_MS;
      while (Date.now() < deadline) {
        await delay(DATA_CONNECTION_REGISTRY_COORDINATION_POLL_MS);
        const current = await loadSharedRegistry();
        if (current) return current;
      }
      return materializeFullRegistry();
    }
  };

  return {
    loadFullRegistry,
    loadScopedRegistry(filters: DataConnectionProjectScope = {}) {
      const key = scopedRegistryFlightKey(filters);
      const current = scopedInFlight.get(key);
      if (current) return current;
      const promise = loadScopedRegistryFresh(filters).finally(() => {
        if (scopedInFlight.get(key) === promise) scopedInFlight.delete(key);
      });
      scopedInFlight.set(key, promise);
      return promise;
    },
    invalidate() {
      cached = null;
      inFlight = null;
      scopedInFlight.clear();
      if (options.registryCoordination) {
        void options.registryCoordination.delete(sharedCacheKey).catch(() => undefined);
      }
    }
  };

  async function loadScopedRegistryFresh(
    filters: DataConnectionProjectScope
  ): Promise<DataConnectionRegistryResponse> {
      const fullRegistry = await loadFullRegistry();
      if (!filters.projectId) {
        const registry = await sanitizeRegistryProjectBindings(fullRegistry, options, filters);
        return scopeDataConnectionRegistry(registry, filters);
      }
      if (!(await scopedProjectExists(options, filters))) {
        return unavailableProjectScopedRegistry(fullRegistry, filters);
      }
      const registry = await sanitizeRegistryProjectBindings(fullRegistry, options, filters);
      if (!options.persistence?.projectResources?.searchResources) {
        return scopeDataConnectionRegistry(registry, filters);
      }
      const [resources, streamDefinitions] = await Promise.all([
        loadScopedProjectSourceResources(options, filters),
        loadScopedProjectStreamDefinitions(options, filters)
      ]);
      const projectedRegistry = applyDataConnectionProjectSourceResources(registry, resources);
      return scopeDataConnectionRegistry(
        applyDataConnectionStreamDefinitions(projectedRegistry, streamDefinitions),
        filters
      );
  }
}

function dataConnectionRegistrySharedCacheKey(
  options: DataConnectionConnectorRegistryMaterializerOptions,
  loadedConfig: LoadedDataConnectionConfig
): string {
  const identity = JSON.stringify({
    version: options.version ?? "default",
    syncSchedulerEnabled: options.syncSchedulerEnabled ?? null,
    credentialVaultEnabled: options.credentialVaultEnabled ?? null,
    config: loadedConfig.config ?? null,
    configErrors: loadedConfig.errors,
    configWarnings: loadedConfig.warnings,
    adapters: options.adapters
      .map((adapter) => ({ manifest: adapter.manifest, sourceIds: adapter.sourceIds ?? [] }))
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))
  });
  const digest = createHash("sha256").update(identity).digest("hex");
  return `data-connection:registry:v3:${digest}`;
}

function isDataConnectionRegistryResponse(value: unknown): value is DataConnectionRegistryResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<DataConnectionRegistryResponse>;
  return Array.isArray(candidate.sourceTypes)
    && Array.isArray(candidate.sources)
    && Array.isArray(candidate.sourceInstances)
    && Array.isArray(candidate.syncs)
    && Array.isArray(candidate.agents)
    && Array.isArray(candidate.webhooks)
    && Array.isArray(candidate.gaps)
    && Array.isArray(candidate.nextActions)
    && Boolean(candidate.governance && typeof candidate.governance === "object");
}

function canonicalRegistryResponse(registry: DataConnectionRegistryResponse): DataConnectionRegistryResponse {
  return JSON.parse(JSON.stringify(registry)) as DataConnectionRegistryResponse;
}

function isRedisLockHeldError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Redis lock is already held:");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scopedRegistryFlightKey(filters: DataConnectionProjectScope): string {
  return JSON.stringify({
    projectId: filters.projectId ?? null,
    resourceId: filters.resourceId ?? null,
    resourceType: filters.resourceType ?? null,
    branchName: filters.branchName ?? null,
    fallbackBranchNames: filters.fallbackBranchNames ?? [],
    actor: filters.actor ?? null,
    actorGroups: filters.actorGroups ?? [],
    organizationId: filters.organizationId ?? null,
    spaceId: filters.spaceId ?? null,
    unrestricted: filters.unrestricted === true,
    sourceAccessMode: filters.sourceAccessMode ?? null
  });
}

async function sanitizeRegistryProjectBindings(
  registry: DataConnectionRegistryResponse,
  options: DataConnectionConnectorRegistryMaterializerOptions,
  scope: DataConnectionProjectScope
): Promise<DataConnectionRegistryResponse> {
  if (!options.projects?.getProject) return registry;
  // Shared catalogues contain configuration candidates only. A tenant's project lifecycle must never be cached globally.
  if (!scope.organizationId || !scope.spaceId) return registry;
  const tenant = platformTenantScope(scope);
  const projectIds = new Set([
    ...registry.sources.flatMap((source) => (source.projectBindings ?? []).map((binding) => binding.projectId)),
    ...registry.sourceInstances.flatMap((instance) => (instance.projectBindings ?? []).map((binding) => binding.projectId))
  ]);
  if (!projectIds.size) return registry;

  const projectEntries = await mapDataConnectionRegistryProjectLookups(
    Array.from(projectIds),
    async (projectId) => {
      try {
        const response = await options.projects!.getProject(projectId, {
          ...tenant,
          ...projectServiceAccessElevation("data-connection-registry", "validate configured project bindings", { projectId })
        });
        return [projectId, Boolean(response.project && response.project.status !== "archived")] as const;
      } catch (error) {
        if ((error as {status?: number}).status === 404) return [projectId, false] as const;
        throw error;
      }
    }
  );
  const activeProjectIds = new Set(projectEntries
    .filter(([, active]) => active)
    .map(([projectId]) => projectId));
  if (activeProjectIds.size === projectIds.size) return registry;
  const unavailableProjectIds = Array.from(projectIds)
    .filter((projectId) => !activeProjectIds.has(projectId))
    .sort();
  return {
    ...registry,
    sources: registry.sources.filter(source => !source.projectBindings?.length || source.projectBindings.some(binding => activeProjectIds.has(binding.projectId)))
      .map((source) => sourceWithActiveProjectBindings(source, activeProjectIds)),
    sourceInstances: registry.sourceInstances.filter(instance => !instance.projectBindings?.length || instance.projectBindings.some(binding => activeProjectIds.has(binding.projectId)))
      .map((instance) => sourceInstanceWithActiveProjectBindings(instance, activeProjectIds)),
    gaps: [
      ...registry.gaps,
      ...unavailableProjectIds.map((projectId) =>
        `Configured Data Connection project binding ${projectId} does not resolve to an active project.`
      )
    ]
  };
}

function sourceWithActiveProjectBindings(
  source: DataConnectionSource,
  activeProjectIds: Set<string>
): DataConnectionSource {
  const projectBindings = (source.projectBindings ?? [])
    .filter((binding) => activeProjectIds.has(binding.projectId));
  if (projectBindings.length) return { ...source, projectBindings };
  const { projectBindings: _projectBindings, ...rest } = source;
  return rest;
}

function sourceInstanceWithActiveProjectBindings(
  instance: DataConnectionSourceInstance,
  activeProjectIds: Set<string>
): DataConnectionSourceInstance {
  const projectBindings = (instance.projectBindings ?? [])
    .filter((binding) => activeProjectIds.has(binding.projectId));
  if (projectBindings.length) return { ...instance, projectBindings };
  const { projectBindings: _projectBindings, ...rest } = instance;
  return rest;
}

async function scopedProjectExists(
  options: DataConnectionConnectorRegistryMaterializerOptions,
  filters: DataConnectionProjectScope
): Promise<boolean> {
  if (!filters.projectId) return true;
  if (options.projects?.getProject) {
    const response = await options.projects.getProject(filters.projectId, {
      ...(filters.actor ? { actor: filters.actor } : {}),
      ...(filters.actorGroups ? { actorGroups: filters.actorGroups } : {}),
      ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
      ...(filters.spaceId ? { spaceId: filters.spaceId } : {}),
      ...propagatedProjectAccessElevation(filters)
    });
    return Boolean(response.project && response.project.status !== "archived");
  }
  const projectResources = options.persistence?.projectResources;
  if (!filters.projectId || !projectResources?.getProject) return true;
  const project = await projectResources.getProject(
    persistenceNamespace(options.storage?.namespace),
    filters.projectId,
    platformTenantScope(filters)
  );
  return Boolean(project && project.status !== "archived");
}

function unavailableProjectScopedRegistry(
  registry: DataConnectionRegistryResponse,
  filters: DataConnectionProjectScope
): DataConnectionRegistryResponse {
  const globalRegistry = scopeDataConnectionRegistry({
    ...registry,
    sources: registry.sources.filter((source) => !dataConnectionSourceProjectBindings(source).length),
    sourceInstances: registry.sourceInstances.filter((instance) => !(instance.projectBindings ?? []).length)
  }, filters);
  return {
    ...globalRegistry,
    gaps: [
      ...globalRegistry.gaps,
      `Data Connection request scoped to unavailable project ${filters.projectId}.`
    ]
  };
}

async function loadScopedProjectSourceResources(
  options: DataConnectionConnectorRegistryMaterializerOptions,
  filters: DataConnectionProjectScope
): Promise<PlatformProjectResourceRecord[]> {
  const projectResources = options.persistence?.projectResources;
  if (!filters.projectId || !projectResources?.searchResources) return [];
  const namespace = persistenceNamespace(options.storage?.namespace);
  const tenant = platformTenantScope(filters);
  const resourceTypes = [
    { resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE },
    { resourceType: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE }
  ];
  const maxResources = boundedRegistryControlPlaneLimit(
    options.scopedRegistryResourceLimit,
    DATA_CONNECTION_SCOPED_REGISTRY_DEFAULT_RESOURCE_LIMIT
  );
  const resources: PlatformProjectResourceRecord[] = [];
  for (const resourceType of resourceTypes) {
    let cursor: string | undefined;
    do {
      const remaining = maxResources - resources.length;
      const pageSize = Math.min(DATA_CONNECTION_SCOPED_REGISTRY_RESOURCE_PAGE_SIZE, Math.max(0, remaining));
      const fetchLimit = pageSize + 1;
      const page = await projectResources.searchResources!(
        namespace,
        {
          projectId: filters.projectId,
          status: "active",
          resourceType: resourceType.resourceType,
          ...(cursor ? { cursor } : {}),
          limit: fetchLimit
        },
        tenant
      );
      if (!remaining && page.length) {
        throw registryControlPlaneLimitError("project resources", maxResources, filters.projectId);
      }
      const pageResources = page.slice(0, pageSize);
      resources.push(...pageResources);
      const lastResource = pageResources[pageResources.length - 1];
      const nextCursor = page.length > pageResources.length && lastResource
        ? encodeProjectResourceCursor(lastResource)
        : undefined;
      if (nextCursor && resources.length >= maxResources) {
        throw registryControlPlaneLimitError("project resources", maxResources, filters.projectId);
      }
      if (!nextCursor) {
        cursor = undefined;
      } else if (nextCursor === cursor) {
        throw new Error("Data Connection scoped registry pagination cursor did not advance");
      } else {
        cursor = nextCursor;
      }
    } while (cursor);
  }
  return resources;
}

async function loadScopedProjectStreamDefinitions(
  options: DataConnectionConnectorRegistryMaterializerOptions,
  filters: DataConnectionProjectScope
) {
  const streamPersistence = options.persistence?.dataConnectionStream;
  if (!filters.projectId || !streamPersistence?.listDefinitions) return [];
  const maxDefinitions = boundedRegistryControlPlaneLimit(
    options.scopedRegistryStreamDefinitionLimit,
    DATA_CONNECTION_SCOPED_REGISTRY_DEFAULT_STREAM_DEFINITION_LIMIT
  );
  const definitions = await streamPersistence.listDefinitions(
    persistenceNamespace(options.storage?.namespace),
    {
      projectId: filters.projectId,
      ...platformTenantScope(filters),
      limit: maxDefinitions + 1
    }
  );
  if (definitions.length > maxDefinitions) {
    throw registryControlPlaneLimitError("Stream definitions", maxDefinitions, filters.projectId);
  }
  return definitions;
}

function boundedRegistryControlPlaneLimit(value: number | undefined, fallback: number): number {
  return Math.max(1, Math.min(
    Number.isFinite(value) ? Math.floor(value as number) : fallback,
    DATA_CONNECTION_SCOPED_REGISTRY_MAX_CONTROL_PLANE_LIMIT
  ));
}

function registryControlPlaneLimitError(kind: string, limit: number, projectId: string): Error {
  const error = new Error(
    `Data Connection scoped registry exceeded the ${kind} control-plane limit of ${limit} for project ${projectId}; use a narrower resource lookup or a paged listing endpoint.`
  );
  (error as { status?: number }).status = 413;
  return error;
}

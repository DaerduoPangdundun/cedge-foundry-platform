import type { ModelStudioModelRecord, ModelStudioTrainingJobRecord } from "#shared";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace, rethrowConfiguredPersistenceError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  platformTenantScope,
  type PlatformTenantScope,
  type ResolvedPlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import type {
  PlatformModelStudioCursor,
  PlatformModelStudioPersistence,
  PlatformModelStudioPersistenceFilters
} from "./platform_model_studio_persistence.js";
import { PlatformModelStudioError } from "./platform_model_studio_errors.js";

export interface PlatformModelStudioStore {
  listModels(scope?: PlatformModelStudioPersistenceFilters, bounds?: {maxItems: number}): Promise<ModelStudioModelRecord[]>;
  listTrainingJobs(scope?: PlatformModelStudioPersistenceFilters): Promise<ModelStudioTrainingJobRecord[]>;
  saveModel(model: ModelStudioModelRecord, scope?: PlatformModelStudioPersistenceFilters, additionalOperations?: readonly PlatformPersistenceWriteOperation[]): Promise<void>;
  saveTrainingJob(job: ModelStudioTrainingJobRecord, scope?: PlatformModelStudioPersistenceFilters, additionalOperations?: readonly PlatformPersistenceWriteOperation[]): Promise<void>;
}

export interface InMemoryModelStudioStoreOptions {
  models?: ModelStudioModelRecord[];
  trainingJobs?: ModelStudioTrainingJobRecord[];
  maxTrainingJobs?: number;
}

export interface PersistentModelStudioStoreOptions extends InMemoryModelStudioStoreOptions {
  storage?: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
}

export function createInMemoryModelStudioStore(options: InMemoryModelStudioStoreOptions = {}): PlatformModelStudioStore {
  const maxTrainingJobs = options.maxTrainingJobs ?? 50;
  let models = (options.models ?? []).map((model) => ({ model, tenant: defaultTenantScope() }));
  let trainingJobs = (options.trainingJobs ?? [])
    .slice(0, maxTrainingJobs)
    .map((job) => ({ job, tenant: defaultTenantScope() }));
  return {
    listModels: async (scope, bounds) => {
      const tenant = platformTenantScope(scope);
      return boundedModels(models.filter((item) => tenantMatches(item.tenant, tenant) && (!bounds || matchesModelScope(item.model, scope))).map((item) => item.model), bounds?.maxItems);
    },
    listTrainingJobs: async (scope) => {
      const tenant = platformTenantScope(scope);
      return trainingJobs.filter((item) => tenantMatches(item.tenant, tenant)).map((item) => item.job);
    },
    saveModel: async (model, scope, additionalOperations = []) => {
      if (additionalOperations.length) throw new Error("in-memory Model Studio store cannot commit external operations atomically");
      const tenant = platformTenantScope(scope);
      models = [
        { model, tenant },
        ...models.filter((item) => !(item.model.modelId === model.modelId && tenantMatches(item.tenant, tenant)))
      ];
    },
    saveTrainingJob: async (job, scope, additionalOperations = []) => {
      if (additionalOperations.length) throw new Error("in-memory Model Studio store cannot commit external operations atomically");
      const tenant = platformTenantScope(scope);
      trainingJobs = [
        { job, tenant },
        ...trainingJobs.filter((item) => !(item.job.jobId === job.jobId && tenantMatches(item.tenant, tenant)))
      ].slice(0, maxTrainingJobs);
    }
  };
}

export function createPersistentModelStudioStore(options: PersistentModelStudioStoreOptions): PlatformModelStudioStore {
  const namespace = persistenceNamespace(options.storage?.namespace);
  const seedModels = options.models ?? [];
  const seedTrainingJobs = options.trainingJobs ?? [];
  const maxTrainingJobs = options.maxTrainingJobs ?? 50;
  const persistence = modelStudioPersistence(options.persistence);

  return {
    listModels: async (scope, bounds) => {
      const tenant = platformTenantScope(scope);
      try {
        const records = await listAllModelStudioModels(persistence, namespace, scope, bounds?.maxItems);
        return boundedModels(uniqueModels([...records, ...seedModelsForTenant(seedModels, tenant).filter(model => !bounds || matchesModelScope(model, scope))]), bounds?.maxItems);
      } catch (error) {
        if (error instanceof PlatformModelStudioError) throw error;
        rethrowConfiguredPersistenceError(options.persistence, error, "List Model Studio models");
        return boundedModels(seedModelsForTenant(seedModels, tenant).filter(model => !bounds || matchesModelScope(model, scope)), bounds?.maxItems);
      }
    },
    listTrainingJobs: async (scope) => {
      const tenant = platformTenantScope(scope);
      try {
        const records = await listAllModelStudioTrainingJobs(
          persistence,
          namespace,
          scope,
          maxTrainingJobs + seedTrainingJobs.length
        );
        return uniqueTrainingJobs([...records, ...seedTrainingJobsForTenant(seedTrainingJobs, tenant)])
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
          .slice(0, maxTrainingJobs);
      } catch (error) {
        rethrowConfiguredPersistenceError(options.persistence, error, "List Model Studio training jobs");
        return seedTrainingJobsForTenant(seedTrainingJobs, tenant);
      }
    },
    saveTrainingJob: async (job, scope, additionalOperations = []) => {
      const tenant = platformTenantScope(scope);
      await options.persistence.writeBatch([
        {
          kind: "model-studio.training-job.upsert",
          namespace,
          trainingJob: job,
          ...tenant
        },
        {
          kind: "event.append",
          event: {
            namespace,
            area: "model-studio",
            eventType: "model-studio.training-job.saved",
            recordId: job.jobId,
            ...tenant,
            payload: {
              jobId: job.jobId,
              name: job.name,
              status: job.status,
              projectId: job.projectBinding?.projectId,
              resourceId: job.projectBinding?.resourceId,
              resourceType: job.projectBinding?.resourceType,
              updatedAt: job.updatedAt
            }
          }
        },
        ...additionalOperations
      ]);
    },
    saveModel: async (model, scope, additionalOperations = []) => {
      const tenant = platformTenantScope(scope);
      await options.persistence.writeBatch([
        {
          kind: "model-studio.model.upsert",
          namespace,
          model,
          ...tenant
        },
        {
          kind: "event.append",
          event: {
            namespace,
            area: "model-studio",
            eventType: "model-studio.model.saved",
            recordId: model.modelId,
            ...tenant,
            payload: {
              modelId: model.modelId,
              name: model.name,
              status: model.status,
              projectId: model.projectBinding?.projectId,
              resourceId: model.projectBinding?.resourceId,
              resourceType: model.projectBinding?.resourceType,
              latestVersionId: model.latestVersionId,
              updatedAt: model.updatedAt
            }
          }
        },
        ...additionalOperations
      ]);
    }
  };
}

async function listAllModelStudioModels(
  persistence: PlatformModelStudioPersistence,
  namespace: string,
  scope: PlatformModelStudioPersistenceFilters | undefined,
  maxItems?: number
): Promise<ModelStudioModelRecord[]> {
  boundedModels([], maxItems);
  const models: ModelStudioModelRecord[] = [];
  const seenModels = new Set<string>();
  let cursor: PlatformModelStudioCursor | undefined;
  const seenCursors = new Set<string>();
  do {
    const page = await persistence.listModelsPage(namespace, {
      ...scope,
      limit: maxItems === undefined ? 500 : Math.min(500, maxItems - models.length + 1),
      ...(cursor ? { cursor } : {})
    });
    for (const model of page.models) {
      if (seenModels.has(model.modelId)) continue;
      seenModels.add(model.modelId);
      models.push(model);
      boundedModels(models, maxItems);
    }
    cursor = nextModelStudioPaginationCursor(
      page.nextCursor,
      seenCursors,
      "model catalog"
    );
  } while (cursor);
  return models;
}

function matchesModelScope(model: ModelStudioModelRecord, scope?: PlatformModelStudioPersistenceFilters) {
  return !scope?.projectId || Boolean(model.projectBinding && model.projectBinding.projectId === scope.projectId
    && (!scope.resourceId || model.projectBinding.resourceId === scope.resourceId)
    && (!scope.resourceType || model.projectBinding.resourceType === scope.resourceType));
}
function boundedModels(models: ModelStudioModelRecord[], maxItems?: number): ModelStudioModelRecord[] {
  if (maxItems !== undefined && (!Number.isSafeInteger(maxItems) || maxItems < 1)) throw new PlatformModelStudioError("Invalid stored-model snapshot bound", 503);
  if (maxItems !== undefined && models.length > maxItems) throw new PlatformModelStudioError("Stored-model catalog exceeds the snapshot budget; select a model resource", 413);
  return models;
}

async function listAllModelStudioTrainingJobs(
  persistence: PlatformModelStudioPersistence,
  namespace: string,
  scope: PlatformModelStudioPersistenceFilters | undefined,
  maxItems: number
): Promise<ModelStudioTrainingJobRecord[]> {
  const trainingJobs: ModelStudioTrainingJobRecord[] = [];
  const seenTrainingJobs = new Set<string>();
  let cursor: PlatformModelStudioCursor | undefined;
  const seenCursors = new Set<string>();
  do {
    const remaining = maxItems - trainingJobs.length;
    if (remaining <= 0) break;
    const page = await persistence.listTrainingJobsPage(namespace, {
      ...scope,
      limit: Math.min(500, remaining),
      ...(cursor ? { cursor } : {})
    });
    for (const job of page.trainingJobs) {
      if (seenTrainingJobs.has(job.jobId)) continue;
      seenTrainingJobs.add(job.jobId);
      trainingJobs.push(job);
      if (trainingJobs.length >= maxItems) break;
    }
    cursor = nextModelStudioPaginationCursor(
      page.nextCursor,
      seenCursors,
      "training job catalog"
    );
  } while (cursor);
  return trainingJobs;
}

function nextModelStudioPaginationCursor(
  nextCursor: PlatformModelStudioCursor | undefined,
  seenCursors: Set<string>,
  subject: string
): PlatformModelStudioCursor | undefined {
  if (!nextCursor) return undefined;
  const cursorKey = `${nextCursor.updatedAt}\0${nextCursor.id}`;
  if (seenCursors.has(cursorKey)) {
    throw new Error(`Model Studio ${subject} pagination cursor did not advance`);
  }
  seenCursors.add(cursorKey);
  return nextCursor;
}

function modelStudioPersistence(persistence: PlatformPersistenceService): PlatformModelStudioPersistence {
  if (!persistence.modelStudio) {
    throw new Error("PostgreSQL dedicated Model Studio persistence is required");
  }
  return persistence.modelStudio;
}

function defaultTenantScope(): ResolvedPlatformTenantScope {
  return {
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    spaceId: DEFAULT_PLATFORM_SPACE_ID
  };
}

function isDefaultTenant(tenant: ResolvedPlatformTenantScope): boolean {
  return tenant.organizationId === DEFAULT_PLATFORM_ORGANIZATION_ID && tenant.spaceId === DEFAULT_PLATFORM_SPACE_ID;
}

function tenantMatches(left: ResolvedPlatformTenantScope, right: ResolvedPlatformTenantScope): boolean {
  return left.organizationId === right.organizationId && left.spaceId === right.spaceId;
}

function seedModelsForTenant(models: ModelStudioModelRecord[], tenant: ResolvedPlatformTenantScope): ModelStudioModelRecord[] {
  return isDefaultTenant(tenant) ? [...models] : [];
}

function seedTrainingJobsForTenant(jobs: ModelStudioTrainingJobRecord[], tenant: ResolvedPlatformTenantScope): ModelStudioTrainingJobRecord[] {
  return isDefaultTenant(tenant) ? [...jobs] : [];
}

function uniqueModels(models: ModelStudioModelRecord[]): ModelStudioModelRecord[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (seen.has(model.modelId)) return false;
    seen.add(model.modelId);
    return true;
  });
}

function uniqueTrainingJobs(trainingJobs: ModelStudioTrainingJobRecord[]): ModelStudioTrainingJobRecord[] {
  const seen = new Set<string>();
  return trainingJobs.filter((job) => {
    if (seen.has(job.jobId)) return false;
    seen.add(job.jobId);
    return true;
  });
}

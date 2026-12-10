import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {ResourceManagementProjectionRequest, ResourceManagementProjectProjection} from "./resource_management_projection_contract.js";
import {readResourceManagementProjectProjection, readResourceManagementProjectQueueProjection} from "./resource_management_project_projection.js";
import { randomUUID } from "node:crypto";
import type {
  ResourceManagementAnomalyDetectionSummary,
  ResourceManagementAnomalyDetectorRecord,
  ResourceManagementAnomalyDetectorUpsertRequest,
  ResourceManagementAipUsageRecord,
  ResourceManagementAipUsageRecordRequest,
  ResourceManagementAipUsageSummary,
  ResourceManagementBudgetRecord,
  ResourceManagementBudgetSummary,
  ResourceManagementBudgetUpsertRequest,
  ResourceManagementProjectQueueSummary,
  ResourceManagementResourceQueueRecord,
  ResourceManagementResourceQueueSummary,
  ResourceManagementResourceQueueType,
  ResourceManagementResourceQueueUpsertRequest,
  ResourceManagementSummaryResponse,
  ResourceManagementUsageCostSummary,
  ResourceManagementUsageMetricKind,
  ResourceManagementUsageRecord,
  ResourceManagementUsageRecordRequest
} from "#shared/resource-management";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import type { PlatformResourceManagementPersistence, PlatformResourceManagementQueueQuery } from "./platform_resource_management_persistence.js";
import { resourceQueueBoundToProject, resourceQueuePriorityBranchesSchema } from "./resource_management_queue_bindings.js";
import type {
  ResourceManagementSummarySnapshot,
  ResourceManagementSummarySnapshotCompactionOptions,
  ResourceManagementSummarySnapshotCompactionResult
} from "./platform_resource_management_persistence.js";

export interface ResourceManagementAipUsageQuery extends PlatformTenantScope {
  limit?: number;
  modelId?: string;
  projectId?: string;
  resourceId?: string;
  userId?: string;
}

export interface ResourceManagementUsageQuery extends PlatformTenantScope {
  limit?: number;
  metric?: ResourceManagementUsageMetricKind;
  projectId?: string;
  resourceId?: string;
  usageAccountId?: string;
}

export interface ResourceManagementBudgetQuery extends PlatformTenantScope {projectId?: string; limit?: number;}

export interface ResourceManagementAnomalyDetectorQuery extends PlatformTenantScope {}

export type ResourceManagementQueueQuery = PlatformResourceManagementQueueQuery;

export interface PlatformResourceManagementService {
  readProjectProjection?(request: ResourceManagementProjectionRequest): Promise<ResourceManagementProjectProjection>;
  readProjectQueueProjection?(request: ResourceManagementProjectionRequest): Promise<ResourceManagementProjectQueueSummary>;
  listAipUsage(query?: ResourceManagementAipUsageQuery): Promise<ResourceManagementAipUsageSummary>;
  recordAipUsage(
    request: ResourceManagementAipUsageRecordRequest,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementAipUsageRecord>;
  listUsageCost(query?: ResourceManagementUsageQuery): Promise<ResourceManagementUsageCostSummary>;
  recordUsage(
    request: ResourceManagementUsageRecordRequest,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementUsageRecord>;
  listBudgets(query?: ResourceManagementBudgetQuery): Promise<ResourceManagementBudgetSummary>;
  upsertBudget(
    request: ResourceManagementBudgetUpsertRequest,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementBudgetRecord>;
  listAnomalyDetectors(
    query?: ResourceManagementAnomalyDetectorQuery
  ): Promise<ResourceManagementAnomalyDetectionSummary>;
  upsertAnomalyDetector(
    request: ResourceManagementAnomalyDetectorUpsertRequest,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementAnomalyDetectorRecord>;
  listResourceQueues(query?: ResourceManagementQueueQuery): Promise<ResourceManagementResourceQueueSummary>;
  upsertResourceQueue(
    request: ResourceManagementResourceQueueUpsertRequest,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementResourceQueueRecord>;
  latestSummarySnapshot?(tenantScope?: PlatformTenantScope): Promise<ResourceManagementSummarySnapshot | null>;
  replaceSummarySnapshot?(
    summary: ResourceManagementSummaryResponse,
    actor?: string,
    tenantScope?: PlatformTenantScope
  ): Promise<ResourceManagementSummarySnapshot>;
  compactSummarySnapshots?(
    options?: ResourceManagementSummarySnapshotCompactionOptions
  ): Promise<ResourceManagementSummarySnapshotCompactionResult>;
}

interface PlatformResourceManagementServiceOptions {
  projects?: () => PlatformProjectService | undefined;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
}

export function createPlatformResourceManagementService(
  options: PlatformResourceManagementServiceOptions = {}
): PlatformResourceManagementService {
  const namespace = persistenceNamespace(options.storage?.namespace);
  const persistence = resourceManagementPersistence(options.persistence);
  const memoryUsage = new Map<string, ResourceManagementAipUsageRecord>();
  const memoryUsageCost = new Map<string, ResourceManagementUsageRecord>();
  const memoryBudgets = new Map<string, ResourceManagementBudgetRecord>();
  const memoryAnomalyDetectors = new Map<string, ResourceManagementAnomalyDetectorRecord>();
  const memoryQueues = new Map<string, ResourceManagementResourceQueueRecord>();
  const memorySummarySnapshots = new Map<string, ResourceManagementSummarySnapshot[]>();

  return {
    readProjectProjection: request => readResourceManagementProjectProjection(options.projects?.(), request, async () => ({
      aipUsage: (await readAipUsageRecords(persistence, options.persistence, namespace, memoryUsage, {...platformTenantScope(request), projectId: request.projectId, limit: 500})).filter(row => row.projectId === request.projectId).slice(0, 500),
      usage: (await readUsageRecords(persistence, options.persistence, namespace, memoryUsageCost, {...platformTenantScope(request), projectId: request.projectId, limit: 500})).filter(row => row.projectId === request.projectId).slice(0, 500),
      budgets: await readBudgets(persistence, options.persistence, namespace, memoryBudgets, {...platformTenantScope(request), projectId: request.projectId, limit: 500}),
      queues: await readResourceQueues(persistence, options.persistence, namespace, memoryQueues, {...platformTenantScope(request), projectId: request.projectId, limit: 500})
    })),
    readProjectQueueProjection: request => readResourceManagementProjectQueueProjection(options.projects?.(), request,
      limit => readResourceQueues(persistence, options.persistence, namespace, memoryQueues, {
        ...platformTenantScope(request), projectId: request.projectId, includeDefaults: true, limit
      })),
    listAipUsage: async (query = {}) => {
      const records = await readAipUsageRecords(persistence, options.persistence, namespace, memoryUsage, query);
      return aipUsageSummary(filterAipUsageRecords(records, query), query.limit ?? 500);
    },
    recordAipUsage: async (request, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const record = normalizeAipUsageRecord(request);
      if (persistence) {
        try {
          await persistence.upsertAipUsage(namespace, record, { tenant, actor });
        } catch (error) {
          rethrowConfiguredPersistenceError(options.persistence, error, "Persist Resource Management AIP usage");
          throw error;
        }
      } else {
        memoryUsage.set(memoryKey(tenant, record.usageId), record);
      }
      return record;
    },
    listUsageCost: async (query = {}) => {
      const records = await readUsageRecords(persistence, options.persistence, namespace, memoryUsageCost, query);
      return usageCostSummary(filterUsageRecords(records, query), query.limit ?? 500);
    },
    recordUsage: async (request, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const record = normalizeUsageRecord(request);
      if (persistence) {
        try {
          await persistence.upsertUsageRecord(namespace, record, { tenant, actor });
        } catch (error) {
          rethrowConfiguredPersistenceError(options.persistence, error, "Persist Resource Management usage");
          throw error;
        }
      } else {
        memoryUsageCost.set(memoryKey(tenant, record.usageId), record);
      }
      return record;
    },
    listBudgets: async (query = {}) => {
      const [budgetRecords, usageRecords] = await Promise.all([
        readBudgets(persistence, options.persistence, namespace, memoryBudgets, query),
        readUsageRecords(persistence, options.persistence, namespace, memoryUsageCost, query)
      ]);
      return budgetSummary(hydrateBudgets(budgetRecords, usageRecords));
    },
    upsertBudget: async (request, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const usageRecords = await readUsageRecords(persistence, options.persistence, namespace, memoryUsageCost, tenant);
      const budget = hydrateBudget(normalizeBudget(request, actor), usageRecords);
      if (persistence) {
        try {
          await persistence.upsertBudget(namespace, budget, { tenant, actor });
        } catch (error) {
          rethrowConfiguredPersistenceError(options.persistence, error, "Persist Resource Management budget");
          throw error;
        }
      } else {
        memoryBudgets.set(memoryKey(tenant, budget.budgetId), budget);
      }
      return budget;
    },
    listAnomalyDetectors: async (query = {}) => {
      const detectors = await readAnomalyDetectors(persistence, options.persistence, namespace, memoryAnomalyDetectors, query);
      return anomalyDetectionSummary(detectors);
    },
    upsertAnomalyDetector: async (request, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const detector = normalizeAnomalyDetector(request, actor);
      if (persistence) {
        try {
          await persistence.upsertAnomalyDetector(namespace, detector, { tenant, actor });
        } catch (error) {
          rethrowConfiguredPersistenceError(options.persistence, error, "Persist Resource Management anomaly detector");
          throw error;
        }
      } else {
        memoryAnomalyDetectors.set(memoryKey(tenant, detector.detectorId), detector);
      }
      return detector;
    },
    listResourceQueues: async (query = {}) => {
      const queues = await readResourceQueues(persistence, options.persistence, namespace, memoryQueues, query);
      return {
        status: "connected",
        queues: queues.sort((left, right) => Number(right.defaultQueue) - Number(left.defaultQueue) || left.name.localeCompare(right.name))
      };
    },
    upsertResourceQueue: async (request, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const queue = normalizeResourceQueue(request, actor);
      if (persistence) {
        try {
          await persistence.upsertResourceQueue(namespace, queue, { tenant, actor });
        } catch (error) {
          rethrowConfiguredPersistenceError(options.persistence, error, "Persist Resource Management resource queue");
          throw error;
        }
      } else {
        memoryQueues.set(memoryKey(tenant, queue.queueId), queue);
      }
      return queue;
    },
    latestSummarySnapshot: async (tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      if (persistence?.getLatestSummarySnapshot) {
        return persistence.getLatestSummarySnapshot(namespace, tenant);
      }
      const snapshots = memorySummarySnapshots.get(memorySummaryKey(tenant)) ?? [];
      return snapshots.find((snapshot) => snapshot.snapshotId === latestMemorySummarySnapshotId(snapshots)) ?? null;
    },
    replaceSummarySnapshot: async (summary, actor, tenantScope = {}) => {
      const tenant = platformTenantScope(tenantScope);
      const snapshot = resourceManagementSummarySnapshot(summary);
      if (persistence?.replaceSummarySnapshot) {
        await persistence.replaceSummarySnapshot(namespace, snapshot, { tenant, actor });
        return snapshot;
      }
      const key = memorySummaryKey(tenant);
      const snapshots = [
        snapshot,
        ...(memorySummarySnapshots.get(key) ?? []).filter((candidate) => candidate.snapshotId !== snapshot.snapshotId)
      ].sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.snapshotId.localeCompare(left.snapshotId));
      memorySummarySnapshots.set(key, snapshots);
      return snapshot;
    },
    compactSummarySnapshots: async (compactOptions = {}) => {
      const tenant = platformTenantScope(compactOptions);
      if (persistence?.compactSummarySnapshots) {
        return persistence.compactSummarySnapshots(namespace, { ...compactOptions, ...tenant });
      }
      const retainedSnapshots = boundedSummarySnapshotRetention(compactOptions.retainSnapshots);
      const limit = boundedSummarySnapshotLimit(compactOptions.limit);
      const key = memorySummaryKey(tenant);
      const snapshots = memorySummarySnapshots.get(key) ?? [];
      const [latest, ...stale] = snapshots;
      const removed = stale.slice(retainedSnapshots, retainedSnapshots + limit);
      if (removed.length) {
        const removeIds = new Set(removed.map((snapshot) => snapshot.snapshotId));
        memorySummarySnapshots.set(key, snapshots.filter((snapshot) => !removeIds.has(snapshot.snapshotId)));
      }
      return {
        latestSnapshotId: latest?.snapshotId,
        retainedSnapshots,
        staleSnapshotIds: removed.map((snapshot) => snapshot.snapshotId),
        snapshotRowsDeleted: removed.length
      };
    }
  };
}

function resourceManagementPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformResourceManagementPersistence | undefined {
  if (!persistence) return undefined;
  if (!persistence.resourceManagement) {
    throw new ResourceManagementServiceError("Resource Management persistence extension is required", 503);
  }
  return persistence.resourceManagement;
}

function resourceManagementSummarySnapshot(summary: ResourceManagementSummaryResponse): ResourceManagementSummarySnapshot {
  const suffix = randomUUID().slice(0, 8);
  return {
    snapshotId: `resource-summary:${summary.generatedAt}:${suffix}`,
    generatedAt: summary.generatedAt,
    projectCount: summary.inventory.projects,
    resourceCount: summary.inventory.resources,
    summary
  };
}

function memorySummaryKey(tenant: ReturnType<typeof platformTenantScope>): string {
  return `${tenant.organizationId}\0${tenant.spaceId}`;
}

function latestMemorySummarySnapshotId(snapshots: ResourceManagementSummarySnapshot[]): string | undefined {
  return snapshots[0]?.snapshotId;
}

function boundedSummarySnapshotRetention(value: number | undefined): number {
  return boundedSummaryInteger(value, 3, 1, 100);
}

function boundedSummarySnapshotLimit(value: number | undefined): number {
  return boundedSummaryInteger(value, 5, 1, 100);
}

function boundedSummaryInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

async function readAipUsageRecords(
  persistence: PlatformResourceManagementPersistence | undefined,
  configuredPersistence: PlatformPersistenceService | undefined,
  namespace: string,
  memoryUsage: Map<string, ResourceManagementAipUsageRecord>,
  query: ResourceManagementAipUsageQuery
): Promise<ResourceManagementAipUsageRecord[]> {
  if (!persistence) return memoryTenantValues(memoryUsage, query);
  try {
    return await persistence.listAipUsage(namespace, query);
  } catch (error) {
    rethrowConfiguredPersistenceError(configuredPersistence, error, "Read Resource Management AIP usage");
    throw error;
  }
}

async function readUsageRecords(
  persistence: PlatformResourceManagementPersistence | undefined,
  configuredPersistence: PlatformPersistenceService | undefined,
  namespace: string,
  memoryUsageCost: Map<string, ResourceManagementUsageRecord>,
  query: ResourceManagementUsageQuery | PlatformTenantScope
): Promise<ResourceManagementUsageRecord[]> {
  if (!persistence) return memoryTenantValues(memoryUsageCost, query);
  try {
    return await persistence.listUsageRecords(namespace, query);
  } catch (error) {
    rethrowConfiguredPersistenceError(configuredPersistence, error, "Read Resource Management usage");
    throw error;
  }
}

async function readBudgets(
  persistence: PlatformResourceManagementPersistence | undefined,
  configuredPersistence: PlatformPersistenceService | undefined,
  namespace: string,
  memoryBudgets: Map<string, ResourceManagementBudgetRecord>,
  query: ResourceManagementBudgetQuery
): Promise<ResourceManagementBudgetRecord[]> {
  if (!persistence) return memoryTenantValues(memoryBudgets, query).filter(row => !query.projectId || row.scope.kind === "project" && row.scope.id === query.projectId).slice(0, query.limit ?? Number.MAX_SAFE_INTEGER);
  const tenant = platformTenantScope(query);
  try {
    return await persistence.listBudgets(namespace, {...query, ...tenant});
  } catch (error) {
    rethrowConfiguredPersistenceError(configuredPersistence, error, "Read Resource Management budgets");
    throw error;
  }
}

async function readAnomalyDetectors(
  persistence: PlatformResourceManagementPersistence | undefined,
  configuredPersistence: PlatformPersistenceService | undefined,
  namespace: string,
  memoryAnomalyDetectors: Map<string, ResourceManagementAnomalyDetectorRecord>,
  query: ResourceManagementAnomalyDetectorQuery
): Promise<ResourceManagementAnomalyDetectorRecord[]> {
  if (!persistence) return memoryTenantValues(memoryAnomalyDetectors, query);
  const tenant = platformTenantScope(query);
  try {
    return await persistence.listAnomalyDetectors(namespace, tenant);
  } catch (error) {
    rethrowConfiguredPersistenceError(configuredPersistence, error, "Read Resource Management anomaly detectors");
    throw error;
  }
}

async function readResourceQueues(
  persistence: PlatformResourceManagementPersistence | undefined,
  configuredPersistence: PlatformPersistenceService | undefined,
  namespace: string,
  memoryQueues: Map<string, ResourceManagementResourceQueueRecord>,
  query: ResourceManagementQueueQuery
): Promise<ResourceManagementResourceQueueRecord[]> {
  if (!persistence) {
    const { projectId, includeDefaults } = query;
    return memoryTenantValues(memoryQueues, query)
      .filter((queue) => !projectId || resourceQueueBoundToProject(queue, projectId) || (includeDefaults && queue.defaultQueue))
      .slice(0, query.limit ?? Number.MAX_SAFE_INTEGER);
  }
  const tenant = platformTenantScope(query);
  try {
    return await persistence.listResourceQueues(namespace, {...query, ...tenant});
  } catch (error) {
    rethrowConfiguredPersistenceError(configuredPersistence, error, "Read Resource Management resource queues");
    throw error;
  }
}

function normalizeAipUsageRecord(request: ResourceManagementAipUsageRecordRequest): ResourceManagementAipUsageRecord {
  const recordedAt = optionalIso(request.recordedAt) ?? new Date().toISOString();
  const promptTokens = nonNegativeInteger(request.promptTokens, "promptTokens", 0);
  const completionTokens = nonNegativeInteger(request.completionTokens, "completionTokens", 0);
  const totalTokens = nonNegativeInteger(request.totalTokens, "totalTokens", promptTokens + completionTokens);
  return {
    usageId: optionalText(request.usageId) ?? `aip-usage-${randomUUID()}`,
    recordedAt,
    projectId: requiredText(request.projectId, "projectId"),
    ...(optionalText(request.resourceId) ? { resourceId: optionalText(request.resourceId) } : {}),
    ...(optionalText(request.resourceType) ? { resourceType: optionalText(request.resourceType) } : {}),
    ...(optionalText(request.userId) ? { userId: optionalText(request.userId) } : {}),
    modelId: requiredText(request.modelId, "modelId"),
    ...(optionalText(request.model) ? { model: optionalText(request.model) } : {}),
    ...(optionalText(request.provider) ? { provider: optionalText(request.provider) } : {}),
    requestCount: nonNegativeInteger(request.requestCount, "requestCount", 1),
    promptTokens,
    completionTokens,
    totalTokens,
    rateLimitHits: nonNegativeInteger(request.rateLimitHits, "rateLimitHits", 0)
  };
}

function normalizeUsageRecord(request: ResourceManagementUsageRecordRequest): ResourceManagementUsageRecord {
  const recordedAt = optionalIso(request.recordedAt, "recordedAt") ?? new Date().toISOString();
  const finishedAt = optionalIso(request.finishedAt, "finishedAt");
  const usageDate = optionalDate(request.usageDate, "usageDate") ?? utcDate(finishedAt ?? recordedAt);
  const metric = usageMetric(request.metric);
  return {
    usageId: optionalText(request.usageId) ?? `usage-${randomUUID()}`,
    recordedAt,
    usageDate,
    metric,
    quantity: nonNegativeNumber(request.quantity, "quantity", undefined),
    unit: optionalText(request.unit) ?? defaultUnitForMetric(metric),
    ...(optionalText(request.projectId) ? { projectId: optionalText(request.projectId) } : {}),
    ...(optionalText(request.resourceId) ? { resourceId: optionalText(request.resourceId) } : {}),
    ...(optionalText(request.resourceType) ? { resourceType: optionalText(request.resourceType) } : {}),
    ...(optionalText(request.usageAccountId) ? { usageAccountId: optionalText(request.usageAccountId) } : {}),
    ...(optionalText(request.ontologyId) ? { ontologyId: optionalText(request.ontologyId) } : {}),
    ...(optionalText(request.sourceId) ? { sourceId: optionalText(request.sourceId) } : {}),
    ...(optionalText(request.userId) ? { userId: optionalText(request.userId) } : {}),
    ...(request.costUsd === undefined || request.costUsd === null
      ? {}
      : { costUsd: nonNegativeNumber(request.costUsd, "costUsd", 0) }),
    ...(optionalText(request.billingCategory) ? { billingCategory: optionalText(request.billingCategory) } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(optionalText(request.description) ? { description: optionalText(request.description) } : {})
  };
}

function normalizeBudget(
  request: ResourceManagementBudgetUpsertRequest,
  actor?: string
): ResourceManagementBudgetRecord {
  const periodStart = optionalDate(request.periodStart, "periodStart");
  if (!periodStart) throw new ResourceManagementServiceError("periodStart is required", 400);
  const periodEnd = optionalDate(request.periodEnd, "periodEnd");
  const amount = nonNegativeNumber(request.amount, "amount", undefined);
  return {
    budgetId: optionalText(request.budgetId) ?? slugId(request.name),
    name: requiredText(request.name, "name"),
    scope: budgetScope(request.scope),
    frequency: budgetFrequency(request.frequency),
    periodStart,
    ...(periodEnd ? { periodEnd } : {}),
    amount,
    currency: optionalText(request.currency) ?? "USD",
    thresholds: normalizeBudgetThresholds(request.thresholds),
    subscribers: uniqueTexts(request.subscribers),
    currentSpend: 0,
    usageRatio: 0,
    status: "ok",
    ...(optionalText(request.description) ? { description: optionalText(request.description) } : {}),
    updatedAt: new Date().toISOString(),
    ...(actor ? { updatedBy: actor } : {})
  };
}

function normalizeAnomalyDetector(
  request: ResourceManagementAnomalyDetectorUpsertRequest,
  actor?: string
): ResourceManagementAnomalyDetectorRecord {
  const strategy = anomalyStrategy(request.strategy);
  const lastAnomalyAt = optionalIso(request.lastAnomalyAt, "lastAnomalyAt");
  return {
    detectorId: optionalText(request.detectorId) ?? slugId(request.name),
    name: requiredText(request.name, "name"),
    scope: anomalyScope(request.scope),
    strategy,
    status: request.status === "paused" ? "paused" : "active",
    subscribers: uniqueTexts(request.subscribers),
    ...(request.thresholdPercent === undefined || request.thresholdPercent === null
      ? {}
      : { thresholdPercent: percentage(request.thresholdPercent, "thresholdPercent") }),
    ...(request.windowDays === undefined || request.windowDays === null
      ? {}
      : { windowDays: positiveInteger(request.windowDays, "windowDays") }),
    ...(request.zeroUsageHours === undefined || request.zeroUsageHours === null
      ? {}
      : { zeroUsageHours: positiveInteger(request.zeroUsageHours, "zeroUsageHours") }),
    recentAnomalyCount: nonNegativeInteger(request.recentAnomalyCount, "recentAnomalyCount", 0),
    ...(lastAnomalyAt ? { lastAnomalyAt } : {}),
    updatedAt: new Date().toISOString(),
    ...(actor ? { updatedBy: actor } : {})
  };
}

function normalizeResourceQueue(
  request: ResourceManagementResourceQueueUpsertRequest,
  actor?: string
): ResourceManagementResourceQueueRecord {
  const name = requiredText(request.name, "name");
  const type = resourceQueueType(request.type);
  const limit = nonNegativeInteger(request.limit, "limit", 0);
  const used = nonNegativeInteger(request.used, "used", 0);
  const queued = nonNegativeInteger(request.queued, "queued", 0);
  const priorityBranches = resourceQueuePriorityBranchesSchema.safeParse(request.priorityBranches);
  if (!priorityBranches.success) {
    throw new ResourceManagementServiceError(`Invalid priorityBranches. ${priorityBranches.error.issues[0]?.message}`);
  }
  return {
    queueId: optionalText(request.queueId) ?? slugId(name),
    name,
    type,
    ...(optionalText(request.computeGroup) ? { computeGroup: optionalText(request.computeGroup) } : {}),
    limit,
    used,
    queued,
    utilization: limit > 0 ? Math.min(1, used / limit) : 0,
    projectIds: uniqueTexts(request.projectIds),
    ...(priorityBranches.data !== undefined ? { priorityBranches: priorityBranches.data } : {}),
    defaultQueue: request.defaultQueue === true,
    updatedAt: new Date().toISOString(),
    ...(actor ? { updatedBy: actor } : {})
  };
}

export function usageCostSummary(
  records: ResourceManagementUsageRecord[],
  limit: number
): ResourceManagementUsageCostSummary {
  const sorted = [...records].sort((left, right) =>
    right.usageDate.localeCompare(left.usageDate) || right.recordedAt.localeCompare(left.recordedAt)
  );
  return {
    status: "connected",
    generatedAt: new Date().toISOString(),
    totals: {
      computeSeconds: sumUsage(sorted, (record) => record.metric === "compute_seconds" ? record.quantity : 0),
      storageGbMonths: sumUsage(sorted, (record) => record.metric === "storage_gb_months" ? record.quantity : 0),
      ontologyGbMonths: sumUsage(sorted, (record) => record.metric === "ontology_gb_months" ? record.quantity : 0),
      spendUsd: sumUsage(sorted, (record) => usageSpend(record)),
      recordCount: sorted.length,
      projectCount: new Set(sorted.map((record) => record.projectId).filter(Boolean)).size,
      usageAccountCount: new Set(sorted.map((record) => record.usageAccountId).filter(Boolean)).size,
      resourceCount: new Set(sorted.map((record) => record.resourceId).filter(Boolean)).size
    },
    byMetric: usageMetricSummaries(sorted),
    byProject: usageDimensionSummaries(sorted, (record) => record.projectId, (record) => record.projectId),
    byUsageAccount: usageDimensionSummaries(sorted, (record) => record.usageAccountId, (record) => record.usageAccountId),
    records: sorted.slice(0, Math.max(1, Math.min(limit, 500)))
  };
}

function budgetSummary(records: ResourceManagementBudgetRecord[]): ResourceManagementBudgetSummary {
  const budgets = [...records].sort((left, right) =>
    budgetSeverity(right.status) - budgetSeverity(left.status) || left.name.localeCompare(right.name)
  );
  return {
    status: "connected",
    generatedAt: new Date().toISOString(),
    totalAmount: sumBudget(budgets, (budget) => budget.amount),
    currentSpend: sumBudget(budgets, (budget) => budget.currentSpend),
    budgetsAtRisk: budgets.filter((budget) => budget.status !== "ok").length,
    budgets
  };
}

function anomalyDetectionSummary(
  records: ResourceManagementAnomalyDetectorRecord[]
): ResourceManagementAnomalyDetectionSummary {
  const detectors = [...records].sort((left, right) =>
    Number(right.status === "active") - Number(left.status === "active") || right.updatedAt.localeCompare(left.updatedAt)
  );
  return {
    status: "connected",
    generatedAt: new Date().toISOString(),
    activeDetectorCount: detectors.filter((detector) => detector.status === "active").length,
    recentAnomalyCount: detectors.reduce((total, detector) => total + detector.recentAnomalyCount, 0),
    detectors
  };
}

function filterUsageRecords(
  records: ResourceManagementUsageRecord[],
  query: ResourceManagementUsageQuery
): ResourceManagementUsageRecord[] {
  return records.filter((record) =>
    (!query.metric || record.metric === query.metric)
    && (!query.projectId || record.projectId === query.projectId)
    && (!query.resourceId || record.resourceId === query.resourceId)
    && (!query.usageAccountId || record.usageAccountId === query.usageAccountId)
  );
}

function hydrateBudgets(
  budgets: ResourceManagementBudgetRecord[],
  usageRecords: ResourceManagementUsageRecord[]
): ResourceManagementBudgetRecord[] {
  return budgets.map((budget) => hydrateBudget(budget, usageRecords));
}

export function hydrateBudget(
  budget: ResourceManagementBudgetRecord,
  usageRecords: ResourceManagementUsageRecord[]
): ResourceManagementBudgetRecord {
  const currentSpend = scopedSpend(usageRecords, budget.scope, budget.periodStart, budget.periodEnd);
  const usageRatio = budget.amount > 0 ? currentSpend / budget.amount : 0;
  const triggeredAt = usageRatio > 0 ? new Date().toISOString() : undefined;
  const thresholds = budget.thresholds.map((threshold) => ({
    ...threshold,
    triggered: usageRatio >= threshold.percent / 100,
    ...(usageRatio >= threshold.percent / 100 ? { triggeredAt: threshold.triggeredAt ?? triggeredAt } : {})
  }));
  return {
    ...budget,
    currentSpend,
    usageRatio,
    thresholds,
    status: budgetStatus(usageRatio, thresholds)
  };
}

function scopedSpend(
  records: ResourceManagementUsageRecord[],
  scope: ResourceManagementBudgetRecord["scope"],
  periodStart: string,
  periodEnd?: string
): number {
  return records
    .filter((record) => record.usageDate >= periodStart && (!periodEnd || record.usageDate <= periodEnd))
    .filter((record) => {
      if (scope.kind === "enrollment") return true;
      if (scope.kind === "usage_account") return record.usageAccountId === scope.id;
      if (scope.kind === "project") return record.projectId === scope.id;
      if (scope.kind === "resource") return record.resourceId === scope.id;
      return false;
    })
    .reduce((total, record) => total + usageSpend(record), 0);
}

export function aipUsageSummary(
  records: ResourceManagementAipUsageRecord[],
  limit: number
): ResourceManagementAipUsageSummary {
  const sorted = [...records].sort((left, right) => right.recordedAt.localeCompare(left.recordedAt));
  return {
    status: "connected",
    generatedAt: new Date().toISOString(),
    totals: {
      requests: sum(sorted, (record) => record.requestCount),
      promptTokens: sum(sorted, (record) => record.promptTokens),
      completionTokens: sum(sorted, (record) => record.completionTokens),
      totalTokens: sum(sorted, (record) => record.totalTokens),
      rateLimitHits: sum(sorted, (record) => record.rateLimitHits),
      projectCount: new Set(sorted.map((record) => record.projectId)).size,
      resourceCount: new Set(sorted.map((record) => record.resourceId).filter(Boolean)).size,
      userCount: new Set(sorted.map((record) => record.userId).filter(Boolean)).size,
      modelCount: new Set(sorted.map((record) => record.modelId)).size
    },
    byModel: dimensionSummary(sorted, (record) => record.modelId, (record) => record.model ?? record.modelId),
    byProject: dimensionSummary(sorted, (record) => record.projectId, (record) => record.projectId),
    records: sorted.slice(0, Math.max(1, Math.min(limit, 500)))
  };
}

function filterAipUsageRecords(
  records: ResourceManagementAipUsageRecord[],
  query: ResourceManagementAipUsageQuery
): ResourceManagementAipUsageRecord[] {
  return records.filter((record) =>
    (!query.projectId || record.projectId === query.projectId)
    && (!query.resourceId || record.resourceId === query.resourceId)
    && (!query.modelId || record.modelId === query.modelId)
    && (!query.userId || record.userId === query.userId)
  );
}

function dimensionSummary(
  records: ResourceManagementAipUsageRecord[],
  idForRecord: (record: ResourceManagementAipUsageRecord) => string,
  labelForRecord: (record: ResourceManagementAipUsageRecord) => string
): ResourceManagementAipUsageSummary["byModel"] {
  const byId = new Map<string, ResourceManagementAipUsageSummary["byModel"][number]>();
  records.forEach((record) => {
    const id = idForRecord(record);
    const summary = byId.get(id) ?? {
      id,
      label: labelForRecord(record),
      requests: 0,
      totalTokens: 0,
      rateLimitHits: 0
    };
    summary.requests += record.requestCount;
    summary.totalTokens += record.totalTokens;
    summary.rateLimitHits += record.rateLimitHits;
    byId.set(id, summary);
  });
  return Array.from(byId.values()).sort((left, right) => right.totalTokens - left.totalTokens || left.label.localeCompare(right.label));
}

function usageMetricSummaries(records: ResourceManagementUsageRecord[]): ResourceManagementUsageCostSummary["byMetric"] {
  const byMetric = new Map<ResourceManagementUsageMetricKind, ResourceManagementUsageCostSummary["byMetric"][number]>();
  records.forEach((record) => {
    const current = byMetric.get(record.metric) ?? {
      id: record.metric,
      label: metricLabel(record.metric),
      metric: record.metric,
      quantity: 0,
      costUsd: 0,
      recordCount: 0,
      unit: record.unit
    };
    current.quantity += record.quantity;
    current.costUsd += usageSpend(record);
    current.recordCount += 1;
    byMetric.set(record.metric, current);
  });
  return Array.from(byMetric.values()).sort((left, right) => right.costUsd - left.costUsd || left.label.localeCompare(right.label));
}

function usageDimensionSummaries(
  records: ResourceManagementUsageRecord[],
  idForRecord: (record: ResourceManagementUsageRecord) => string | undefined,
  labelForRecord: (record: ResourceManagementUsageRecord) => string | undefined
): ResourceManagementUsageCostSummary["byProject"] {
  const byId = new Map<string, ResourceManagementUsageCostSummary["byProject"][number]>();
  records.forEach((record) => {
    const id = idForRecord(record);
    if (!id) return;
    const current = byId.get(id) ?? {
      id,
      label: labelForRecord(record) ?? id,
      quantity: 0,
      costUsd: 0,
      recordCount: 0
    };
    current.quantity += record.quantity;
    current.costUsd += usageSpend(record);
    current.recordCount += 1;
    byId.set(id, current);
  });
  return Array.from(byId.values()).sort((left, right) => right.costUsd - left.costUsd || left.label.localeCompare(right.label));
}

function sum(records: ResourceManagementAipUsageRecord[], value: (record: ResourceManagementAipUsageRecord) => number): number {
  return records.reduce((total, record) => total + value(record), 0);
}

function sumUsage(records: ResourceManagementUsageRecord[], value: (record: ResourceManagementUsageRecord) => number): number {
  return records.reduce((total, record) => total + value(record), 0);
}

function sumBudget(records: ResourceManagementBudgetRecord[], value: (record: ResourceManagementBudgetRecord) => number): number {
  return records.reduce((total, record) => total + value(record), 0);
}

function usageSpend(record: ResourceManagementUsageRecord): number {
  if (typeof record.costUsd === "number") return record.costUsd;
  return record.metric === "spend" ? record.quantity : 0;
}

function metricLabel(metric: ResourceManagementUsageMetricKind): string {
  if (metric === "compute_seconds") return "Compute seconds";
  if (metric === "storage_gb_months") return "Storage GB-months";
  if (metric === "ontology_gb_months") return "Ontology GB-months";
  return "Spend";
}

function budgetStatus(
  usageRatio: number,
  thresholds: ResourceManagementBudgetRecord["thresholds"]
): ResourceManagementBudgetRecord["status"] {
  if (usageRatio >= 1) return "exceeded";
  const warningThreshold = thresholds.length ? Math.max(...thresholds.map((threshold) => threshold.percent)) / 100 : 0.8;
  return usageRatio >= warningThreshold ? "near_limit" : "ok";
}

function budgetSeverity(status: ResourceManagementBudgetRecord["status"]): number {
  if (status === "exceeded") return 2;
  if (status === "near_limit") return 1;
  return 0;
}

function requiredText(value: unknown, name: string): string {
  const normalized = optionalText(value);
  if (!normalized) throw new ResourceManagementServiceError(`${name} is required`, 400);
  return normalized;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalIso(value: unknown, name = "recordedAt"): string | undefined {
  const text = optionalText(value);
  if (!text) return undefined;
  const timestamp = Date.parse(text);
  if (!Number.isFinite(timestamp)) throw new ResourceManagementServiceError(`${name} must be an ISO timestamp`, 400);
  return new Date(timestamp).toISOString();
}

function optionalDate(value: unknown, name: string): string | undefined {
  const text = optionalText(value);
  if (!text) return undefined;
  const timestamp = Date.parse(`${text}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(timestamp)) {
    throw new ResourceManagementServiceError(`${name} must be a UTC date in yyyy-mm-dd format`, 400);
  }
  return text;
}

function utcDate(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

function nonNegativeInteger(value: unknown, name: string, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new ResourceManagementServiceError(`${name} must be a non-negative integer`, 400);
  }
  return numeric;
}

function positiveInteger(value: unknown, name: string): number {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    throw new ResourceManagementServiceError(`${name} must be a positive integer`, 400);
  }
  return numeric;
}

function nonNegativeNumber(value: unknown, name: string, fallback: number | undefined): number {
  if ((value === undefined || value === null || value === "") && fallback !== undefined) return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new ResourceManagementServiceError(`${name} must be a non-negative number`, 400);
  }
  return numeric;
}

function percentage(value: unknown, name: string): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 100) {
    throw new ResourceManagementServiceError(`${name} must be greater than 0 and no more than 100`, 400);
  }
  return numeric;
}

function usageMetric(value: unknown): ResourceManagementUsageMetricKind {
  if (value === "compute_seconds" || value === "storage_gb_months" || value === "ontology_gb_months" || value === "spend") {
    return value;
  }
  throw new ResourceManagementServiceError("metric must be compute_seconds, storage_gb_months, ontology_gb_months, or spend", 400);
}

function defaultUnitForMetric(metric: ResourceManagementUsageMetricKind): string {
  if (metric === "compute_seconds") return "compute-seconds";
  if (metric === "storage_gb_months") return "gigabyte-months";
  if (metric === "ontology_gb_months") return "gigabyte-months";
  return "USD";
}

function budgetScope(value: unknown): ResourceManagementBudgetRecord["scope"] {
  if (!value || typeof value !== "object") throw new ResourceManagementServiceError("scope is required", 400);
  const scope = value as ResourceManagementBudgetRecord["scope"];
  if (!["enrollment", "usage_account", "project", "resource"].includes(scope.kind)) {
    throw new ResourceManagementServiceError("scope.kind must be enrollment, usage_account, project, or resource", 400);
  }
  if (scope.kind !== "enrollment" && !optionalText(scope.id)) {
    throw new ResourceManagementServiceError("scope.id is required for this scope kind", 400);
  }
  return {
    kind: scope.kind,
    ...(optionalText(scope.id) ? { id: optionalText(scope.id) } : {}),
    ...(optionalText(scope.label) ? { label: optionalText(scope.label) } : {})
  };
}

function budgetFrequency(value: unknown): ResourceManagementBudgetRecord["frequency"] {
  if (value === "monthly" || value === "quarterly" || value === "yearly" || value === "non_recurring") return value;
  throw new ResourceManagementServiceError("frequency must be monthly, quarterly, yearly, or non_recurring", 400);
}

function normalizeBudgetThresholds(value: unknown): ResourceManagementBudgetRecord["thresholds"] {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ percent: 80, subscriberIds: [], triggered: false }];
  }
  return value.map((threshold) => {
    const record = threshold as { percent?: unknown; subscriberIds?: unknown };
    return {
      percent: percentage(record.percent, "threshold.percent"),
      subscriberIds: uniqueTexts(record.subscriberIds),
      triggered: false
    };
  }).sort((left, right) => left.percent - right.percent);
}

function anomalyScope(value: unknown): ResourceManagementAnomalyDetectorRecord["scope"] {
  if (!value || typeof value !== "object") throw new ResourceManagementServiceError("scope is required", 400);
  const scope = value as ResourceManagementAnomalyDetectorRecord["scope"];
  if (scope.kind !== "enrollment" && scope.kind !== "usage_account") {
    throw new ResourceManagementServiceError("scope.kind must be enrollment or usage_account", 400);
  }
  if (scope.kind === "usage_account" && !optionalText(scope.id)) {
    throw new ResourceManagementServiceError("scope.id is required for usage_account anomaly detection", 400);
  }
  return {
    kind: scope.kind,
    ...(optionalText(scope.id) ? { id: optionalText(scope.id) } : {}),
    ...(optionalText(scope.label) ? { label: optionalText(scope.label) } : {})
  };
}

function anomalyStrategy(value: unknown): ResourceManagementAnomalyDetectorRecord["strategy"] {
  if (value === "moving_average_deviation" || value === "zero_usage") return value;
  throw new ResourceManagementServiceError("strategy must be moving_average_deviation or zero_usage", 400);
}

function resourceQueueType(value: unknown): ResourceManagementResourceQueueType {
  if (value === "vcpu" || value === "vgpu") return value;
  throw new ResourceManagementServiceError("type must be vcpu or vgpu", 400);
}

function uniqueTexts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(optionalText).filter((item): item is string => Boolean(item))));
}

function slugId(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return normalized || `queue-${randomUUID()}`;
}

function memoryKey(tenant: PlatformTenantScope, id: string): string {
  const normalized = platformTenantScope(tenant);
  return `${memoryTenantPrefix(normalized)}${id}`;
}

function memoryTenantValues<T>(records: Map<string, T>, tenantScope: PlatformTenantScope): T[] {
  const prefix = memoryTenantPrefix(platformTenantScope(tenantScope));
  return Array.from(records.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, record]) => record);
}

function memoryTenantPrefix(tenant: ReturnType<typeof platformTenantScope>): string {
  return `${tenant.organizationId}\0${tenant.spaceId}\0`;
}

export class ResourceManagementServiceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

import type {
  ResourceManagementUsageMetricKind,
  ResourceManagementAnomalyDetectorRecord,
  ResourceManagementAipUsageRecord,
  ResourceManagementBudgetRecord,
  ResourceManagementSummaryResponse,
  ResourceManagementUsageRecord,
  ResourceManagementResourceQueueRecord
} from "#shared/resource-management";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface PlatformResourceManagementPersistenceWriteOptions {
  actor?: string;
  tenant: PlatformTenantScope;
}

export interface ResourceManagementSummarySnapshot {
  snapshotId: string;
  generatedAt: string;
  projectCount: number;
  resourceCount: number;
  summary: ResourceManagementSummaryResponse;
}

export interface ResourceManagementSummarySnapshotCompactionOptions extends PlatformTenantScope {
  retainSnapshots?: number;
  limit?: number;
}

export interface ResourceManagementSummarySnapshotCompactionResult {
  latestSnapshotId?: string;
  retainedSnapshots: number;
  staleSnapshotIds: string[];
  snapshotRowsDeleted: number;
}

export interface PlatformResourceManagementListAipUsageOptions extends PlatformTenantScope {
  limit?: number;
  modelId?: string;
  projectId?: string;
  resourceId?: string;
  userId?: string;
}

export interface PlatformResourceManagementListUsageRecordsOptions extends PlatformTenantScope {
  limit?: number;
  metric?: ResourceManagementUsageMetricKind;
  projectId?: string;
  resourceId?: string;
  usageAccountId?: string;
}

export interface PlatformResourceManagementProjectQuery extends PlatformTenantScope {
  projectId?: string;
  limit?: number;
}

export interface PlatformResourceManagementQueueQuery extends PlatformResourceManagementProjectQuery {
  includeDefaults?: boolean;
}

export interface PlatformResourceManagementPersistence {
  listAipUsage(
    namespace: string,
    options?: PlatformResourceManagementListAipUsageOptions
  ): Promise<ResourceManagementAipUsageRecord[]>;
  upsertAipUsage(
    namespace: string,
    record: ResourceManagementAipUsageRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  listUsageRecords(
    namespace: string,
    options?: PlatformResourceManagementListUsageRecordsOptions
  ): Promise<ResourceManagementUsageRecord[]>;
  upsertUsageRecord(
    namespace: string,
    record: ResourceManagementUsageRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  listBudgets(
    namespace: string,
    tenant?: PlatformResourceManagementProjectQuery
  ): Promise<ResourceManagementBudgetRecord[]>;
  upsertBudget(
    namespace: string,
    record: ResourceManagementBudgetRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  listAnomalyDetectors(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<ResourceManagementAnomalyDetectorRecord[]>;
  upsertAnomalyDetector(
    namespace: string,
    record: ResourceManagementAnomalyDetectorRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  listResourceQueues(
    namespace: string,
    tenant?: PlatformResourceManagementQueueQuery
  ): Promise<ResourceManagementResourceQueueRecord[]>;
  upsertResourceQueue(
    namespace: string,
    record: ResourceManagementResourceQueueRecord,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  getLatestSummarySnapshot?(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<ResourceManagementSummarySnapshot | null>;
  replaceSummarySnapshot?(
    namespace: string,
    snapshot: ResourceManagementSummarySnapshot,
    options: PlatformResourceManagementPersistenceWriteOptions
  ): Promise<void>;
  compactSummarySnapshots?(
    namespace: string,
    options?: ResourceManagementSummarySnapshotCompactionOptions
  ): Promise<ResourceManagementSummarySnapshotCompactionResult>;
}

import type { AipRegisteredModelRateLimits, AipRegisteredModelStatus } from "./aip_control.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceKind,
  PlatformProjectResourceRecord,
  PlatformProjectResourceStatus
} from "./projects.js";

export type ResourceManagementSignalStatus = "connected" | "missing";

export type ResourceManagementSignalId =
  | "resource_inventory"
  | "usage_accounts"
  | "project_labels"
  | "aip_model_limits"
  | "usage_cost_billing"
  | "budgets"
  | "anomaly_detection"
  | "resource_queues"
  | "aip_usage_telemetry";

export interface ResourceManagementSignal {
  id: ResourceManagementSignalId;
  status: ResourceManagementSignalStatus;
  source?: string;
  description: string;
}

export interface ResourceManagementInventoryTotals {
  projects: number;
  resources: number;
  activeResources: number;
  draftResources: number;
  archivedResources: number;
  files: number;
}

export interface ResourceManagementUsageAccountSummary {
  accountId: string;
  name: string;
  projectCount: number;
  resourceCount: number;
  fileCount: number;
}

export interface ResourceManagementProjectLabelSummary {
  label: string;
  projectCount: number;
  resourceCount: number;
}

export interface ResourceManagementResourceTypeSummary {
  resourceType: string;
  kind: PlatformProjectResourceKind;
  count: number;
  active: number;
  draft: number;
  archived: number;
  fileCount: number;
}

export interface ResourceManagementProjectSummary {
  projectId: string;
  name: string;
  status: string;
  tags: string[];
  resourceCount: number;
  activeResources: number;
  draftResources: number;
  archivedResources: number;
  fileCount: number;
  updatedAt: string;
}

export interface ResourceManagementResourceInventoryRow {
  project: PlatformProjectRecord;
  resource: PlatformProjectResourceRecord;
}

export interface ResourceManagementAipModelLimitSummary {
  id: string;
  displayName: string;
  provider: string;
  model: string;
  kind: string;
  status: AipRegisteredModelStatus;
  contextWindow?: number;
  maxOutputTokens?: number;
  rateLimits?: AipRegisteredModelRateLimits;
}

export interface ResourceManagementAipLimitsSummary {
  aipEnabled: boolean;
  autoscalingConnected: boolean;
  registeredModelCount: number;
  enabledModelCount: number;
  models: ResourceManagementAipModelLimitSummary[];
}

export interface ResourceManagementAipUsageRecord {
  usageId: string;
  recordedAt: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  userId?: string;
  modelId: string;
  model?: string;
  provider?: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  rateLimitHits: number;
}

export interface ResourceManagementAipUsageRecordRequest {
  usageId?: string;
  recordedAt?: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  userId?: string;
  modelId: string;
  model?: string;
  provider?: string;
  requestCount?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  rateLimitHits?: number;
}

export interface ResourceManagementAipUsageDimensionSummary {
  id: string;
  label: string;
  requests: number;
  totalTokens: number;
  rateLimitHits: number;
}

export interface ResourceManagementAipUsageTotals {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  rateLimitHits: number;
  projectCount: number;
  resourceCount: number;
  userCount: number;
  modelCount: number;
}

export interface ResourceManagementAipUsageSummary {
  status: ResourceManagementSignalStatus;
  generatedAt: string;
  totals: ResourceManagementAipUsageTotals;
  byModel: ResourceManagementAipUsageDimensionSummary[];
  byProject: ResourceManagementAipUsageDimensionSummary[];
  records: ResourceManagementAipUsageRecord[];
}

export type ResourceManagementUsageMetricKind =
  | "compute_seconds"
  | "storage_gb_months"
  | "ontology_gb_months"
  | "spend";

export interface ResourceManagementUsageRecord {
  usageId: string;
  recordedAt: string;
  usageDate: string;
  metric: ResourceManagementUsageMetricKind;
  quantity: number;
  unit: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  usageAccountId?: string;
  ontologyId?: string;
  sourceId?: string;
  userId?: string;
  costUsd?: number;
  billingCategory?: string;
  finishedAt?: string;
  description?: string;
}

export interface ResourceManagementUsageRecordRequest {
  usageId?: string;
  recordedAt?: string;
  usageDate?: string;
  metric: ResourceManagementUsageMetricKind;
  quantity: number;
  unit?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  usageAccountId?: string;
  ontologyId?: string;
  sourceId?: string;
  userId?: string;
  costUsd?: number;
  billingCategory?: string;
  finishedAt?: string;
  description?: string;
}

export interface ResourceManagementUsageDimensionSummary {
  id: string;
  label: string;
  quantity: number;
  costUsd: number;
  recordCount: number;
}

export interface ResourceManagementUsageMetricSummary extends ResourceManagementUsageDimensionSummary {
  metric: ResourceManagementUsageMetricKind;
  unit: string;
}

export interface ResourceManagementUsageCostTotals {
  computeSeconds: number;
  storageGbMonths: number;
  ontologyGbMonths: number;
  spendUsd: number;
  recordCount: number;
  projectCount: number;
  usageAccountCount: number;
  resourceCount: number;
}

export interface ResourceManagementUsageCostSummary {
  status: ResourceManagementSignalStatus;
  generatedAt: string;
  totals: ResourceManagementUsageCostTotals;
  byMetric: ResourceManagementUsageMetricSummary[];
  byProject: ResourceManagementUsageDimensionSummary[];
  byUsageAccount: ResourceManagementUsageDimensionSummary[];
  records: ResourceManagementUsageRecord[];
}

export type ResourceManagementBudgetScopeKind =
  | "enrollment"
  | "usage_account"
  | "project"
  | "resource";

export interface ResourceManagementBudgetScope {
  kind: ResourceManagementBudgetScopeKind;
  id?: string;
  label?: string;
}

export type ResourceManagementBudgetFrequency =
  | "monthly"
  | "quarterly"
  | "yearly"
  | "non_recurring";

export interface ResourceManagementBudgetThreshold {
  percent: number;
  subscriberIds: string[];
  triggered: boolean;
  triggeredAt?: string;
}

export type ResourceManagementBudgetStatus = "ok" | "near_limit" | "exceeded";

export interface ResourceManagementBudgetRecord {
  budgetId: string;
  name: string;
  scope: ResourceManagementBudgetScope;
  frequency: ResourceManagementBudgetFrequency;
  periodStart: string;
  periodEnd?: string;
  amount: number;
  currency: string;
  thresholds: ResourceManagementBudgetThreshold[];
  subscribers: string[];
  currentSpend: number;
  usageRatio: number;
  status: ResourceManagementBudgetStatus;
  description?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ResourceManagementBudgetUpsertRequest {
  budgetId?: string;
  name: string;
  scope: ResourceManagementBudgetScope;
  frequency: ResourceManagementBudgetFrequency;
  periodStart: string;
  periodEnd?: string;
  amount: number;
  currency?: string;
  thresholds?: Array<{
    percent: number;
    subscriberIds?: string[];
  }>;
  subscribers?: string[];
  description?: string;
}

export interface ResourceManagementBudgetSummary {
  status: ResourceManagementSignalStatus;
  generatedAt: string;
  totalAmount: number;
  currentSpend: number;
  budgetsAtRisk: number;
  budgets: ResourceManagementBudgetRecord[];
}

export type ResourceManagementAnomalyScopeKind = "enrollment" | "usage_account";

export interface ResourceManagementAnomalyScope {
  kind: ResourceManagementAnomalyScopeKind;
  id?: string;
  label?: string;
}

export type ResourceManagementAnomalyStrategy =
  | "moving_average_deviation"
  | "zero_usage";

export interface ResourceManagementAnomalyDetectorRecord {
  detectorId: string;
  name: string;
  scope: ResourceManagementAnomalyScope;
  strategy: ResourceManagementAnomalyStrategy;
  status: "active" | "paused";
  subscribers: string[];
  thresholdPercent?: number;
  windowDays?: number;
  zeroUsageHours?: number;
  recentAnomalyCount: number;
  lastAnomalyAt?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ResourceManagementAnomalyDetectorUpsertRequest {
  detectorId?: string;
  name: string;
  scope: ResourceManagementAnomalyScope;
  strategy: ResourceManagementAnomalyStrategy;
  status?: "active" | "paused";
  subscribers?: string[];
  thresholdPercent?: number;
  windowDays?: number;
  zeroUsageHours?: number;
  recentAnomalyCount?: number;
  lastAnomalyAt?: string;
}

export interface ResourceManagementAnomalyDetectionSummary {
  status: ResourceManagementSignalStatus;
  generatedAt: string;
  activeDetectorCount: number;
  recentAnomalyCount: number;
  detectors: ResourceManagementAnomalyDetectorRecord[];
}

export type ResourceManagementResourceQueueType = "vcpu" | "vgpu";

export interface ResourceManagementResourceQueuePriorityBranch {
  projectId: string;
  branchName: string;
}

export interface ResourceManagementResourceQueueRecord {
  queueId: string;
  name: string;
  type: ResourceManagementResourceQueueType;
  computeGroup?: string;
  limit: number;
  used: number;
  queued: number;
  utilization: number;
  projectIds: string[];
  priorityBranches?: ResourceManagementResourceQueuePriorityBranch[];
  defaultQueue: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface ResourceManagementResourceQueueUpsertRequest {
  queueId?: string;
  name: string;
  type: ResourceManagementResourceQueueType;
  computeGroup?: string;
  limit?: number;
  used?: number;
  queued?: number;
  projectIds?: string[];
  priorityBranches?: ResourceManagementResourceQueuePriorityBranch[];
  defaultQueue?: boolean;
}

export interface ResourceManagementResourceQueueSummary {
  status: ResourceManagementSignalStatus;
  queues: ResourceManagementResourceQueueRecord[];
}

export type ResourceManagementProjectQueue = Pick<ResourceManagementResourceQueueRecord,
  "queueId" | "name" | "type" | "limit" | "defaultQueue" | "updatedAt">;

export interface ResourceManagementProjectQueueSummary {
  status: ResourceManagementSignalStatus;
  queues: Array<ResourceManagementProjectQueue & { assignment?: "explicit" | "branch-only" }>;
  defaultQueues?: ResourceManagementProjectQueue[];
}

export interface ResourceManagementSummaryResponse {
  ok: true;
  kind: "resource_management_summary";
  generatedAt: string;
  inventory: ResourceManagementInventoryTotals;
  projectRecords: PlatformProjectRecord[];
  projects: ResourceManagementProjectSummary[];
  resourceRows: ResourceManagementResourceInventoryRow[];
  usageAccounts: ResourceManagementUsageAccountSummary[];
  projectLabels: ResourceManagementProjectLabelSummary[];
  resourceTypes: ResourceManagementResourceTypeSummary[];
  aip: ResourceManagementAipLimitsSummary | null;
  aipUsage: ResourceManagementAipUsageSummary;
  usageCost: ResourceManagementUsageCostSummary;
  budgets: ResourceManagementBudgetSummary;
  anomalyDetection: ResourceManagementAnomalyDetectionSummary;
  resourceQueues: ResourceManagementResourceQueueSummary;
  signals: ResourceManagementSignal[];
}

export function resourceManagementResourceStatusBucket(status: PlatformProjectResourceStatus): keyof Pick<
  ResourceManagementInventoryTotals,
  "activeResources" | "draftResources" | "archivedResources"
> {
  if (status === "draft") return "draftResources";
  if (status === "archived") return "archivedResources";
  return "activeResources";
}

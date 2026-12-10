import type {
  DataConnectionConnectorAgentLease,
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorHealthEvidence
} from "./data_connection_connectors.js";
import type { PageEnvelope } from "../../pagination.js";
import type {
  DataConnectionDatasetKernelReadPlanDiagnostic
} from "./data_connection_mirror.js";
import type {
  DataConnectionOperationTargetKind,
  DataConnectionOperationType,
  DataConnectionProjectResourceBinding,
  DataConnectionSourceKind,
  DataConnectionRuntime,
  DataConnectionSecurityMarkings,
  DataConnectionStatus,
  DataConnectionSyncMode,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunStatus,
  DataConnectionSyncTransactionType,
  DataConnectionWebhookDispatchMode,
  DataConnectionWebhookHttpMethod
} from "./data_connection_core.js";

/** Default row count for the interactive Data Connection source preview. */
export const DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT = 20;

export type DataConnectionWebhookDeliveryOutcome = "not_sent" | "acknowledged" | "rejected" | "unknown";

/** Used when the operation failed and the caller is deciding whether it may retry. */
export function failedDataConnectionWebhookRequiresReview(deliveryOutcome: unknown, statusCode: unknown): boolean {
  if (deliveryOutcome === "acknowledged" || deliveryOutcome === "unknown") return true;
  if (deliveryOutcome === "not_sent" || deliveryOutcome === "rejected") return false;
  return statusCode === 408 || (typeof statusCode === "number" && statusCode >= 500 && statusCode < 600);
}

/** Stable diagnostic shown when a project-bound sync has no saved contract. */
export const DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC =
  "Data Connection sync contract is not persisted for this project; configure and save the sync contract before creating or running a schedule.";

/**
 * A configured Source can publish a first-class Dataset only from an explicit
 * project scope. Keep schedule creation and execution fail-closed when the
 * caller omits that scope instead of silently falling back to a mirror-only
 * or cross-project run.
 */
export const DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC =
  "Data Connection sync schedules require an explicit project scope for configured Sources before creating or running a schedule.";

export type DataConnectionSourceHealthEvidence = "connector_health" | "registry_health";

export interface DataConnectionSourceHealthRecord {
  healthRecordId: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId: string;
  kind: DataConnectionSourceKind;
  runtime: DataConnectionRuntime;
  system: string;
  status: DataConnectionStatus;
  configured: boolean;
  checkedAt: string;
  generatedAt: string;
  summary?: string;
  diagnostics: string[];
  ontologyDataSources: string[];
  syncIds: string[];
  agentIds: string[];
  webhookIds: string[];
  projectBindings?: DataConnectionProjectResourceBinding[];
  provenance: {
    provider: "source_health_record";
    registryVersion: string;
    sourceInstanceId: string;
    configurationMode: "configuration_required" | "configured_overlay";
    evidence: DataConnectionSourceHealthEvidence;
  };
}

export interface DataConnectionSyncRunRequest {
  syncIds: string[];
  idempotencyKey?: string;
  objectRefs?: string[];
  dryRun?: boolean;
  transactionType?: DataConnectionSyncTransactionType;
  executionScope?: DataConnectionSyncRunExecutionScope;
  sourceCursor?: string;
  checkpointBefore?: string;
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  branchName?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface DataConnectionSyncRunExecutionScope {
  kind: "pipeline_job_group";
  jobGroupId: string;
  jobGroupName: string;
  outputId: string;
  outputName: string;
  outputIds?: string[];
  outputNames?: string[];
  syncIds: string[];
}

export type DataConnectionSyncScheduleStatus = "active" | "paused" | "blocked";

export interface DataConnectionSyncScheduleOperationalPolicy {
  ingestionSemantics: "snapshot_polling" | "incremental_polling" | "change_data_capture";
  eventTime:
    | { mode: "processing_time" }
    | { mode: "source_event_time"; field: string; maxLatenessSeconds: number };
  freshnessObjective: {
    kind: "internal_slo";
    maxDataAgeSeconds: number;
    upstreamSlaVerified: boolean;
    upstreamSlaEvidence?: string;
  };
  executionBudget: {
    maxConnectorCalls: number;
    maxWallClockMs: number;
  };
  failurePolicy: {
    maxConsecutiveFailures: number;
    initialBackoffMs: number;
    maxBackoffMs: number;
  };
  /**
   * A declared Dataset retention intent. This is not deletion authority: the
   * archive/enforce tools still require a separately reviewed scoped policy
   * and active-generation/cascade proof before any generation can be removed.
   */
  retention?: {
    mode: "declared";
    policyId: string;
    generationRetentionDays: number;
    governanceRetentionDays: number;
    activeGenerationProtection: true;
    archiveRequired: true;
  };
}

export interface DataConnectionSyncScheduleRecord {
  scheduleId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  syncId: string;
  syncName: string;
  sourceId: string;
  sourceName: string;
  status: DataConnectionSyncScheduleStatus;
  schedule: string;
  intervalMs: number;
  nextRunAt: string;
  lastRunAt?: string;
  lastRunId?: string;
  lastStatus?: DataConnectionSyncRunStatus;
  dryRun: boolean;
  /** Data Connection sync schedules must force-build their external input. */
  forceBuild?: boolean;
  transactionType?: DataConnectionSyncTransactionType;
  operationalPolicy?: DataConnectionSyncScheduleOperationalPolicy;
  consecutiveFailures?: number;
  lastFailureAt?: string;
  objectRefs?: string[];
  requestedBy?: string;
  createdAt: string;
  updatedAt: string;
  kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
  blockerKind?: "source_health" | "kernel_read" | "operational_policy" | "configuration";
  diagnostics: string[];
}

export interface DataConnectionSyncScheduleUpsertRequest {
  scheduleId?: string;
  syncId: string;
  intervalMs: number;
  nextRunAt?: string;
  status?: DataConnectionSyncScheduleStatus;
  dryRun?: boolean;
  /** Data Connection sync schedules must force-build their external input. */
  forceBuild?: boolean;
  transactionType?: DataConnectionSyncTransactionType;
  operationalPolicy?: DataConnectionSyncScheduleOperationalPolicy;
  objectRefs?: string[];
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface DataConnectionSyncScheduleCursor {
  nextRunAt: string;
  scheduleId: string;
}

export interface DataConnectionSyncSchedulesResponse extends PageEnvelope<DataConnectionSyncScheduleRecord, DataConnectionSyncScheduleCursor> {
    ok: boolean;
    kind: "data_connection_sync_schedules";
    generatedAt: string;
    summary: {
        total: number;
        active: number;
        paused: number;
        blocked: number;
        due: number;
        nextRunAt?: string;
    };
}

export interface DataConnectionSyncScheduleResponse {
  ok: boolean;
  kind: "data_connection_sync_schedule";
  generatedAt: string;
  schedule: DataConnectionSyncScheduleRecord;
}

export interface DataConnectionSyncScheduleDeleteResponse {
  ok: boolean;
  kind: "data_connection_sync_schedule_deleted";
  generatedAt: string;
  scheduleId: string;
  syncId: string;
}

export interface DataConnectionSyncScheduleDrainRequest {
  limit?: number;
  now?: string;
  dryRun?: boolean;
  requestedBy?: string;
  scheduleIds?: string[];
}

export interface DataConnectionSyncScheduleDrainResult {
  scheduleId: string;
  syncId: string;
  status: "completed" | "blocked" | "skipped";
  runId?: string;
  kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
  diagnostics: string[];
}

export interface DataConnectionSyncScheduleDrainResponse {
  ok: boolean;
  kind: "data_connection_sync_schedule_drain";
  generatedAt: string;
  schedules: DataConnectionSyncScheduleRecord[];
  runs: DataConnectionSyncRunRecord[];
  results: DataConnectionSyncScheduleDrainResult[];
  summary: {
    due: number;
    drained: number;
    completed: number;
    blocked: number;
    skipped: number;
    rows: number;
    nextRunAt?: string;
  };
}

export type DataConnectionOperationStatus = DataConnectionSyncRunStatus;

export interface DataConnectionOperationRequest {
  operationType: DataConnectionOperationType;
  targetId?: string;
  payload?: unknown;
  dryRun?: boolean;
  idempotencyKey?: string;
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface DataConnectionOperationRecord {
  operationId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  operationType: DataConnectionOperationType;
  targetKind: DataConnectionOperationTargetKind;
  targetId: string;
  targetName: string;
  sourceId?: string;
  status: DataConnectionOperationStatus;
  detail: string;
  diagnostics: string[];
  connectorHealthEvidence?: DataConnectionConnectorHealthEvidence;
  icon: string;
  writeBackProposal?: {
    proposalId: string;
    status: "dry_run_ready" | "approved" | "rejected" | "blocked" | "execution_failed" | "execution_recorded";
    executionMode: "dry_run" | "live_write";
    approvalRequired: boolean;
  };
  webhookDispatch?: {
    dispatchMode: DataConnectionWebhookDispatchMode;
    dryRun: boolean;
    deliveryOutcome?: DataConnectionWebhookDeliveryOutcome;
    method: DataConnectionWebhookHttpMethod;
    contentType: "application/json";
    statusCode?: number;
    responseBody?: unknown;
    payloadBytes: number;
    schemaValidated: boolean;
    idempotencyKey?: string;
    rateLimit?: {
      windowMs: number;
      maxRequests: number;
      remaining: number;
      resetAt: string;
    };
  };
  sourceRequest?: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
    url: string;
    statusCode?: number;
    responseHeaders?: Record<string, string>;
    responseBody?: unknown;
    responseText?: string;
  };
  createdAt: string;
  finishedAt: string;
  provenance: {
    provider: "data_connection_operation";
    registryVersion: string;
    configurationMode: "configuration_required" | "configured_overlay";
    requestedBy?: string;
  };
}

export interface DataConnectionSchemaField {
  name: string;
  type: string;
  origin: string;
  linked: number;
  nullable?: boolean;
  sourceField?: string;
  ontologyDataSourceId?: string;
}

export type DataConnectionSnapshotActionability =
  | "actionable_snapshot"
  | "non_actionable_registry_projection";

export interface DataConnectionSourceSchemaResponse {
  ok: boolean;
  kind: "data_connection_source_schema";
  generatedAt: string;
  sourceId: string;
  sourceName: string;
  sampledAt: string;
  fields: DataConnectionSchemaField[];
  rowCount?: number;
  provenance: {
    provider: "registry_projection" | "connector_snapshot";
    actionable: boolean;
    actionability: DataConnectionSnapshotActionability;
    snapshotId?: string;
    syncIds: string[];
    ontologyDataSources: string[];
    security?: DataConnectionSecurityMarkings;
    diagnostics?: string[];
  };
}

export interface DataConnectionSourcePreviewRequest {
  fieldNames?: string[];
  limit?: number;
  filters?: Record<string, string | string[]>;
  transactionType?: DataConnectionSyncTransactionType;
  offset?: number;
  expectedSnapshotId?: string;
}

export interface DataConnectionSourcePreviewResponse {
  /** Source/runtime/page-bound optional CAD evidence; consumers validate its typed policy. */
  cadNativeMetadata?: Record<string, unknown>;
  ok: boolean;
  kind: "data_connection_source_preview";
  generatedAt: string;
  sourceId: string;
  sourceName: string;
  sampledAt: string;
  fields: DataConnectionSchemaField[];
  rows: string[][];
  rowCount: number;
  masked: boolean;
  page?: { offset: number; returnedRows: number; totalRows: number; nextOffset: number | null; snapshotId: string; sourceSha256?: string };
  provenance: {
    provider: "registry_projection" | "connector_preview" | "connector_snapshot";
    actionable: boolean;
    actionability: DataConnectionSnapshotActionability;
    snapshotId?: string;
    syncIds: string[];
    ontologyDataSources: string[];
    security?: DataConnectionSecurityMarkings;
    diagnostics?: string[];
    /** Stable connector codes retained independently from human-readable messages. */
    diagnosticCodes?: string[];
  };
}

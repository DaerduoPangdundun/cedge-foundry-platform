import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelGovernedDatasetView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelGovernedReadModel,
  PlatformDatasetKernelMirrorReadModel,
  PlatformDatasetKernelRowEventReadModel
} from "../../platform_dataset_kernel.js";
import type { PlatformStorageKernelReadSurfaceContract } from "../../platform_storage_kernel.js";
import type { PageEnvelope } from "../../pagination.js";
import type {
  DataConnectionSourceAccessPolicy,
  DataConnectionStatus,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunStatus,
  DataConnectionSyncSnapshot
} from "./data_connection_core.js";

export type DataConnectionSourceMirrorMode = "snapshot" | "append" | "update" | "incremental" | "cdc";
export type DataConnectionSourceMirrorStatus = "idle" | "running" | "healthy" | "lagging" | "failed" | "paused";
export type DataConnectionSourceMirrorRunStatus = "queued" | "running" | "completed" | "failed" | "canceled";
export type DataConnectionSourceMirrorCheckpointStatus =
  | "ready"
  | "running"
  | "replay_required"
  | "blocked"
  | "paused";

export interface DataConnectionSourceMirrorListFilters {
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  status?: DataConnectionSourceMirrorStatus;
  mode?: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
}

export interface DataConnectionSourceMirrorCursor {
  updatedAt: string;
  mirrorId: string;
}

export interface DataConnectionSourceMirrorRunListFilters {
  runId?: string;
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  status?: DataConnectionSourceMirrorRunStatus;
  mode?: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
}

export interface DataConnectionSourceMirrorCheckpointListFilters {
  checkpointId?: string;
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  status?: DataConnectionSourceMirrorCheckpointStatus;
  mode?: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
}

export interface DataConnectionSourceMirrorCheckpointCursor {
  dueAt: string;
  checkpointId: string;
}

export interface DataConnectionSourceMirrorHealthListFilters {
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  mode?: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
  staleAfterSeconds?: number;
}

export interface DataConnectionSourceMirrorGovernanceListFilters
  extends DataConnectionSourceMirrorHealthListFilters {}

export interface DataConnectionMirrorSchemaSnapshotListFilters {
  snapshotId?: string;
  mirrorId?: string;
  runId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  mode?: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
  fieldFingerprint?: string;
  changeStatus?: DataConnectionMirrorSchemaChangeStatus;
}

export interface DataConnectionMirrorSchemaSnapshotCursor {
  recordedAt: string;
  snapshotId: string;
}

export interface DataConnectionSourceMirrorRecord {
  mirrorId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId?: string;
  mode: DataConnectionSourceMirrorMode;
  status: DataConnectionSourceMirrorStatus;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  checkpoint?: string;
  watermark?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  lastRunId?: string;
  lastSuccessfulRunId?: string;
  lastSuccessfulRunAt?: string;
  lastFailedRunId?: string;
  lastFailedRunAt?: string;
  lastError?: string;
  rowsMirrored?: number;
  bytesMirrored?: number;
  lagSeconds?: number;
  createdAt: string;
  updatedAt: string;
  security?: DataConnectionSourceAccessPolicy;
  diagnostics: string[];
  provenance: {
    provider: "source_mirror";
    registryVersion?: string;
    sourceSystem: string;
    schemaGovernance?: DataConnectionMirrorSchemaGovernance;
  };
}

export interface DataConnectionSourceMirrorCheckpointRecord {
  checkpointId: string;
  mirrorId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId?: string;
  mode: DataConnectionSourceMirrorMode;
  status: DataConnectionSourceMirrorCheckpointStatus;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  checkpoint?: string;
  watermark?: string;
  replayFromCheckpoint?: string;
  replayReason?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  lastRunId?: string;
  lastSuccessfulRunId?: string;
  lastSuccessfulRunAt?: string;
  lastFailedRunId?: string;
  lastFailedRunAt?: string;
  consecutiveFailures?: number;
  leaseOwner?: string;
  leaseExpiresAt?: string;
  leaseToken?: string;
  nextRunAt?: string;
  lagSeconds?: number;
  rowsMirrored?: number;
  bytesMirrored?: number;
  createdAt: string;
  updatedAt: string;
  security?: DataConnectionSourceAccessPolicy;
  diagnostics: string[];
  provenance: {
    provider: "source_mirror_checkpoint";
    registryVersion?: string;
    sourceSystem: string;
    schemaGovernance?: DataConnectionMirrorSchemaGovernance;
  };
}

export interface DataConnectionSourceMirrorRunRecord {
  runId: string;
  mirrorId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId?: string;
  mode: DataConnectionSourceMirrorMode;
  status: DataConnectionSourceMirrorRunStatus;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  checkpointBefore?: string;
  checkpointAfter?: string;
  watermark?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  startedAt: string;
  finishedAt?: string;
  rowsMirrored?: number;
  bytesMirrored?: number;
  changesInserted?: number;
  changesUpdated?: number;
  changesDeleted?: number;
  errorCode?: string;
  errorMessage?: string;
  security?: DataConnectionSourceAccessPolicy;
  diagnostics: string[];
  provenance: {
    provider: "source_mirror";
    registryVersion?: string;
    sourceSystem: string;
    schemaGovernance?: DataConnectionMirrorSchemaGovernance;
  };
}

export interface DataConnectionSourceMirrorRunCursor {
  startedAt: string;
  runId: string;
}

export interface DataConnectionSourceMirrorsResponse extends PageEnvelope<DataConnectionSourceMirrorRecord, DataConnectionSourceMirrorCursor> {
    ok: boolean;
    kind: "data_connection_source_mirrors";
    generatedAt: string;
    summary: {
        total: number;
        healthy: number;
        running: number;
        lagging: number;
        failed: number;
        paused: number;
        maxLagSeconds?: number;
        latestSuccessfulRunAt?: string;
    };
}

export interface DataConnectionSourceMirrorRunsResponse extends PageEnvelope<DataConnectionSourceMirrorRunRecord, DataConnectionSourceMirrorRunCursor> {
    ok: boolean;
    kind: "data_connection_source_mirror_runs";
    generatedAt: string;
    summary: {
        total: number;
        running: number;
        completed: number;
        failed: number;
        canceled: number;
        rowsMirrored: number;
        bytesMirrored: number;
        latestFinishedAt?: string;
    };
}

export interface DataConnectionSourceMirrorRunResponse {
  ok: boolean;
  kind: "data_connection_source_mirror_run";
  generatedAt: string;
  run: DataConnectionSourceMirrorRunRecord;
  mirror: DataConnectionSourceMirrorRecord;
  checkpoint?: DataConnectionSourceMirrorCheckpointRecord;
}

export interface DataConnectionSourceMirrorCheckpointsResponse extends PageEnvelope<DataConnectionSourceMirrorCheckpointRecord, DataConnectionSourceMirrorCheckpointCursor> {
    ok: boolean;
    kind: "data_connection_source_mirror_checkpoints";
    generatedAt: string;
    summary: {
        total: number;
        ready: number;
        running: number;
        replayRequired: number;
        blocked: number;
        paused: number;
        due: number;
        latestSuccessfulRunAt?: string;
    };
}

export interface DataConnectionSourceMirrorCheckpointDrainRequest {
  limit?: number;
  now?: string;
  dryRun?: boolean;
  requestedBy?: string;
  workerId?: string;
  leaseDurationMs?: number;
}

export interface DataConnectionSourceMirrorCheckpointDrainResult {
  checkpointId: string;
  mirrorId: string;
  sourceId: string;
  syncId?: string;
  status: "completed" | "blocked" | "skipped";
  runId?: string;
  diagnostics: string[];
}

export interface DataConnectionSourceMirrorCheckpointDrainResponse {
  ok: boolean;
  kind: "data_connection_source_mirror_checkpoint_drain";
  generatedAt: string;
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[];
  runs: DataConnectionSyncRunRecord[];
  results: DataConnectionSourceMirrorCheckpointDrainResult[];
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

export interface DataConnectionSourceMirrorCheckpointControlRequest {
  action: "pause" | "cancel" | "resume";
  reason?: string;
  requestedBy?: string;
}

export interface DataConnectionSourceMirrorCheckpointControlResponse {
  ok: boolean;
  kind: "data_connection_source_mirror_checkpoint_control";
  generatedAt: string;
  action: DataConnectionSourceMirrorCheckpointControlRequest["action"];
  checkpoint: DataConnectionSourceMirrorCheckpointRecord;
}

export type DataConnectionSourceMirrorHealthStatus = "healthy" | "attention" | "critical";

export interface DataConnectionSourceMirrorHealthSummary {
  totalMirrors: number;
  healthyMirrors: number;
  runningMirrors: number;
  laggingMirrors: number;
  failedMirrors: number;
  pausedMirrors: number;
  staleMirrors: number;
  maxLagSeconds?: number;
  latestSuccessfulRunAt?: string;
  syncSchedules?: {
    total: number;
    active: number;
    paused: number;
    blocked: number;
    due: number;
    maxConsecutiveFailures: number;
    latestRunAt?: string;
    latestFailureAt?: string;
  };
  checkpoints: {
    total: number;
    ready: number;
    running: number;
    replayRequired: number;
    blocked: number;
    paused: number;
    due: number;
    retryDue: number;
    retryWaiting: number;
    circuitOpen: number;
    activeLeases: number;
    expiredLeases: number;
    maxConsecutiveFailures: number;
    latestSuccessfulRunAt?: string;
  };
  schemaReviews: {
    pending: number;
    changed: number;
    latestPendingRequestedAt?: string;
  };
}

export interface DataConnectionSourceMirrorHealthResponse {
  ok: boolean;
  kind: "data_connection_source_mirror_health";
  generatedAt: string;
  health: {
    status: DataConnectionSourceMirrorHealthStatus;
    staleAfterSeconds: number;
    reasons: string[];
  };
  summary: DataConnectionSourceMirrorHealthSummary;
}

export type DataConnectionSourceMirrorAlertSeverity = "attention" | "critical";
export type DataConnectionSourceMirrorAlertAction = "opened" | "updated" | "resolved";

export interface DataConnectionSourceMirrorAlertRecord {
  alertId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  status: "active" | "resolved";
  severity: DataConnectionSourceMirrorAlertSeverity;
  reasons: string[];
  openedAt: string;
  changedAt: string;
  resolvedAt?: string;
}

export interface DataConnectionSourceMirrorAlertEventRecord {
  eventId: string;
  alertId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  action: DataConnectionSourceMirrorAlertAction;
  severity: DataConnectionSourceMirrorAlertSeverity;
  reasons: string[];
  timestamp: string;
}

export interface DataConnectionSourceMirrorAlertSubscriptionRecord {
  subscriptionId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  userId: string;
  enabled: boolean;
  minimumSeverity: DataConnectionSourceMirrorAlertSeverity;
  notifyOn: Array<"opened" | "resolved">;
  createdAt: string;
  updatedAt: string;
}

export interface DataConnectionSourceMirrorAlertSubscriptionUpsertRequest {
  sourceId: string;
  resourceId?: string;
  resourceType?: string;
  enabled: boolean;
  minimumSeverity?: DataConnectionSourceMirrorAlertSeverity;
  notifyOn?: Array<"opened" | "resolved">;
}

export interface DataConnectionSourceMirrorAlertNotificationRecord {
  notificationId: string;
  subscriptionId: string;
  alertId: string;
  eventId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  userId: string;
  channel: "foundry_inbox";
  subject: string;
  body: string;
  severity: DataConnectionSourceMirrorAlertSeverity;
  action: "opened" | "resolved";
  deliveredAt: string;
}

export interface DataConnectionSourceMirrorAlertsResponse {
  ok: true;
  kind: "data_connection_source_mirror_alerts";
  generatedAt: string;
  health: DataConnectionSourceMirrorHealthResponse["health"];
  summary: DataConnectionSourceMirrorHealthSummary;
  alerts: DataConnectionSourceMirrorAlertRecord[];
  events: DataConnectionSourceMirrorAlertEventRecord[];
  subscriptions: DataConnectionSourceMirrorAlertSubscriptionRecord[];
  notifications: DataConnectionSourceMirrorAlertNotificationRecord[];
}

export interface DataConnectionSourceMirrorAlertSubscriptionResponse {
  ok: true;
  kind: "data_connection_source_mirror_alert_subscription";
  generatedAt: string;
  subscription: DataConnectionSourceMirrorAlertSubscriptionRecord;
}

export interface DataConnectionSourceMirrorAlertReconcileResponse {
  ok: true;
  kind: "data_connection_source_mirror_alert_reconcile";
  generatedAt: string;
  alert?: DataConnectionSourceMirrorAlertRecord;
  event?: DataConnectionSourceMirrorAlertEventRecord;
  notifications: DataConnectionSourceMirrorAlertNotificationRecord[];
}

export interface DataConnectionSourceMirrorGovernanceSummary {
  mirrors: DataConnectionSourceMirrorHealthSummary;
  schemaReviews: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    superseded: number;
    changed: number;
    latestPendingRequestedAt?: string;
    latestDecidedAt?: string;
  };
  schemaSnapshots: {
    total: number;
    changed: number;
    unchanged: number;
    firstSeen: number;
    artifactCount: number;
    fieldCount: number;
    latestRecordedAt?: string;
  };
}

export interface DataConnectionSourceMirrorGovernanceResponse {
  ok: boolean;
  kind: "data_connection_source_mirror_governance";
  generatedAt: string;
  health: {
    status: DataConnectionSourceMirrorHealthStatus;
    staleAfterSeconds: number;
    reasons: string[];
  };
  kernel: PlatformDatasetKernelMirrorReadModel;
  summary: DataConnectionSourceMirrorGovernanceSummary;
}

export type DataConnectionMirroredDatasetRowOperation = "upsert" | "delete";

export interface DataConnectionMirroredDatasetRowEventRecord {
  eventId: string;
  rowId: string;
  mirrorId: string;
  runId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceInstanceId?: string;
  sourcePrimaryKey: string;
  operation: DataConnectionMirroredDatasetRowOperation;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  contentDigest: string;
  payload: Record<string, unknown>;
  searchText?: string;
  committedAt: string;
  ingestedAt: string;
  deletedAt?: string;
  security?: DataConnectionSourceAccessPolicy;
  diagnostics: string[];
  provenance: {
    provider: "source_mirror";
    registryVersion?: string;
    sourceSystem: string;
    schemaGovernance?: DataConnectionMirrorSchemaGovernance;
  };
}

export interface DataConnectionMirroredDatasetRowRecord {
  rowId: string;
  mirrorId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceInstanceId?: string;
  sourcePrimaryKey: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  contentDigest: string;
  payload: Record<string, unknown>;
  searchText?: string;
  latestEventId: string;
  lastRunId: string;
  active: boolean;
  firstSeenAt: string;
  updatedAt: string;
  deletedAt?: string;
  security?: DataConnectionSourceAccessPolicy;
  diagnostics: string[];
  provenance: {
    provider: "source_mirror";
    registryVersion?: string;
    sourceSystem: string;
    schemaGovernance?: DataConnectionMirrorSchemaGovernance;
  };
}

export interface DataConnectionMirroredDatasetRowListFilters {
  mirrorId?: string;
  rowId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  sourcePrimaryKey?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
  active?: boolean;
}

export interface DataConnectionMirroredDatasetRowCursor {
  updatedAt: string;
  rowId: string;
  mirrorId?: string;
}

export interface DataConnectionMirroredDatasetRowEventListFilters
  extends DataConnectionMirroredDatasetRowListFilters {
  eventIds?: string[];
  runId?: string;
  operation?: DataConnectionMirroredDatasetRowOperation;
}

export interface DataConnectionMirrorSchemaGovernance {
  schemaDigest?: string;
  fieldFingerprint: string;
  artifacts: DataConnectionMirrorSchemaArtifact[];
  publication: {
    mode: "auto_published_projection";
    reviewState: DataConnectionMirrorSchemaReviewState;
    reason: string;
  };
  change?: DataConnectionMirrorSchemaChangeSummary;
  evidence: string[];
}

export type DataConnectionMirrorSchemaReviewState =
  | "published_without_manual_approval"
  | "schema_changed_review_approved"
  | "schema_changed_review_recommended";

export type DataConnectionMirrorSchemaChangeStatus = "first_seen" | "unchanged" | "changed";
export type DataConnectionMirrorSchemaReviewStatus = "pending" | "approved" | "rejected" | "superseded";

export interface DataConnectionMirrorSchemaChangeSummary {
  status: DataConnectionMirrorSchemaChangeStatus;
  changedAt: string;
  previousFieldFingerprint?: string;
  previousSchemaDigest?: string;
  addedFields: string[];
  removedFields: string[];
  changedFields: string[];
}

export interface DataConnectionMirrorSchemaArtifact {
  artifactId: string;
  name: string;
  entityRef?: string;
  fieldCount: number;
  rowCount?: number;
  truncated?: boolean;
  fields: Array<{
    name: string;
    type?: string;
    origin?: string;
    linked?: number;
  }>;
}

export interface DataConnectionMirrorSchemaSnapshotRecord {
  snapshotId: string;
  mirrorId: string;
  runId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId?: string;
  mode: DataConnectionSourceMirrorMode;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaVersion?: string;
  schemaDigest?: string;
  previousSchemaDigest?: string;
  fieldFingerprint: string;
  previousFieldFingerprint?: string;
  change: DataConnectionMirrorSchemaChangeSummary;
  artifacts: DataConnectionMirrorSchemaArtifact[];
  artifactCount: number;
  fieldCount: number;
  recordedAt: string;
  evidence: string[];
  security?: DataConnectionSourceAccessPolicy;
  provenance: {
    provider: "source_mirror_schema_snapshot";
    sourceSystem: string;
    registryVersion?: string;
  };
}

export interface DataConnectionMirrorSchemaReviewRecord {
  reviewId: string;
  mirrorId: string;
  runId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  sourceId: string;
  sourceName: string;
  sourceInstanceId?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
  previousSchemaDigest?: string;
  fieldFingerprint: string;
  previousFieldFingerprint?: string;
  change: DataConnectionMirrorSchemaChangeSummary;
  status: DataConnectionMirrorSchemaReviewStatus;
  requestedAt: string;
  requestedBy?: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionReason?: string;
  datasetKernelRepairReviewId?: string;
  evidence: string[];
  security?: DataConnectionSourceAccessPolicy;
  provenance: {
    provider: "source_mirror_schema_review" | "dataset_kernel_read_plan";
    sourceSystem: string;
    registryVersion?: string;
  };
}

export interface DataConnectionMirrorSchemaReviewCursor {
  requestedAt: string;
  reviewId: string;
}

export interface DataConnectionMirrorSchemaReviewListFilters {
  status?: DataConnectionMirrorSchemaReviewStatus;
  changeStatus?: DataConnectionMirrorSchemaChangeStatus;
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  datasetKernelRepairReviewId?: string;
  schemaDigest?: string;
  fieldFingerprint?: string;
}

export interface DataConnectionMirrorSchemaSnapshotsResponse extends PageEnvelope<DataConnectionMirrorSchemaSnapshotRecord, DataConnectionMirrorSchemaSnapshotCursor> {
    ok: boolean;
    kind: "data_connection_mirror_schema_snapshots";
    generatedAt: string;
    summary: {
        total: number;
        changed: number;
        unchanged: number;
        firstSeen: number;
        artifactCount: number;
        fieldCount: number;
    };
}

export interface DataConnectionMirrorSchemaReviewsResponse extends PageEnvelope<DataConnectionMirrorSchemaReviewRecord, DataConnectionMirrorSchemaReviewCursor> {
    ok: boolean;
    kind: "data_connection_mirror_schema_reviews";
    generatedAt: string;
    summary: {
        total: number;
        pending: number;
        approved: number;
        rejected: number;
        superseded: number;
        changed: number;
        firstSeen: number;
    };
}

export interface DataConnectionMirrorSchemaReviewDecisionRequest {
  decision: "approved" | "rejected";
  decidedBy?: string;
  reason?: string;
}

export interface DataConnectionMirrorSchemaReviewResponse {
  ok: boolean;
  kind: "data_connection_mirror_schema_review";
  generatedAt: string;
  review: DataConnectionMirrorSchemaReviewRecord;
}

export type DataConnectionMirrorStorageReadSurfaceSource =
  | "mirrored_dataset_rows"
  | "governed_dataset_query";

export interface DataConnectionMirrorStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: DataConnectionMirrorStorageReadSurfaceSource;
}

export type DataConnectionDatasetKernelReadPlanAction =
  | "serve_current_view"
  | "refresh_materialization"
  | "repair_projection"
  | "repair_governance"
  | "inspect_ledger";

export type DataConnectionDatasetKernelGovernedReadStatus =
  | "ready"
  | "missing_active_view"
  | "active_view_identity_mismatch"
  | "missing_dataset_transaction"
  | "dataset_transaction_identity_mismatch"
  | "dataset_transaction_not_committed"
  | "dataset_transaction_temporal_mismatch"
  | "missing_projection_ledger"
  | "projection_ledger_mismatch"
  | "missing_schema_governance"
  | "schema_governance_identity_mismatch"
  | "missing_lineage_contract"
  | "lineage_contract_identity_mismatch"
  | "missing_row_events"
  | "row_event_count_mismatch"
  | "row_event_identity_mismatch"
  | "row_event_source_mismatch"
  | "row_event_payload_mismatch"
  | "row_event_operation_mismatch"
  | "row_event_schema_governance_mismatch"
  | "row_event_content_digest_mismatch"
  | "row_event_key_mismatch"
  | "row_event_temporal_mismatch"
  | "row_event_relation_mismatch"
  | "active_view_commit_mismatch"
  | "active_view_content_digest_mismatch"
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
  | "active_view_row_count_mismatch"
  | "lineage_contract_mismatch"
  | (string & {});

export interface DataConnectionDatasetKernelReadPlanDiagnostic {
  kind: "data_connection_dataset_kernel_read_diagnostics";
  planId: string;
  strategy: "governed_active_view";
  datasetId: string;
  generatedAt: string;
  status: DataConnectionDatasetKernelGovernedReadStatus;
  recommendedAction: DataConnectionDatasetKernelReadPlanAction;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
  provider?: string;
}

export interface DataConnectionMirrorStorageKernelMetadata {
  readSurface: DataConnectionMirrorStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: DataConnectionDatasetKernelReadPlanDiagnostic;
}

export interface DataConnectionGovernedDatasetQueryListFilters
  extends DataConnectionMirroredDatasetRowListFilters {
  staleAfterSeconds?: number;
  cursor?: DataConnectionMirroredDatasetRowCursor;
}

export interface DataConnectionMirroredDatasetRowsResponse extends PageEnvelope<DataConnectionMirroredDatasetRowRecord, DataConnectionMirroredDatasetRowCursor> {
    ok: boolean;
    kind: "data_connection_mirrored_dataset_rows";
    generatedAt: string;
    kernel: PlatformDatasetKernelActiveViewReadModel;
    storage: DataConnectionMirrorStorageKernelMetadata;
    summary: {
        total: number;
        active: number;
        deleted: number;
        totalMode?: "exact" | "lower_bound";
    };
}

export interface DataConnectionGovernedDatasetQueryResponse extends PageEnvelope<DataConnectionMirroredDatasetRowRecord, DataConnectionMirroredDatasetRowCursor> {
    ok: boolean;
    kind: "data_connection_governed_dataset_query";
    generatedAt: string;
    governance: {
        health: DataConnectionSourceMirrorGovernanceResponse["health"];
        summary: DataConnectionSourceMirrorGovernanceSummary;
    };
    kernel: PlatformDatasetKernelGovernedReadModel & {
        contractVersion: PlatformDatasetKernelGovernedDatasetView["kernelVersion"];
    };
    storage: DataConnectionMirrorStorageKernelMetadata;
    summary: {
        total: number;
        active: number;
        deleted: number;
        mirrors: number;
        staleMirrors: number;
        pendingSchemaReviews: number;
        changedSchemaReviews: number;
        changedSchemaSnapshots: number;
        artifactCount: number;
        fieldCount: number;
        latestRowUpdatedAt?: string;
        latestGovernanceAt?: string;
    };
}

export interface DataConnectionMirroredDatasetRowEventsResponse {
  ok: boolean;
  kind: "data_connection_mirrored_dataset_row_events";
  generatedAt: string;
  events: DataConnectionMirroredDatasetRowEventRecord[];
  kernel: PlatformDatasetKernelRowEventReadModel;
  summary: {
    total: number;
    upserted: number;
    deleted: number;
    latestCommittedAt?: string;
  };
}

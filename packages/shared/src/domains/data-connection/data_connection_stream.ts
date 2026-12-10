import type { DataConnectionContinuousCheckpointKind } from "./data_connection_core.js";
import type { PageEnvelope } from "../../pagination.js";

export type DataConnectionStreamStatus =
  | "configured"
  | "running"
  | "paused"
  | "stopped"
  | "blocked";

export type DataConnectionStreamCompression =
  | "none"
  | "gzip"
  | "snappy"
  | "zstd"
  | "lz4";

export type DataConnectionStreamStorageTier = "hot" | "cold";

export type DataConnectionStreamPartitionCheckpointStatus =
  | "ready"
  | "running"
  | "replay_required"
  | "paused"
  | "stopped"
  | "blocked";

export interface DataConnectionStreamSchemaField {
  name: string;
  type: string;
  nullable: boolean;
}

export type DataConnectionStreamSourceBinding = {
  kind: "redis_stream";
  streamKey: string;
  consumerGroup: string;
} | {
  kind: "edge_gateway";
  gatewayId: string;
  protocol: "https_batch";
} | {
  kind: "postgres_cdc";
  slot: string;
  schema: string;
  table: string;
};

export interface DataConnectionStreamDefinitionRecord {
  streamId: string;
  projectId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  sourceBinding: DataConnectionStreamSourceBinding;
  name: string;
  status: DataConnectionStreamStatus;
  partitionCount: number;
  compression: DataConnectionStreamCompression;
  schemaMode: "inferred" | "explicit";
  schemaDigest: string;
  schema: DataConnectionStreamSchemaField[];
  hotRetentionSeconds: number;
  createdAt: string;
  updatedAt: string;
}

export interface DataConnectionStreamRecord {
  recordId: string;
  streamId: string;
  projectId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  partitionId: number;
  checkpointKind: DataConnectionContinuousCheckpointKind;
  checkpointScope?: string;
  sourceCheckpoint: string;
  sourceEventId?: string;
  /** Database-assigned, per-stream append order used for deterministic forward replay. */
  appendSequence?: string;
  schemaDigest: string;
  payload: Record<string, unknown>;
  storageTier: DataConnectionStreamStorageTier;
  receivedAt: string;
  archivedAt?: string;
  archiveId?: string;
}

export type DataConnectionStreamArchiveFormat = "jsonl_v1";

export interface DataConnectionStreamArchiveManifestRecord {
  archiveId: string;
  streamId: string;
  projectId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  blobRef: string;
  blobBackend: "local-fs" | "s3" | "oss";
  format: DataConnectionStreamArchiveFormat;
  sha256: string;
  sizeBytes: number;
  recordCount: number;
  firstReceivedAt: string;
  lastReceivedAt: string;
  createdAt: string;
}

export interface DataConnectionStreamPartitionCheckpointRecord {
  streamId: string;
  projectId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  partitionId: number;
  checkpointKind: DataConnectionContinuousCheckpointKind;
  checkpointScope?: string;
  sourceCheckpoint: string;
  status: DataConnectionStreamPartitionCheckpointStatus;
  leaseOwner?: string;
  leaseExpiresAt?: string;
  consecutiveFailures: number;
  lastError?: string;
  updatedAt: string;
}

export interface DataConnectionStreamDefinitionListFilters {
  projectId: string;
  streamId?: string;
  resourceId?: string;
  sourceId?: string;
  syncId?: string;
  status?: DataConnectionStreamStatus;
  /** Bounded control-plane read; callers that need more must use a paged API. */
  limit?: number;
}

export interface DataConnectionStreamRecordListFilters {
  projectId: string;
  streamId: string;
  partitionId?: number;
  checkpointScope?: string;
  storageTier?: DataConnectionStreamStorageTier;
  receivedAtOrAfter?: string;
  receivedAtBefore?: string;
}

export interface DataConnectionStreamRecordCursor {
  receivedAt: string;
  recordId: string;
}

export interface DataConnectionStreamRecordPage
  extends PageEnvelope<DataConnectionStreamRecord, DataConnectionStreamRecordCursor> {}

export interface DataConnectionStreamReplayCursor {
  appendSequence: string;
}

export interface DataConnectionStreamReplayPage
  extends PageEnvelope<DataConnectionStreamRecord, DataConnectionStreamReplayCursor> {}

export interface DataConnectionStreamCheckpointListFilters {
  projectId: string;
  streamId: string;
  partitionId?: number;
  checkpointScope?: string;
  status?: DataConnectionStreamPartitionCheckpointStatus;
}

export type DataConnectionStreamHealthStatus = "healthy" | "attention" | "critical";

export interface DataConnectionStreamHealthResponse {
  ok: true;
  kind: "data_connection_stream_health";
  generatedAt: string;
  projectId: string;
  streamId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  localWorkerAttached: boolean;
  health: {
    status: DataConnectionStreamHealthStatus;
    reasons: string[];
  };
  summary: {
    definitionStatus: DataConnectionStreamStatus;
    totalPartitions: number;
    ready: number;
    running: number;
    replayRequired: number;
    paused: number;
    stopped: number;
    blocked: number;
    activeLeases: number;
    expiredLeases: number;
    maxConsecutiveFailures: number;
    latestCheckpointAt?: string;
  };
}

export type DataConnectionStreamAlertSeverity = "attention" | "critical";
export type DataConnectionStreamAlertAction = "opened" | "updated" | "resolved";
export type DataConnectionStreamAlertNotificationAction = "opened" | "resolved";

export interface DataConnectionStreamAlertRecord {
  alertId: string;
  projectId: string;
  streamId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  status: "active" | "resolved";
  severity: DataConnectionStreamAlertSeverity;
  reasons: string[];
  openedAt: string;
  changedAt: string;
  resolvedAt?: string;
}

export interface DataConnectionStreamAlertEventRecord {
  eventId: string;
  alertId: string;
  projectId: string;
  streamId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  action: DataConnectionStreamAlertAction;
  severity: DataConnectionStreamAlertSeverity;
  reasons: string[];
  timestamp: string;
}

export interface DataConnectionStreamAlertSubscriptionRecord {
  subscriptionId: string;
  projectId: string;
  streamId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  userId: string;
  enabled: boolean;
  minimumSeverity: DataConnectionStreamAlertSeverity;
  notifyOn: DataConnectionStreamAlertNotificationAction[];
  createdAt: string;
  updatedAt: string;
}

export interface DataConnectionStreamAlertSubscriptionUpsertRequest {
  enabled: boolean;
  minimumSeverity?: DataConnectionStreamAlertSeverity;
  notifyOn?: DataConnectionStreamAlertNotificationAction[];
}

export interface DataConnectionStreamAlertNotificationRecord {
  notificationId: string;
  subscriptionId: string;
  alertId: string;
  eventId: string;
  projectId: string;
  streamId: string;
  resourceId: string;
  sourceId: string;
  syncId: string;
  userId: string;
  channel: "foundry_inbox";
  subject: string;
  body: string;
  severity: DataConnectionStreamAlertSeverity;
  action: DataConnectionStreamAlertNotificationAction;
  deliveredAt: string;
}

export interface DataConnectionStreamAlertsResponse {
  ok: true;
  kind: "data_connection_stream_alerts";
  generatedAt: string;
  health: DataConnectionStreamHealthResponse;
  alerts: DataConnectionStreamAlertRecord[];
  events: DataConnectionStreamAlertEventRecord[];
  subscriptions: DataConnectionStreamAlertSubscriptionRecord[];
  notifications: DataConnectionStreamAlertNotificationRecord[];
}

export interface DataConnectionStreamAlertSubscriptionResponse {
  ok: true;
  kind: "data_connection_stream_alert_subscription";
  generatedAt: string;
  subscription: DataConnectionStreamAlertSubscriptionRecord;
}

export interface DataConnectionStreamAlertReconcileResponse {
  ok: true;
  kind: "data_connection_stream_alert_reconcile";
  generatedAt: string;
  alert?: DataConnectionStreamAlertRecord;
  event?: DataConnectionStreamAlertEventRecord;
  notifications: DataConnectionStreamAlertNotificationRecord[];
}

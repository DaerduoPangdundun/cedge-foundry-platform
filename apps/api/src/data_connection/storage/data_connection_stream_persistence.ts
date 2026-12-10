import type {
  DataConnectionStreamAlertEventRecord,
  DataConnectionStreamAlertNotificationRecord,
  DataConnectionStreamAlertRecord,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamCheckpointListFilters,
  DataConnectionStreamDefinitionListFilters,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamPartitionCheckpointRecord,
  DataConnectionStreamRecord,
  DataConnectionStreamRecordCursor,
  DataConnectionStreamRecordListFilters,
  DataConnectionStreamRecordPage,
  DataConnectionStreamReplayCursor,
  DataConnectionStreamReplayPage
} from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface DataConnectionStreamDefinitionUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.stream-definition.upsert";
  namespace: string;
  definition: DataConnectionStreamDefinitionRecord;
}

/**
 * Records and their committed source positions are written in the same
 * persistence batch. A consumer must never acknowledge a source position
 * before this operation commits.
 */
export interface DataConnectionStreamRecordsAppendOperation extends PlatformTenantScope {
  kind: "data-connection.stream-records.append";
  namespace: string;
  records: DataConnectionStreamRecord[];
  checkpoints: DataConnectionStreamPartitionCheckpointRecord[];
}

export interface DataConnectionStreamRecordsArchiveOperation extends PlatformTenantScope {
  kind: "data-connection.stream-records.archive";
  namespace: string;
  projectId: string;
  streamId: string;
  recordIds: string[];
  archivedAt: string;
  manifest: DataConnectionStreamArchiveManifestRecord;
}

export interface DataConnectionStreamAlertUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.stream-alert.upsert";
  namespace: string;
  alert: DataConnectionStreamAlertRecord;
  event?: DataConnectionStreamAlertEventRecord;
}

export interface DataConnectionStreamAlertSubscriptionUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.stream-alert-subscription.upsert";
  namespace: string;
  subscription: DataConnectionStreamAlertSubscriptionRecord;
}

export interface DataConnectionStreamAlertNotificationUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.stream-alert-notification.upsert";
  namespace: string;
  notification: DataConnectionStreamAlertNotificationRecord;
}

export interface DataConnectionStreamAlertFilters extends PlatformTenantScope {
  projectId?: string;
  streamId?: string;
  resourceId?: string;
  sourceId?: string;
  syncId?: string;
  userId?: string;
  status?: "active" | "resolved";
  enabled?: boolean;
}

export interface DataConnectionStreamRecordPageOptions
  extends DataConnectionStreamRecordListFilters {
  limit?: number;
  cursor?: DataConnectionStreamRecordCursor;
  sourcePositions?: {
    kind: DataConnectionStreamRecord["checkpointKind"];
    checkpoints: readonly string[];
  };
}

export interface DataConnectionStreamReplayPageOptions
  extends DataConnectionStreamRecordListFilters {
  limit?: number;
  cursor?: DataConnectionStreamReplayCursor;
}

export interface DataConnectionStreamPersistence {
  getDefinition(
    namespace: string,
    streamId: string,
    filters: DataConnectionStreamDefinitionListFilters & PlatformTenantScope
  ): Promise<DataConnectionStreamDefinitionRecord | null>;
  listDefinitions(
    namespace: string,
    filters: DataConnectionStreamDefinitionListFilters & PlatformTenantScope
  ): Promise<DataConnectionStreamDefinitionRecord[]>;
  listRecordsPage(
    namespace: string,
    options: DataConnectionStreamRecordPageOptions & PlatformTenantScope
  ): Promise<DataConnectionStreamRecordPage>;
  listReplayPage(
    namespace: string,
    options: DataConnectionStreamReplayPageOptions & PlatformTenantScope
  ): Promise<DataConnectionStreamReplayPage>;
  getArchiveManifest(
    namespace: string,
    archiveId: string,
    filters: {
      projectId: string;
      streamId: string;
    } & PlatformTenantScope
  ): Promise<DataConnectionStreamArchiveManifestRecord | null>;
  listArchiveManifests(
    namespace: string,
    filters: {
      projectId: string;
      streamId: string;
    } & PlatformTenantScope
  ): Promise<DataConnectionStreamArchiveManifestRecord[]>;
  listCheckpoints(
    namespace: string,
    filters: DataConnectionStreamCheckpointListFilters & PlatformTenantScope
  ): Promise<DataConnectionStreamPartitionCheckpointRecord[]>;
  listAlerts(
    namespace: string,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertRecord[]>;
  listAlertEvents(
    namespace: string,
    limit: number,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertEventRecord[]>;
  listAlertSubscriptions(
    namespace: string,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertSubscriptionRecord[]>;
  listAlertNotifications(
    namespace: string,
    limit: number,
    filters: DataConnectionStreamAlertFilters
  ): Promise<DataConnectionStreamAlertNotificationRecord[]>;
}

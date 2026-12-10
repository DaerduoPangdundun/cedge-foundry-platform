import type {
  DataConnectionOperationCursor,
  DataConnectionOperationRecord,
  DataConnectionOperationType,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewListFilters,
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionMirrorSchemaSnapshotListFilters,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointListFilters,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceAccessRecord,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorGovernanceListFilters,
  DataConnectionSourceMirrorGovernanceSummary,
  DataConnectionSourceMirrorHealthListFilters,
  DataConnectionSourceMirrorHealthSummary,
  DataConnectionSourceMirrorListFilters,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunListFilters,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSyncScheduleCursor,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncRunCursor,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionSyncSnapshotCursor,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope, DataConnectionTenantScope } from "../scope/project_scope.js";

export type {
  DataConnectionOperationCursor,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSyncRunCursor,
  DataConnectionSyncScheduleCursor,
  DataConnectionSyncSnapshotCursor
} from "#shared/data-connection";

export interface DataConnectionMirrorSchemaReviewFilters
  extends DataConnectionProjectScope, DataConnectionMirrorSchemaReviewListFilters {}

export interface DataConnectionMirrorSchemaSnapshotFilters
  extends DataConnectionProjectScope, DataConnectionMirrorSchemaSnapshotListFilters {}

export interface DataConnectionSourceMirrorFilters
  extends DataConnectionProjectScope, DataConnectionSourceMirrorListFilters {}

export interface DataConnectionSourceMirrorRunFilters
  extends DataConnectionProjectScope, DataConnectionSourceMirrorRunListFilters {}

export interface DataConnectionSourceMirrorRunPageOptions extends DataConnectionSourceMirrorRunFilters {
  limit?: number;
  cursor?: DataConnectionSourceMirrorRunCursor;
}

export interface DataConnectionSourceMirrorRunPage {
  runs: DataConnectionSourceMirrorRunRecord[];
  nextCursor?: DataConnectionSourceMirrorRunCursor;
}

export type DataConnectionSourceMirrorRunSummary = DataConnectionSourceMirrorRunsResponse["summary"];
export type DataConnectionMirrorSchemaReviewSummary = DataConnectionMirrorSchemaReviewsResponse["summary"];
export type DataConnectionSyncScheduleSummary = DataConnectionSyncSchedulesResponse["summary"];
export type DataConnectionSyncScheduleHealthSummary = NonNullable<DataConnectionSourceMirrorHealthSummary["syncSchedules"]>;

export interface DataConnectionSyncScheduleSummaryOptions extends DataConnectionProjectScope {
  dueAtOrBefore: string;
}

export interface DataConnectionSyncScheduleHealthSummaryOptions extends DataConnectionProjectScope {
  dueAtOrBefore: string;
  sourceId?: string;
  authorizedSourceIds?: string[];
}

export interface DataConnectionSourceMirrorCheckpointFilters
  extends DataConnectionProjectScope, DataConnectionSourceMirrorCheckpointListFilters {}

export interface DataConnectionSourceMirrorCheckpointCursorResolutionOptions
  extends DataConnectionSourceMirrorCheckpointFilters {
  targetObjectTypeIds?: string[];
}

export interface DataConnectionSourceMirrorCheckpointCursorResolution {
  cursor?: string;
  ambiguous: boolean;
  matchedDistinctCursors: number;
}

export interface DataConnectionSourceMirrorHealthFilters
  extends DataConnectionProjectScope, DataConnectionSourceMirrorHealthListFilters {
  global?: boolean;
}

export interface DataConnectionSourceMirrorAlertFilters extends DataConnectionProjectScope {
  sourceId?: string;
  resourceId?: string;
  resourceType?: string;
  userId?: string;
}

export interface DataConnectionSourceMirrorGovernanceFilters
  extends DataConnectionProjectScope, DataConnectionSourceMirrorGovernanceListFilters {
  global?: boolean;
}

export interface DataConnectionSyncSnapshotFilters extends DataConnectionProjectScope {
  snapshotId?: string;
  sourceId?: string;
  syncId?: string;
}

export interface DataConnectionOperationPageOptions extends DataConnectionProjectScope {
  limit?: number;
  cursor?: DataConnectionOperationCursor;
  operationType?: DataConnectionOperationType;
}

export interface DataConnectionOperationPage {
  operations: DataConnectionOperationRecord[];
  nextCursor?: DataConnectionOperationCursor;
}

export interface DataConnectionOperationUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.operation.upsert";
  namespace: string;
  operation: DataConnectionOperationRecord;
}

export interface DataConnectionSyncRunUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.sync-run.upsert";
  namespace: string;
  run: DataConnectionSyncRunRecord;
}

export interface DataConnectionSyncSnapshotUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.sync-snapshot.upsert";
  namespace: string;
  snapshot: DataConnectionSyncSnapshot;
}

export interface DataConnectionSyncScheduleUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.sync-schedule.upsert";
  namespace: string;
  schedule: DataConnectionSyncScheduleRecord;
}

export interface DataConnectionSyncScheduleDeleteOperation extends PlatformTenantScope {
  kind: "data-connection.sync-schedule.delete";
  namespace: string;
  scheduleId: string;
}

export interface DataConnectionSyncRunPageOptions extends DataConnectionProjectScope {
  limit?: number;
  cursor?: DataConnectionSyncRunCursor;
  sourceId?: string;
  syncId?: string;
}

export interface DataConnectionSyncRunPage {
  runs: DataConnectionSyncRunRecord[];
  nextCursor?: DataConnectionSyncRunCursor;
}

export interface DataConnectionSyncSnapshotPageOptions extends DataConnectionSyncSnapshotFilters {
  limit?: number;
  cursor?: DataConnectionSyncSnapshotCursor;
}

export interface DataConnectionSyncSnapshotPage {
  total: number;
  totalMode: "exact" | "lower_bound";
  snapshots: DataConnectionSyncSnapshot[];
  nextCursor?: DataConnectionSyncSnapshotCursor;
}

export interface DataConnectionSyncSchedulePageOptions extends DataConnectionProjectScope {
  limit?: number;
  cursor?: DataConnectionSyncScheduleCursor;
  sourceId?: string;
  syncId?: string;
  status?: DataConnectionSyncScheduleRecord["status"];
  dueAtOrBefore?: string;
}

export interface DataConnectionSyncSchedulePage {
  schedules: DataConnectionSyncScheduleRecord[];
  nextCursor?: DataConnectionSyncScheduleCursor;
}

export type DataConnectionBackgroundWorkerKind = "sync-schedules" | "source-mirrors";

export type DataConnectionBackgroundScopeReader = (options: {
  limit: number;
  cursor?: DataConnectionTenantScope;
}) => Promise<{
  scopes: DataConnectionTenantScope[];
  nextCursor?: DataConnectionTenantScope;
}>;

export interface DataConnectionSourceMirrorUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror.upsert";
  namespace: string;
  mirror: DataConnectionSourceMirrorRecord;
}

export interface DataConnectionSourceMirrorRunUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror-run.upsert";
  namespace: string;
  run: DataConnectionSourceMirrorRunRecord;
}

export interface DataConnectionSourceMirrorCheckpointUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror-checkpoint.upsert";
  namespace: string;
  checkpoint: DataConnectionSourceMirrorCheckpointRecord;
  expectedCheckpoint?: DataConnectionSourceMirrorCheckpointRecord;
  fromRun?: true;
}

export interface DataConnectionSourceMirrorAlertUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror-alert.upsert";
  namespace: string;
  alert: DataConnectionSourceMirrorAlertRecord;
  event?: DataConnectionSourceMirrorAlertEventRecord;
}

export interface DataConnectionSourceMirrorAlertSubscriptionUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror-alert-subscription.upsert";
  namespace: string;
  subscription: DataConnectionSourceMirrorAlertSubscriptionRecord;
}

export interface DataConnectionSourceMirrorAlertNotificationUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.source-mirror-alert-notification.upsert";
  namespace: string;
  notification: DataConnectionSourceMirrorAlertNotificationRecord;
}

export interface DataConnectionSourceMirrorPageOptions extends DataConnectionSourceMirrorFilters {
  limit?: number;
  cursor?: DataConnectionSourceMirrorCursor;
}

export interface DataConnectionSourceMirrorPage {
  mirrors: DataConnectionSourceMirrorRecord[];
  nextCursor?: DataConnectionSourceMirrorCursor;
}

export interface DataConnectionSourceMirrorCheckpointPageOptions extends DataConnectionSourceMirrorCheckpointFilters {
  limit?: number;
  cursor?: DataConnectionSourceMirrorCheckpointCursor;
  runnableDueAtOrBefore?: string;
}

export interface DataConnectionSourceMirrorCheckpointPage {
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[];
  nextCursor?: DataConnectionSourceMirrorCheckpointCursor;
}

export interface DataConnectionMirrorSchemaSnapshotPageOptions extends DataConnectionMirrorSchemaSnapshotFilters {
  limit?: number;
  cursor?: DataConnectionMirrorSchemaSnapshotCursor;
}

export interface DataConnectionMirrorSchemaSnapshotPage {
  snapshots: DataConnectionMirrorSchemaSnapshotRecord[];
  nextCursor?: DataConnectionMirrorSchemaSnapshotCursor;
}

export interface DataConnectionMirrorSchemaReviewPageOptions extends DataConnectionMirrorSchemaReviewFilters {
  limit?: number;
  cursor?: DataConnectionMirrorSchemaReviewCursor;
}

export interface DataConnectionMirrorSchemaReviewPage {
  reviews: DataConnectionMirrorSchemaReviewRecord[];
  nextCursor?: DataConnectionMirrorSchemaReviewCursor;
}

export interface DataConnectionMirrorSchemaReviewUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.mirror-schema-review.upsert";
  namespace: string;
  review: DataConnectionMirrorSchemaReviewRecord;
}

export interface DataConnectionMirrorSchemaSnapshotUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.mirror-schema-snapshot.upsert";
  namespace: string;
  snapshot: DataConnectionMirrorSchemaSnapshotRecord;
}

export interface DataConnectionWriteBackProposalUpsertOperation extends PlatformTenantScope {
  kind: "data-connection.writeback-proposal.upsert";
  namespace: string;
  proposal: DataConnectionWriteBackProposalRecord;
  expectedExecutionDispatchId?: string;
}

export interface DataConnectionWriteBackProposalCursor {
  createdAt: string;
  proposalId: string;
}

export interface DataConnectionWriteBackProposalPageOptions extends DataConnectionProjectScope {
  limit?: number;
  cursor?: DataConnectionWriteBackProposalCursor;
}

export interface DataConnectionWriteBackProposalPage {
  proposals: DataConnectionWriteBackProposalRecord[];
  nextCursor?: DataConnectionWriteBackProposalCursor;
}

export interface DataConnectionWriteBackProposalSummaryOptions extends DataConnectionProjectScope {
  now: string;
}

export interface DataConnectionWriteBackProposalCandidateOptions extends DataConnectionProjectScope {
  limit?: number;
  dueAt: string;
  selection: "runnable" | "non_runnable";
}

export interface DataConnectionAuditPersistence {
  listBackgroundScopesPage?(
    namespace: string,
    kind: DataConnectionBackgroundWorkerKind,
    options: Parameters<DataConnectionBackgroundScopeReader>[0]
  ): ReturnType<DataConnectionBackgroundScopeReader>;
  listSourceAccesses(
    namespace: string,
    limit: number,
    filters: DataConnectionProjectScope & { actor: string; projectId: string }
  ): Promise<DataConnectionSourceAccessRecord[]>;
  upsertSourceAccess(
    namespace: string,
    access: DataConnectionSourceAccessRecord,
    scope?: PlatformTenantScope
  ): Promise<void>;
  getWriteBackProposal(
    namespace: string,
    proposalId: string,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalRecord | null>;
  listWriteBackProposalsPage(
    namespace: string,
    options?: DataConnectionWriteBackProposalPageOptions
  ): Promise<DataConnectionWriteBackProposalPage>;
  summarizeWriteBackProposals(
    namespace: string,
    options: DataConnectionWriteBackProposalSummaryOptions
  ): Promise<DataConnectionWriteBackProposalQueueSummary>;
  listWriteBackProposalCandidates(
    namespace: string,
    options: DataConnectionWriteBackProposalCandidateOptions
  ): Promise<DataConnectionWriteBackProposalRecord[]>;
  listOperationsPage(
    namespace: string,
    options?: DataConnectionOperationPageOptions
  ): Promise<DataConnectionOperationPage>;
  listSyncRunsPage(
    namespace: string,
    options?: DataConnectionSyncRunPageOptions
  ): Promise<DataConnectionSyncRunPage>;
  listSyncSnapshotsPage(
    namespace: string,
    options?: DataConnectionSyncSnapshotPageOptions
  ): Promise<DataConnectionSyncSnapshotPage>;
  listSyncSchedulesPage(
    namespace: string,
    options?: DataConnectionSyncSchedulePageOptions
  ): Promise<DataConnectionSyncSchedulePage>;
  summarizeSyncSchedules(
    namespace: string,
    options: DataConnectionSyncScheduleSummaryOptions
  ): Promise<DataConnectionSyncScheduleSummary>;
  summarizeSyncScheduleHealth(
    namespace: string,
    options: DataConnectionSyncScheduleHealthSummaryOptions
  ): Promise<DataConnectionSyncScheduleHealthSummary>;
  getSyncSchedule(
    namespace: string,
    scheduleId: string,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSyncScheduleRecord | null>;
  listSourceMirrors(
    namespace: string,
    limit?: number,
    filters?: DataConnectionSourceMirrorFilters
  ): Promise<DataConnectionSourceMirrorRecord[]>;
  listSourceMirrorsPage(
    namespace: string,
    options?: DataConnectionSourceMirrorPageOptions
  ): Promise<DataConnectionSourceMirrorPage>;
  summarizeSourceMirrorHealth(
    namespace: string,
    filters?: DataConnectionSourceMirrorHealthFilters
  ): Promise<DataConnectionSourceMirrorHealthSummary>;
  summarizeSourceMirrorGovernance(
    namespace: string,
    filters?: DataConnectionSourceMirrorGovernanceFilters
  ): Promise<DataConnectionSourceMirrorGovernanceSummary>;
  getSourceMirror(
    namespace: string,
    mirrorId: string,
    filters?: DataConnectionSourceMirrorFilters
  ): Promise<DataConnectionSourceMirrorRecord | null>;
  getMirrorSchemaReview(
    namespace: string,
    reviewId: string,
    filters?: DataConnectionMirrorSchemaReviewFilters
  ): Promise<DataConnectionMirrorSchemaReviewRecord | null>;
  listMirrorSchemaReviewsPage(
    namespace: string,
    options?: DataConnectionMirrorSchemaReviewPageOptions
  ): Promise<DataConnectionMirrorSchemaReviewPage>;
  summarizeMirrorSchemaReviews(
    namespace: string,
    filters?: DataConnectionMirrorSchemaReviewFilters
  ): Promise<DataConnectionMirrorSchemaReviewSummary>;
  listMirrorSchemaSnapshots(
    namespace: string,
    limit?: number,
    filters?: DataConnectionMirrorSchemaSnapshotFilters
  ): Promise<DataConnectionMirrorSchemaSnapshotRecord[]>;
  listMirrorSchemaSnapshotsPage(
    namespace: string,
    options?: DataConnectionMirrorSchemaSnapshotPageOptions
  ): Promise<DataConnectionMirrorSchemaSnapshotPage>;
  listSourceMirrorRunsPage(
    namespace: string,
    options?: DataConnectionSourceMirrorRunPageOptions
  ): Promise<DataConnectionSourceMirrorRunPage>;
  summarizeSourceMirrorRuns(
    namespace: string,
    filters?: DataConnectionSourceMirrorRunFilters
  ): Promise<DataConnectionSourceMirrorRunSummary>;
  listSourceMirrorCheckpointsPage(
    namespace: string,
    options?: DataConnectionSourceMirrorCheckpointPageOptions
  ): Promise<DataConnectionSourceMirrorCheckpointPage>;
  getSourceMirrorCheckpoint(
    namespace: string,
    checkpointId: string,
    filters?: DataConnectionSourceMirrorCheckpointFilters
  ): Promise<DataConnectionSourceMirrorCheckpointRecord | null>;
  resolveSourceMirrorCheckpointCursor(
    namespace: string,
    options: DataConnectionSourceMirrorCheckpointCursorResolutionOptions
  ): Promise<DataConnectionSourceMirrorCheckpointCursorResolution>;
  listSourceMirrorAlerts?(
    namespace: string,
    filters?: DataConnectionSourceMirrorAlertFilters
  ): Promise<DataConnectionSourceMirrorAlertRecord[]>;
  listSourceMirrorAlertEvents?(
    namespace: string,
    limit?: number,
    filters?: DataConnectionSourceMirrorAlertFilters
  ): Promise<DataConnectionSourceMirrorAlertEventRecord[]>;
  listSourceMirrorAlertSubscriptions?(
    namespace: string,
    filters?: DataConnectionSourceMirrorAlertFilters
  ): Promise<DataConnectionSourceMirrorAlertSubscriptionRecord[]>;
  listSourceMirrorAlertNotifications?(
    namespace: string,
    limit?: number,
    filters?: DataConnectionSourceMirrorAlertFilters
  ): Promise<DataConnectionSourceMirrorAlertNotificationRecord[]>;
}

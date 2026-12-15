import type { DataConnectionConnectorArtifactRow } from "./connectors/connector_artifact_store.js";
import type {
  DataConnectionOperationRequest,
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentHeartbeatResponse,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorAgentRegistrationResponse,
  DataConnectionConnectorAgentsResponse,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionGovernedDatasetQueryListFilters,
  DataConnectionGovernedDatasetQueryResponse,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowEventListFilters,
  DataConnectionMirroredDatasetRowEventsResponse,
  DataConnectionMirroredDatasetRowListFilters,
  DataConnectionMirroredDatasetRowsResponse,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewListFilters,
  DataConnectionMirrorSchemaReviewResponse,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionMirrorSchemaSnapshotListFilters,
  DataConnectionMirrorSchemaSnapshotsResponse,
  DataConnectionRegistryResponse,
  DataConnectionSourceHealthRecordsResponse,
  DataConnectionSourceAccessResponse,
  DataConnectionSourceAccessesResponse,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorCheckpointControlResponse,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointListFilters,
  DataConnectionSourceMirrorCheckpointsResponse,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertReconcileResponse,
  DataConnectionSourceMirrorAlertSubscriptionResponse,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorGovernanceListFilters,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionSourceMirrorHealthListFilters,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorListFilters,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunListFilters,
  DataConnectionSourceMirrorRunResponse,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourceMirrorsResponse,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourceCredentialsResponse,
  DataConnectionSourceInstancesResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncScheduleDeleteResponse,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse,
  DataConnectionSyncSnapshotsResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalDrainResponse,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalReconcileRequest,
  DataConnectionWriteBackProposalResponse,
  DataConnectionWriteBackProposalsResponse
} from "#shared/data-connection";
import type { DataConnectionSourceMirrorAlertSweepResponse } from "./sync/source_mirror_alerts.js";
import type { DataConnectionConnectorExecutionBudget } from "./connectors/execution_budget.js";
import type { SchedulePrincipalResolver } from "./sync/scheduled_mirror_requester.js";
import type {
  DataConnectionConnectorAgentListScope,
  DataConnectionOperationListScope,
  DataConnectionProjectScope,
  DataConnectionSyncScheduleListScope,
  DataConnectionSyncSnapshotListScope,
  DataConnectionSyncRunListScope
} from "./scope/project_scope.js";

export interface DataConnectionMirrorSchemaReviewScope
  extends DataConnectionProjectScope, DataConnectionMirrorSchemaReviewListFilters {
  cursor?: DataConnectionMirrorSchemaReviewCursor;
}

export interface DataConnectionMirrorSchemaSnapshotScope
  extends DataConnectionProjectScope, DataConnectionMirrorSchemaSnapshotListFilters {
  cursor?: DataConnectionMirrorSchemaSnapshotCursor;
}

export interface DataConnectionMirroredDatasetRowScope
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowListFilters {
  cursor?: DataConnectionMirroredDatasetRowCursor;
}

export interface DataConnectionMirroredDatasetRowEventScope
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowEventListFilters {}

export interface DataConnectionGovernedDatasetQueryScope
  extends DataConnectionProjectScope, DataConnectionGovernedDatasetQueryListFilters {}

export interface DataConnectionSourceMirrorScope
  extends DataConnectionProjectScope, DataConnectionSourceMirrorListFilters {
  cursor?: DataConnectionSourceMirrorCursor;
}

export interface DataConnectionSourceMirrorRunScope
  extends DataConnectionProjectScope, DataConnectionSourceMirrorRunListFilters {
  cursor?: DataConnectionSourceMirrorRunCursor;
}

export interface DataConnectionSourceMirrorCheckpointScope
  extends DataConnectionProjectScope, DataConnectionSourceMirrorCheckpointListFilters {
  cursor?: DataConnectionSourceMirrorCheckpointCursor;
}

export interface DataConnectionSourceMirrorHealthScope
  extends DataConnectionProjectScope, DataConnectionSourceMirrorHealthListFilters {
  global?: boolean;
}

export interface DataConnectionSourceMirrorAlertScope extends DataConnectionProjectScope {
  projectId: string;
  sourceId: string;
  resourceId?: string;
  resourceType?: string;
}

export interface DataConnectionSourceMirrorGovernanceScope
  extends DataConnectionProjectScope, DataConnectionSourceMirrorGovernanceListFilters {
  global?: boolean;
}

export interface DataConnectionExecutionOptions {
  /** Trusted native caller reauthorization, never supplied by HTTP or tool arguments. */
  authorize?: () => Promise<void>;
  authorizeWebhookDispatch?: () => Promise<void>;
  authorityRevision?: string;
  signal?: AbortSignal;
  budget?: DataConnectionConnectorExecutionBudget;
  /** Applied only by governed schedule drains; direct/manual runs remain unchanged. */
  operationalPolicy?: DataConnectionSyncScheduleOperationalPolicy;
}

export interface DataConnectionService {
  registry(filters?: DataConnectionProjectScope): Promise<DataConnectionRegistryResponse>;
  /** Native compiler metadata selection, not an authorization grant. */
  readCodeDependencyRegistry?(sourceRids: readonly string[], filters: DataConnectionProjectScope): Promise<DataConnectionRegistryResponse>;
  listSourceAccesses?(limit: number, filters?: DataConnectionProjectScope): Promise<DataConnectionSourceAccessesResponse>;
  recordSourceAccess?(sourceId: string, filters?: DataConnectionProjectScope): Promise<DataConnectionSourceAccessResponse | null>;
  discoverSources?(request?: DataConnectionProjectScope & {
    sourceId?: string;
    sourceTypeId?: string;
    query?: string;
    limit?: number;
    requestedBy?: string;
  }): Promise<DataConnectionConnectorDiscoverSourcesResponse>;
  listSourceInstances?(filters?: DataConnectionProjectScope): Promise<DataConnectionSourceInstancesResponse>;
  listSourceHealthRecords?(limit: number, filters?: DataConnectionProjectScope): Promise<DataConnectionSourceHealthRecordsResponse>;
  listSourceCredentials?(filters?: DataConnectionProjectScope): Promise<DataConnectionSourceCredentialsResponse>;
  rotateSourceCredential?(
    request: DataConnectionSourceCredentialRotateRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceCredentialRotateResponse>;
  deleteSourceCredential?(sourceId: string, filters?: DataConnectionProjectScope): Promise<boolean>;
  deleteSourceSyncSchedules?(sourceId: string, filters?: DataConnectionProjectScope): Promise<number>;
  sourceSchema(sourceId: string, filters?: DataConnectionProjectScope): Promise<DataConnectionSourceSchemaResponse | null>;
  sourcePreview(
    sourceId: string,
    request?: DataConnectionSourcePreviewRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourcePreviewResponse | null>;
  syncPreview?(
    syncId: string,
    request?: DataConnectionSourcePreviewRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourcePreviewResponse | null>;
  connectorObjectSchema?(
    objectRef: string,
    sourceTypeId: string,
    filters?: DataConnectionProjectScope,
    sourceId?: string
  ): Promise<DataConnectionSourceSchemaResponse | null>;
  connectorObjectPreview?(
    objectRef: string,
    sourceTypeId: string,
    request?: DataConnectionSourcePreviewRequest,
    filters?: DataConnectionProjectScope,
    sourceId?: string
  ): Promise<DataConnectionSourcePreviewResponse | null>;
  listRuns(limit: number, filters?: DataConnectionSyncRunListScope): Promise<DataConnectionSyncRunsResponse>;
  listSourceMirrors?(limit: number, filters?: DataConnectionSourceMirrorScope): Promise<DataConnectionSourceMirrorsResponse>;
  sourceMirrorHealth?(filters?: DataConnectionSourceMirrorHealthScope): Promise<DataConnectionSourceMirrorHealthResponse>;
  sourceMirrorAlerts?(
    filters: DataConnectionSourceMirrorAlertScope
  ): Promise<DataConnectionSourceMirrorAlertsResponse>;
  upsertSourceMirrorAlertSubscription?(
    request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
    filters: DataConnectionSourceMirrorAlertScope
  ): Promise<DataConnectionSourceMirrorAlertSubscriptionResponse>;
  reconcileSourceMirrorAlert?(
    filters: DataConnectionSourceMirrorAlertScope
  ): Promise<DataConnectionSourceMirrorAlertReconcileResponse>;
  reconcileSourceMirrorAlertSubscriptions?(
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorAlertSweepResponse>;
  sourceMirrorGovernance?(filters?: DataConnectionSourceMirrorGovernanceScope): Promise<DataConnectionSourceMirrorGovernanceResponse>;
  listSourceMirrorRuns?(limit: number, filters?: DataConnectionSourceMirrorRunScope): Promise<DataConnectionSourceMirrorRunsResponse>;
  listSourceMirrorCheckpoints?(
    limit: number,
    filters?: DataConnectionSourceMirrorCheckpointScope
  ): Promise<DataConnectionSourceMirrorCheckpointsResponse>;
  drainSourceMirrorCheckpoints?(
    request: DataConnectionSourceMirrorCheckpointDrainRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorCheckpointDrainResponse>;
  controlSourceMirrorCheckpoint?(
    checkpointId: string,
    request: DataConnectionSourceMirrorCheckpointControlRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorCheckpointControlResponse | null>;
  recordSourceMirrorRun?(
    request: DataConnectionSourceMirrorRunRecord,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorRunResponse>;
  listMirrorSchemaReviews?(
    limit: number,
    filters?: DataConnectionMirrorSchemaReviewScope
  ): Promise<DataConnectionMirrorSchemaReviewsResponse>;
  listMirrorSchemaSnapshots?(
    limit: number,
    filters?: DataConnectionMirrorSchemaSnapshotScope
  ): Promise<DataConnectionMirrorSchemaSnapshotsResponse>;
  decideMirrorSchemaReview?(
    reviewId: string,
    request: DataConnectionMirrorSchemaReviewDecisionRequest,
    filters?: DataConnectionMirrorSchemaReviewScope
  ): Promise<DataConnectionMirrorSchemaReviewResponse | null>;
  listMirroredDatasetRows?(
    limit: number,
    filters?: DataConnectionMirroredDatasetRowScope
  ): Promise<DataConnectionMirroredDatasetRowsResponse>;
  queryGovernedDataset?(
    limit: number,
    filters?: DataConnectionGovernedDatasetQueryScope
  ): Promise<DataConnectionGovernedDatasetQueryResponse>;
  listMirroredDatasetRowEvents?(
    limit: number,
    filters?: DataConnectionMirroredDatasetRowEventScope
  ): Promise<DataConnectionMirroredDatasetRowEventsResponse>;
  listSyncSchedules?(limit: number, filters?: DataConnectionSyncScheduleListScope): Promise<DataConnectionSyncSchedulesResponse>;
  reconcileSyncScheduleHealth?(filters?: DataConnectionProjectScope): Promise<void>;
  upsertSyncSchedule?(
    request: DataConnectionSyncScheduleUpsertRequest,
    filters?: DataConnectionProjectScope,
    options?: DataConnectionExecutionOptions
  ): Promise<DataConnectionSyncScheduleResponse>;
  controlSyncSchedule?(scheduleId: string, request: {status: "active" | "paused"; idempotencyKey: string},
    scope: DataConnectionProjectScope, options?: DataConnectionExecutionOptions): Promise<DataConnectionSyncScheduleResponse>;
  deleteSyncSchedule?(
    scheduleId: string,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionSyncScheduleDeleteResponse>;
  drainSyncSchedules?(
    request: DataConnectionSyncScheduleDrainRequest,
    filters?: DataConnectionProjectScope,
    resolveSchedulePrincipal?: SchedulePrincipalResolver
  ): Promise<DataConnectionSyncScheduleDrainResponse>;
  /** Internal source-authorized stream; drain fully before using returned rows. */
  readSyncArtifactRows?(snapshotId: string, artifactId: string, scope: DataConnectionProjectScope): AsyncIterable<DataConnectionConnectorArtifactRow>;
  listSyncSnapshots?(limit: number, filters?: DataConnectionSyncSnapshotListScope): Promise<DataConnectionSyncSnapshotsResponse>;
  planSyncs?(request: DataConnectionSyncRunRequest, options?: DataConnectionExecutionOptions): Promise<DataConnectionConnectorPlanSyncResponse>;
  listOperations?(limit: number, filters?: DataConnectionOperationListScope): Promise<DataConnectionOperationsResponse>;
  runOperation?(request: DataConnectionOperationRequest, options?: DataConnectionExecutionOptions): Promise<DataConnectionOperationResponse>;
  writeBackRecords?(request: DataConnectionWriteBackRequest): Promise<DataConnectionWriteBackResponse>;
  listWriteBackProposals?(limit: number, filters?: DataConnectionProjectScope): Promise<DataConnectionWriteBackProposalsResponse>;
  decideWriteBackProposal?(
    proposalId: string,
    decision: "approved" | "rejected",
    request: DataConnectionWriteBackProposalDecisionRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalResponse | null>;
  executeWriteBackProposal?(
    proposalId: string,
    request: DataConnectionWriteBackProposalExecutionRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalExecutionResponse | null>;
  reconcileWriteBackProposalRevision?(
    proposalId: string,
    request: DataConnectionWriteBackProposalReconcileRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalResponse | null>;
  drainWriteBackProposals?(
    request: DataConnectionWriteBackProposalDrainRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionWriteBackProposalDrainResponse>;
  listConnectorAgents?(filters?: DataConnectionConnectorAgentListScope): Promise<DataConnectionConnectorAgentsResponse>;
  registerConnectorAgent?(
    request: DataConnectionConnectorAgentRegistrationRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionConnectorAgentRegistrationResponse>;
  recordConnectorAgentHeartbeat?(
    request: DataConnectionConnectorAgentHeartbeatRequest,
    filters?: DataConnectionProjectScope
  ): Promise<DataConnectionConnectorAgentHeartbeatResponse>;
  runSyncs(request: DataConnectionSyncRunRequest, options?: DataConnectionExecutionOptions): Promise<DataConnectionSyncRunResponse>;
}

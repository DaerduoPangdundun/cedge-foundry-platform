import type {
  WriteDryRunResponse,
  WriteExecutionOutboxDrainResponse,
  WriteExecutionOutboxListResponse,
  WriteExecutionOutboxRetryResponse,
  WriteExecutionRevertResponse,
  WriteExecutionResponse,
  WriteProposalApprovalRequest,
  WriteProposalListResponse,
  WriteProposalTransitionResponse
} from "#shared/actions";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionOperationType,
  DataConnectionRegistryResponse,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionCreateSourceRequest,
  DataConnectionCreateSourceResponse,
  DataConnectionSaveDiscoveredSourceResponse,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceAccessResponse,
  DataConnectionSourceAccessesResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSourceMirrorCheckpointListFilters,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointsResponse,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunListFilters,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertSubscriptionResponse,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorListFilters,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewListFilters,
  DataConnectionMirrorSchemaReviewResponse,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionMirroredDatasetRowListFilters,
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowsResponse,
  DataConnectionSourceIdentityUpdateResponse,
  DataConnectionSourceConfigurationUpdateResponse,
  DataConnectionSourceSecurityUpdateResponse,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourceCredentialsResponse,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleDeleteResponse,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncTransactionType,
  DataConnectionWriteBackProposalDrainResponse,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalFieldReconciliation,
  DataConnectionWriteBackProposalResponse,
  DataConnectionWriteBackProposalsResponse,
  DataConnectionWriteBackResponse,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamAlertsResponse,
  DataConnectionStreamAlertSubscriptionResponse,
  DataConnectionStreamAlertSubscriptionUpsertRequest,
  DataConnectionStreamHealthResponse,
  DataConnectionStreamRecordPage,
  DataConnectionStreamSchemaField
} from "#shared/data-connection";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../../../../shared/api";
import { collectCursorPages } from "../../../../shared/cursorPagination";
import { loadAllProjectResources } from "../../../../shared/projectResourcePagination";
import { withProjectIdQuery } from "../../../../shared/project-query";
import type {
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../../shared/types";

function apiGetWithOptionalSignal<T>(path: string, signal?: AbortSignal): Promise<T> {
  return signal ? apiGet<T>(path, { signal }) : apiGet<T>(path);
}

export const DATA_CONNECTION_SOURCE_RESOURCE_TYPE = "data-connection-source";
export const DATA_CONNECTION_PROJECT_LOCATION_RESOURCE_TYPES = ["folder", "code-repository", "data-pipeline"] as const;

export interface DataConnectionStreamWorkerMetricsResponse {
  status: "stopped" | "running" | "pausing" | "paused" | "stopping" | "blocked";
  startedAt?: string;
  stoppedAt?: string;
  lastBatchAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  lastError?: string;
  batches: number;
  messagesClaimed: number;
  messagesRead: number;
  messagesCommitted: number;
  messagesAcknowledged: number;
  consecutiveFailures: number;
  totalFailures: number;
}

export interface OpenApplyActionDraftsResponse {
  ok: true;
  kind: "openapply_action_drafts";
  generatedAt: string;
  projectId: string;
  sourceResourceId: string;
  drafts: FoundryConfigDraftRecord[];
  reviewRequired: true;
  published: false;
}

export interface OpenApplyActionPreflightResponse {
  ok: true;
  kind: "openapply_action_preflight";
  generatedAt: string;
  projectId: string;
  sourceResourceId: string;
  status: "ready" | "blocked";
  blockers: string[];
  actions: Array<{
    actionTypeId: string;
    title: string;
    objectTypeId: string;
    objectRef?: string;
    writableProperties: string[];
    allowedGroups: string[];
    approvalGroups: string[];
  }>;
  nextGate: "update_source_configuration" | "create_and_review_foundry_config_drafts";
  mutatesState: false;
}

export function preflightOpenApplyActionDrafts({
  projectId,
  sourceResourceId
}: {
  projectId: string;
  sourceResourceId: string;
}): Promise<OpenApplyActionPreflightResponse> {
  return apiPost<OpenApplyActionPreflightResponse>(
    "/api/foundry-config/drafts/openapply-actions/preflight",
    { projectId, sourceResourceId }
  );
}

export function createOpenApplyActionDrafts({
  projectId,
  sourceResourceId
}: {
  projectId: string;
  sourceResourceId: string;
}): Promise<OpenApplyActionDraftsResponse> {
  return apiPost<OpenApplyActionDraftsResponse>(
    "/api/foundry-config/drafts/openapply-actions",
    { projectId, sourceResourceId }
  );
}

export interface CreateDataConnectionStreamRequest {
  sourceId: string;
  syncId?: string;
  sourceBinding: {
    kind: "redis_stream";
    streamKey: string;
    consumerGroup: string;
  };
  name: string;
  partitionCount: number;
  compression: DataConnectionStreamDefinitionRecord["compression"];
  schemaMode: DataConnectionStreamDefinitionRecord["schemaMode"];
  schema: DataConnectionStreamSchemaField[];
  hotRetentionSeconds: number;
}

export function createDataConnectionStream(
  projectId: string,
  request: CreateDataConnectionStreamRequest
): Promise<{
  definition: DataConnectionStreamDefinitionRecord;
  resource: PlatformProjectResourceRecord;
}> {
  return apiPost(
    withProjectIdQuery("/api/data-connection/streams", projectId),
    request
  );
}

export function loadDataConnectionStreams(
  projectId: string,
  filters: { sourceId?: string; syncId?: string } = {},
  signal?: AbortSignal
): Promise<{ streams: DataConnectionStreamDefinitionRecord[] }> {
  const params = new URLSearchParams();
  if (filters.sourceId?.trim()) params.set("sourceId", filters.sourceId.trim());
  if (filters.syncId?.trim()) params.set("syncId", filters.syncId.trim());
  const suffix = params.size ? `?${params.toString()}` : "";
  return apiGetWithOptionalSignal(withProjectIdQuery(`/api/data-connection/streams${suffix}`, projectId), signal);
}

export function loadDataConnectionStreamMetrics(
  projectId: string,
  streamId: string,
  signal?: AbortSignal
): Promise<DataConnectionStreamWorkerMetricsResponse> {
  return apiGetWithOptionalSignal(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/metrics`,
    projectId
  ), signal);
}

export function loadDataConnectionStreamHealth(
  projectId: string,
  streamId: string,
  signal?: AbortSignal
): Promise<DataConnectionStreamHealthResponse> {
  return apiGetWithOptionalSignal(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/health`,
    projectId
  ), signal);
}

export function loadDataConnectionStreamAlerts(
  projectId: string,
  streamId: string,
  signal?: AbortSignal
): Promise<DataConnectionStreamAlertsResponse> {
  return apiGetWithOptionalSignal(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/alerts`,
    projectId
  ), signal);
}

export function upsertDataConnectionStreamAlertSubscription(
  projectId: string,
  streamId: string,
  request: DataConnectionStreamAlertSubscriptionUpsertRequest
): Promise<DataConnectionStreamAlertSubscriptionResponse> {
  return apiPut(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/alert-subscription`,
    projectId
  ), request);
}

export function controlDataConnectionStream(
  projectId: string,
  streamId: string,
  action: "start" | "pause" | "resume" | "stop"
): Promise<DataConnectionStreamWorkerMetricsResponse> {
  return apiPost(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/control`,
    projectId
  ), { action });
}

export function loadDataConnectionStreamRecords(
  projectId: string,
  streamId: string,
  limit = 20,
  signal?: AbortSignal
): Promise<DataConnectionStreamRecordPage> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGetWithOptionalSignal(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/records?${params.toString()}`,
    projectId
  ), signal);
}

export function loadDataConnectionStreamArchives(
  projectId: string,
  streamId: string,
  signal?: AbortSignal
): Promise<{ archives: DataConnectionStreamArchiveManifestRecord[] }> {
  return apiGetWithOptionalSignal(withProjectIdQuery(
    `/api/data-connection/streams/${encodeURIComponent(streamId)}/archives`,
    projectId
  ), signal);
}

export function loadDataConnectionRegistry(
  projectId: string,
  signal?: AbortSignal
): Promise<DataConnectionRegistryResponse> {
  return apiGetWithOptionalSignal(
    withProjectIdQuery("/api/data-connection", projectId),
    signal
  );
}

export function loadDataConnectionSourceAccesses(
  projectId: string,
  limit = 12
): Promise<DataConnectionSourceAccessesResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<DataConnectionSourceAccessesResponse>(
    withProjectIdQuery(`/api/data-connection/source-accesses?${params.toString()}`, projectId)
  );
}

export function recordDataConnectionSourceAccess(
  projectId: string,
  sourceId: string
): Promise<DataConnectionSourceAccessResponse> {
  return apiPost<DataConnectionSourceAccessResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(sourceId)}/access`, projectId),
    {}
  );
}

export interface LoadDataConnectionProjectResourcesOptions {
  limitPerType?: number;
  resourceTypes: readonly string[];
  signal?: AbortSignal;
}

const DATA_CONNECTION_PROJECT_RESOURCE_PAGE_LIMIT = 100;

export interface PlatformProjectionWorkerDrainResponse {
  ok: boolean;
  generatedAt: string;
  maxBatchesPerWorker: number;
  workers: Array<{
    workerId: string;
    status: string;
    transactionCount: number;
    checkpointSeq?: number;
    error?: string;
  }>;
  summary: {
    workers: number;
    batches: number;
    completed: number;
    empty: number;
    notAcquired: number;
    lostLease: number;
    errors: number;
    transactions: number;
  };
}

export interface CreateDataConnectionOutputFolderRequest {
  currentProjectId: string;
  folderName: string;
  parentFolderId?: string;
  parentFolderName?: string;
  parentFolderPath: string;
  resourceId: string;
  sourceName: string;
  sourceTypeName: string;
}

export interface DataConnectionSourceMirrorStatusQuery
  extends Omit<DataConnectionSourceMirrorListFilters, "status">,
    Omit<DataConnectionSourceMirrorCheckpointListFilters, "status"> {
  projectId: string | null;
  resourceId?: string;
  resourceType?: string;
  limit?: number;
  staleAfterSeconds?: number;
  status?: DataConnectionSourceMirrorListFilters["status"] | DataConnectionSourceMirrorCheckpointListFilters["status"];
  cursor?: DataConnectionSourceMirrorCheckpointCursor;
}

export interface DataConnectionSourceMirrorRunsClientQuery
  extends DataConnectionSourceMirrorRunListFilters {
  projectId: string | null;
  resourceId?: string;
  resourceType?: string;
  limit?: number;
  cursor?: DataConnectionSourceMirrorRunCursor;
}

export interface DataConnectionSourceMirrorCheckpointDrainClientRequest {
  projectId: string | null;
  limit?: number;
  now?: string;
  dryRun?: boolean;
  requestedBy?: string;
}

export interface DataConnectionSourceMirrorAlertClientQuery {
  projectId: string;
  sourceId: string;
  resourceId?: string;
  resourceType?: string;
}

export interface DataConnectionMirroredDatasetRowsClientQuery
  extends DataConnectionMirroredDatasetRowListFilters {
  projectId: string | null;
  limit?: number;
  cursor?: DataConnectionMirroredDatasetRowCursor;
}

export interface DataConnectionMirrorSchemaReviewsClientQuery
  extends DataConnectionMirrorSchemaReviewListFilters {
  projectId: string | null;
  resourceId?: string;
  resourceType?: string;
  limit?: number;
  cursor?: DataConnectionMirrorSchemaReviewCursor;
}

export function loadDataConnectionSourceSchema(
  sourceId: string,
  projectId: string | null
): Promise<DataConnectionSourceSchemaResponse> {
  return apiGet<DataConnectionSourceSchemaResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(sourceId)}/schema`, projectId)
  );
}

export function loadDataConnectionSourcePreview({
  filters,
  fieldNames,
  limit,
  projectId,
  sourceId
}: {
  fieldNames: string[];
  limit: number;
  projectId: string | null;
  sourceId: string;
  filters?: Record<string,string|string[]>;
}): Promise<DataConnectionSourcePreviewResponse> {
  return apiPost<DataConnectionSourcePreviewResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(sourceId)}/preview`, projectId),
    {
      ...(filters ? {filters} : {}),
      fieldNames,
      limit
    }
  );
}

export function loadDataConnectionSyncPreview({
  fieldNames,
  limit,
  projectId,
  signal,
  syncId,
  transactionType
}: {
  fieldNames: string[];
  limit: number;
  projectId: string | null;
  signal?: AbortSignal;
  syncId: string;
  transactionType?: DataConnectionSyncTransactionType;
}): Promise<DataConnectionSourcePreviewResponse> {
  return apiPost<DataConnectionSourcePreviewResponse>(
    withProjectIdQuery(`/api/data-connection/syncs/${encodeURIComponent(syncId)}/preview`, projectId),
    {
      fieldNames,
      limit,
      ...(transactionType ? { transactionType } : {})
    },
    { signal }
  );
}

export function loadDataConnectionConnectorObjectSchema({
  objectRef,
  projectId,
  sourceId,
  sourceTypeId
}: {
  objectRef: string;
  projectId: string | null;
  sourceId?: string;
  sourceTypeId: string;
}): Promise<DataConnectionSourceSchemaResponse> {
  const params = new URLSearchParams({ sourceTypeId });
  if (sourceId) params.set("sourceId", sourceId);
  return apiGet<DataConnectionSourceSchemaResponse>(
    withProjectIdQuery(`/api/data-connection/connector-objects/${encodeURIComponent(objectRef)}/schema?${params.toString()}`, projectId)
  );
}

export function loadDataConnectionConnectorObjectPreview({
  fieldNames,
  limit,
  objectRef,
  projectId,
  sourceId,
  sourceTypeId
}: {
  fieldNames: string[];
  limit: number;
  objectRef: string;
  projectId: string | null;
  sourceId?: string;
  sourceTypeId: string;
}): Promise<DataConnectionSourcePreviewResponse> {
  const params = new URLSearchParams({ sourceTypeId });
  if (sourceId) params.set("sourceId", sourceId);
  return apiPost<DataConnectionSourcePreviewResponse>(
    withProjectIdQuery(`/api/data-connection/connector-objects/${encodeURIComponent(objectRef)}/preview?${params.toString()}`, projectId),
    {
      fieldNames,
      limit
    }
  );
}

export async function loadDataConnectionProjectResources(
  projectId: string,
  {
    limitPerType = DATA_CONNECTION_PROJECT_RESOURCE_PAGE_LIMIT,
    resourceTypes,
    signal
  }: LoadDataConnectionProjectResourcesOptions
): Promise<PlatformProjectResourceListResponse> {
  const pages = await Promise.all(resourceTypes.map((resourceType) =>
    loadDataConnectionProjectResourcePages(projectId, resourceType, limitPerType, signal)
  ));
  const resources = uniqueResources(pages.flat());
  return {
    ok: true,
    kind: "platform_project_resources",
    generatedAt: new Date().toISOString(),
    total: resources.length,
    items: resources, page: { limit: 100, nextCursor: null }
  };
}

async function loadDataConnectionProjectResourcePages(
  projectId: string,
  resourceType: string,
  limitPerType: number,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: `Data Connection project resources (${resourceType})`,
    filters: { resourceType },
    pageSize: limitPerType,
    projectId,
    signal
  });
}

export function deleteDataConnectionSourceResource({
  projectId,
  resourceId
}: {
  projectId: string;
  resourceId: string;
}): Promise<PlatformProjectResourceResponse & {
  dataConnectionCleanup: {
    auditHistory: "retained";
    credential: "deleted" | "failed" | "not_found";
    mirrorHistory: "retained";
    syncConfigurations: "archived" | "failed";
  };
}> {
  return apiDelete<PlatformProjectResourceResponse & {
    dataConnectionCleanup: {
      auditHistory: "retained";
      credential: "deleted" | "failed" | "not_found";
      mirrorHistory: "retained";
      syncConfigurations: "archived" | "failed";
    };
  }>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(resourceId)}`, projectId),
    {}
  );
}

export async function updateDataConnectionSourceResource({
  description,
  name,
  projectId,
  resourceId
}: {
  description: string;
  name: string;
  projectId: string;
  resourceId: string;
}): Promise<DataConnectionSourceIdentityUpdateResponse> {
  return apiPatch<DataConnectionSourceIdentityUpdateResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(resourceId)}/identity`, projectId),
    {
      name,
      description
    }
  );
}

export async function updateDataConnectionSourceConfiguration({
  configuration,
  projectId,
  resourceId
}: {
  configuration: Record<string, string>;
  projectId: string;
  resourceId: string;
}): Promise<DataConnectionSourceConfigurationUpdateResponse> {
  return apiPatch<DataConnectionSourceConfigurationUpdateResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(resourceId)}/configuration`, projectId),
    { configuration }
  );
}

export async function updateDataConnectionSourceSecurity({
  projectId,
  resourceId,
  security
}: {
  projectId: string;
  resourceId: string;
  security: DataConnectionSourceAccessPolicy;
}): Promise<DataConnectionSourceSecurityUpdateResponse> {
  return apiPatch<DataConnectionSourceSecurityUpdateResponse>(
    withProjectIdQuery(`/api/data-connection/sources/${encodeURIComponent(resourceId)}/security`, projectId),
    { security }
  );
}

export function discoverDataConnectionSourceObjects({
  limit = 50,
  projectId,
  query,
  sourceId,
  sourceTypeId
}: {
  limit?: number;
  projectId: string | null;
  query?: string;
  sourceId?: string;
  sourceTypeId?: string;
}): Promise<DataConnectionConnectorDiscoverSourcesResponse> {
  const params = new URLSearchParams();
  if (sourceId) params.set("sourceId", sourceId);
  if (sourceTypeId) params.set("sourceTypeId", sourceTypeId);
  if (query) params.set("q", query);
  params.set("limit", String(limit));
  const path = `/api/data-connection/discover?${params.toString()}`;
  return apiGet<DataConnectionConnectorDiscoverSourcesResponse>(withProjectIdQuery(path, projectId));
}

export function saveDiscoveredDataConnectionSource({
  projectId,
  source,
  sourceId,
  sourceTypeId
}: {
  projectId: string;
  source: DataConnectionConnectorObjectRef;
  sourceId?: string;
  sourceTypeId: string;
}): Promise<DataConnectionSaveDiscoveredSourceResponse> {
  return apiPost<DataConnectionSaveDiscoveredSourceResponse>(
    withProjectIdQuery("/api/data-connection/sources/save-discovered", projectId),
    {
      ...(sourceId ? { sourceId } : {}),
      sourceTypeId,
      objectRef: source.objectRef,
      name: source.name,
      type: source.type,
      ...(source.path ? { path: source.path } : {}),
      ...(source.description ? { description: source.description } : {}),
      ...(source.childCount !== undefined ? { childCount: source.childCount } : {}),
      ...(source.metadata ? { metadata: source.metadata } : {})
    }
  );
}

export function createDataConnectionSource({
  projectId,
  source
}: {
  projectId: string;
  source: DataConnectionCreateSourceRequest;
}): Promise<DataConnectionCreateSourceResponse> {
  return apiPost<DataConnectionCreateSourceResponse>(
    withProjectIdQuery("/api/data-connection/sources", projectId),
    source
  );
}

export async function loadDataConnectionOperationHistory(projectId: string | null): Promise<{
  operations: DataConnectionOperationsResponse["items"];
  runs: DataConnectionSyncRunsResponse["items"];
}> {
  const [operationsResult, runsResult] = await Promise.all([
    apiGet<DataConnectionOperationsResponse>(withProjectIdQuery("/api/data-connection/operations?limit=8", projectId)),
    apiGet<DataConnectionSyncRunsResponse>(withProjectIdQuery("/api/data-connection/runs?limit=8", projectId))
  ]);
  return {
    operations: operationsResult.items,
    runs: runsResult.items
  };
}

export function requestDataConnectionOperation({
  operationType,
  projectId,
  targetId
}: {
  operationType: DataConnectionOperationType;
  projectId: string | null;
  targetId?: string;
}): Promise<DataConnectionOperationResponse> {
  return apiPost<DataConnectionOperationResponse>(
    withProjectIdQuery("/api/data-connection/operations", projectId),
    {
      operationType,
      ...(targetId ? { targetId } : {})
    }
  );
}

export function loadDataConnectionSourceCredentials(
  projectId: string | null
): Promise<DataConnectionSourceCredentialsResponse> {
  return apiGet<DataConnectionSourceCredentialsResponse>(
    withProjectIdQuery("/api/data-connection/source-credentials", projectId)
  );
}

export function rotateDataConnectionSourceCredential({
  projectId,
  ...request
}: DataConnectionSourceCredentialRotateRequest & {
  projectId: string | null;
}): Promise<DataConnectionSourceCredentialRotateResponse> {
  return apiPost<DataConnectionSourceCredentialRotateResponse>(
    withProjectIdQuery("/api/data-connection/source-credentials/rotate", projectId),
    request
  );
}

export function requestDataConnectionSyncRun(
  syncIds: string[],
  projectId: string | null,
  objectRefs: string[] = [],
  transactionType?: DataConnectionSyncTransactionType,
  options: { dryRun?: boolean } = {}
): Promise<DataConnectionSyncRunResponse> {
  return apiPost<DataConnectionSyncRunResponse>(
    withProjectIdQuery("/api/data-connection/syncs/run", projectId),
    {
      dryRun: options.dryRun ?? true,
      syncIds,
      ...(transactionType ? { transactionType } : {}),
      ...(objectRefs.length ? { objectRefs } : {})
    }
  );
}

export function requestDataConnectionSyncPlan(
  syncIds: string[],
  projectId: string | null,
  objectRefs: string[] = [],
  transactionType?: DataConnectionSyncTransactionType
): Promise<DataConnectionConnectorPlanSyncResponse> {
  return apiPost<DataConnectionConnectorPlanSyncResponse>(
    withProjectIdQuery("/api/data-connection/syncs/plan", projectId),
    {
      dryRun: true,
      syncIds,
      ...(transactionType ? { transactionType } : {}),
      ...(objectRefs.length ? { objectRefs } : {})
    }
  );
}

export function loadDataConnectionSyncSchedules(
  projectId: string | null,
  limit = 30
): Promise<DataConnectionSyncSchedulesResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<DataConnectionSyncSchedulesResponse>(
    withProjectIdQuery(`/api/data-connection/sync-schedules?${params.toString()}`, projectId)
  );
}

export function loadDataConnectionSourceMirrorHealth(
  query: DataConnectionSourceMirrorStatusQuery,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorHealthResponse> {
  return apiGetWithOptionalSignal<DataConnectionSourceMirrorHealthResponse>(
    withProjectIdQuery(dataConnectionSourceMirrorStatusPath("/api/data-connection/source-mirror-health", query), query.projectId),
    signal
  );
}

export function loadDataConnectionSourceMirrorRuns(
  query: DataConnectionSourceMirrorRunsClientQuery,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorRunsResponse> {
  return apiGetWithOptionalSignal<DataConnectionSourceMirrorRunsResponse>(
    withProjectIdQuery(dataConnectionSourceMirrorRunsPath(query), query.projectId),
    signal
  );
}

export async function loadAllDataConnectionSourceMirrorRuns(
  query: Omit<DataConnectionSourceMirrorRunsClientQuery, "cursor" | "limit">,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorRunsResponse> {
  let firstPage: DataConnectionSourceMirrorRunsResponse | undefined;
  const { items: runs } = await collectCursorPages({
    context: "Data Connection mirror run pagination",
    cursorKey: (cursor: DataConnectionSourceMirrorRunCursor) => `${cursor.startedAt}\u0000${cursor.runId}`,
    duplicateItemPolicy: "reject",
    itemKey: (run: DataConnectionSourceMirrorRunsResponse["items"][number]) => run.runId,
    items: (page: DataConnectionSourceMirrorRunsResponse) => page.items,
    loadPage: async (cursor, pageSignal) => {
      const page = await loadDataConnectionSourceMirrorRuns(
        { ...query, limit: 1000, ...(cursor ? { cursor } : {}) },
        pageSignal
      );
      firstPage ??= page;
      return page;
    },
    maxItems: 100_000,
    nextCursor: (page) => page.page.nextCursor,
    signal
  });
  if (!firstPage) throw new Error("Data Connection mirror run pagination returned no response.");
  if (runs.length !== firstPage.summary.total) {
    throw new Error(`Data Connection mirror run pagination loaded ${runs.length} of ${firstPage.summary.total} runs.`);
  }
  return {
    ...firstPage,
    items: runs,
    page: { limit: firstPage.page.limit, nextCursor: null }
  };
}

export function loadDataConnectionSourceMirrorAlerts(
  query: DataConnectionSourceMirrorAlertClientQuery,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorAlertsResponse> {
  return apiGetWithOptionalSignal<DataConnectionSourceMirrorAlertsResponse>(
    withProjectIdQuery(dataConnectionSourceMirrorStatusPath("/api/data-connection/source-mirror-alerts", query), query.projectId),
    signal
  );
}

export function updateDataConnectionSourceMirrorAlertSubscription(
  query: DataConnectionSourceMirrorAlertClientQuery,
  request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest
): Promise<DataConnectionSourceMirrorAlertSubscriptionResponse> {
  return apiPut<DataConnectionSourceMirrorAlertSubscriptionResponse>(
    withProjectIdQuery(
      dataConnectionSourceMirrorStatusPath("/api/data-connection/source-mirror-alert-subscription", query),
      query.projectId
    ),
    request
  );
}

export function loadDataConnectionSourceMirrorGovernance(
  query: DataConnectionSourceMirrorStatusQuery
): Promise<DataConnectionSourceMirrorGovernanceResponse> {
  return apiGet<DataConnectionSourceMirrorGovernanceResponse>(
    withProjectIdQuery(dataConnectionSourceMirrorStatusPath("/api/data-connection/source-mirror-governance", query), query.projectId)
  );
}

export function loadDataConnectionSourceMirrorCheckpoints(
  query: DataConnectionSourceMirrorStatusQuery,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorCheckpointsResponse> {
  return apiGetWithOptionalSignal<DataConnectionSourceMirrorCheckpointsResponse>(
    withProjectIdQuery(dataConnectionSourceMirrorStatusPath("/api/data-connection/source-mirror-checkpoints", query), query.projectId),
    signal
  );
}

export async function loadAllDataConnectionSourceMirrorCheckpoints(
  query: Omit<DataConnectionSourceMirrorStatusQuery, "cursor" | "limit">,
  signal?: AbortSignal
): Promise<DataConnectionSourceMirrorCheckpointsResponse> {
  let firstPage: DataConnectionSourceMirrorCheckpointsResponse | undefined;
  const { items: checkpoints } = await collectCursorPages({
    context: "Data Connection checkpoint pagination",
    cursorKey: (cursor: DataConnectionSourceMirrorCheckpointCursor) => `${cursor.dueAt}\u0000${cursor.checkpointId}`,
    duplicateItemPolicy: "reject",
    itemKey: (checkpoint: DataConnectionSourceMirrorCheckpointsResponse["items"][number]) => checkpoint.checkpointId,
    items: (page: DataConnectionSourceMirrorCheckpointsResponse) => page.items,
    loadPage: async (cursor, pageSignal) => {
      const page = await loadDataConnectionSourceMirrorCheckpoints(
        { ...query, limit: 1000, ...(cursor ? { cursor } : {}) },
        pageSignal
      );
      firstPage ??= page;
      return page;
    },
    maxItems: 100_000,
    nextCursor: (page) => page.page.nextCursor,
    signal
  });
  if (!firstPage) throw new Error("Data Connection checkpoint pagination returned no response.");
  if (checkpoints.length !== firstPage.summary.total) {
    throw new Error(`Data Connection checkpoint pagination loaded ${checkpoints.length} of ${firstPage.summary.total} checkpoints.`);
  }
  return {
    ...firstPage,
    items: checkpoints,
    page: { limit: firstPage.page.limit, nextCursor: null }
  };
}

export function loadDataConnectionMirroredDatasetRows(
  query: DataConnectionMirroredDatasetRowsClientQuery,
  signal?: AbortSignal
): Promise<DataConnectionMirroredDatasetRowsResponse> {
  return apiGetWithOptionalSignal<DataConnectionMirroredDatasetRowsResponse>(
    withProjectIdQuery(dataConnectionMirroredDatasetRowsPath(query), query.projectId),
    signal
  );
}

export async function loadAllDataConnectionMirroredDatasetRows(
  query: Omit<DataConnectionMirroredDatasetRowsClientQuery, "cursor" | "limit">,
  signal?: AbortSignal
): Promise<DataConnectionMirroredDatasetRowsResponse> {
  let firstPage: DataConnectionMirroredDatasetRowsResponse | undefined;
  const { items: rows } = await collectCursorPages({
    context: "Data Connection row pagination",
    cursorKey: (cursor: DataConnectionMirroredDatasetRowCursor) => JSON.stringify([cursor.updatedAt, cursor.rowId, cursor.mirrorId]),
    duplicateItemPolicy: "reject",
    itemKey: (row: DataConnectionMirroredDatasetRowsResponse["items"][number]) => JSON.stringify([row.mirrorId, row.rowId]),
    items: (page: DataConnectionMirroredDatasetRowsResponse) => page.items,
    loadPage: async (cursor, pageSignal) => {
      const page = await loadDataConnectionMirroredDatasetRows(
        { ...query, limit: 1000, ...(cursor ? { cursor } : {}) },
        pageSignal
      );
      firstPage ??= page;
      return page;
    },
    maxItems: 100_000,
    nextCursor: (page) => page.page.nextCursor,
    signal
  });
  if (!firstPage) throw new Error("Data Connection row pagination returned no response.");
  const expected = query.active === true
    ? firstPage.summary.active
    : query.active === false
      ? firstPage.summary.deleted
      : firstPage.summary.total;
  if (firstPage.summary.totalMode !== "lower_bound" && rows.length !== expected) {
    throw new Error(`Data Connection row pagination loaded ${rows.length} of ${expected} rows.`);
  }
  return {
    ...firstPage,
    items: rows,
    page: { limit: firstPage.page.limit, nextCursor: null },
    summary: {
      total: rows.length,
      active: rows.filter((row) => row.active).length,
      deleted: rows.filter((row) => !row.active).length,
      totalMode: "exact"
    }
  };
}

export function loadDataConnectionMirrorSchemaReviews(
  query: DataConnectionMirrorSchemaReviewsClientQuery,
  signal?: AbortSignal
): Promise<DataConnectionMirrorSchemaReviewsResponse> {
  return apiGetWithOptionalSignal<DataConnectionMirrorSchemaReviewsResponse>(
    withProjectIdQuery(dataConnectionMirrorSchemaReviewsPath(query), query.projectId),
    signal
  );
}

export async function loadAllDataConnectionMirrorSchemaReviews(
  query: Omit<DataConnectionMirrorSchemaReviewsClientQuery, "cursor" | "limit">,
  signal?: AbortSignal
): Promise<DataConnectionMirrorSchemaReviewsResponse> {
  let firstPage: DataConnectionMirrorSchemaReviewsResponse | undefined;
  const { items: reviews } = await collectCursorPages({
    context: "Data Connection schema review pagination",
    cursorKey: (cursor: DataConnectionMirrorSchemaReviewCursor) => `${cursor.requestedAt}\u0000${cursor.reviewId}`,
    duplicateItemPolicy: "reject",
    itemKey: (review: DataConnectionMirrorSchemaReviewsResponse["items"][number]) => review.reviewId,
    items: (page: DataConnectionMirrorSchemaReviewsResponse) => page.items,
    loadPage: async (cursor, pageSignal) => {
      const page = await loadDataConnectionMirrorSchemaReviews(
        { ...query, limit: 1000, ...(cursor ? { cursor } : {}) },
        pageSignal
      );
      firstPage ??= page;
      return page;
    },
    maxItems: 100_000,
    nextCursor: (page) => page.page.nextCursor,
    signal
  });
  if (!firstPage) throw new Error("Data Connection schema review pagination returned no response.");
  if (reviews.length !== firstPage.summary.total) {
    throw new Error(`Data Connection schema review pagination loaded ${reviews.length} of ${firstPage.summary.total} reviews.`);
  }
  return {
    ...firstPage,
    items: reviews,
    page: { limit: firstPage.page.limit, nextCursor: null }
  };
}

export function decideDataConnectionMirrorSchemaReview({
  decision,
  projectId,
  reason,
  reviewId
}: DataConnectionMirrorSchemaReviewDecisionRequest & {
  projectId: string | null;
  reviewId: string;
}): Promise<DataConnectionMirrorSchemaReviewResponse> {
  return apiPost<DataConnectionMirrorSchemaReviewResponse>(
    withProjectIdQuery(`/api/data-connection/mirror-schema-reviews/${encodeURIComponent(reviewId)}/decision`, projectId),
    {
      decision,
      ...(reason ? { reason } : {})
    }
  );
}

export function drainDataConnectionSourceMirrorCheckpoints({
  dryRun,
  limit = 10,
  now,
  projectId,
  requestedBy
}: DataConnectionSourceMirrorCheckpointDrainClientRequest): Promise<DataConnectionSourceMirrorCheckpointDrainResponse> {
  return apiPost<DataConnectionSourceMirrorCheckpointDrainResponse>(
    withProjectIdQuery("/api/data-connection/source-mirror-checkpoints/drain", projectId),
    {
      limit,
      ...(dryRun === undefined ? {} : { dryRun }),
      ...(now ? { now } : {}),
      ...(requestedBy ? { requestedBy } : {})
    }
  );
}

export function upsertDataConnectionSyncSchedule(
  projectId: string | null,
  request: DataConnectionSyncScheduleUpsertRequest
): Promise<DataConnectionSyncScheduleResponse> {
  return apiPost<DataConnectionSyncScheduleResponse>(
    withProjectIdQuery("/api/data-connection/sync-schedules", projectId),
    request
  );
}

export function deleteDataConnectionSyncSchedule(
  projectId: string | null,
  scheduleId: string
): Promise<DataConnectionSyncScheduleDeleteResponse> {
  return apiDelete<DataConnectionSyncScheduleDeleteResponse>(
    withProjectIdQuery(`/api/data-connection/sync-schedules/${encodeURIComponent(scheduleId)}`, projectId)
  );
}

export function drainDataConnectionSyncSchedules({
  dryRun,
  limit = 10,
  now,
  projectId,
  scheduleIds
}: {
  dryRun?: boolean;
  limit?: number;
  now?: string;
  projectId: string | null;
  scheduleIds?: string[];
}): Promise<DataConnectionSyncScheduleDrainResponse> {
  return apiPost<DataConnectionSyncScheduleDrainResponse>(
    withProjectIdQuery("/api/data-connection/sync-schedules/drain", projectId),
    {
      limit,
      ...(dryRun === undefined ? {} : { dryRun }),
      ...(now ? { now } : {}),
      ...(scheduleIds ? { scheduleIds } : {})
    }
  );
}

export function requestDataConnectionWriteBackPlan({
  currentValue,
  fieldName,
  justification,
  objectRef,
  projectId,
  recordId,
  sourceTypeId,
  value
}: {
  currentValue?: string;
  fieldName: string;
  justification?: string;
  objectRef: string;
  projectId: string | null;
  recordId: string;
  sourceTypeId: string;
  value: string;
}): Promise<DataConnectionWriteBackResponse> {
  return apiPost<DataConnectionWriteBackResponse>(
    withProjectIdQuery("/api/data-connection/writeback", projectId),
    {
      sourceTypeId,
      objectRef,
      action: "update",
      dryRun: true,
      records: [{
        recordId,
        ...(currentValue !== undefined ? { currentFields: { [fieldName]: currentValue } } : {}),
        fields: {
          [fieldName]: value
        }
      }],
      ...(justification ? { justification } : {})
    }
  );
}

export function loadDataConnectionWriteBackProposals(
  projectId: string | null,
  limit = 20
): Promise<DataConnectionWriteBackProposalsResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<DataConnectionWriteBackProposalsResponse>(
    withProjectIdQuery(`/api/data-connection/writeback/proposals?${params.toString()}`, projectId)
  );
}

export function decideDataConnectionWriteBackProposal({
  changeTicket,
  decision,
  projectId,
  proposalId,
  reason
}: {
  changeTicket?: string;
  decision: "approve" | "reject";
  projectId: string | null;
  proposalId: string;
  reason?: string;
}): Promise<DataConnectionWriteBackProposalResponse> {
  return apiPost<DataConnectionWriteBackProposalResponse>(
    withProjectIdQuery(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/${decision}`, projectId),
    {
      ...(reason ? { reason } : {}),
      ...(changeTicket ? { changeTicket } : {})
    }
  );
}

export function executeDataConnectionWriteBackProposal({
  projectId,
  proposalId,
  reason
}: {
  projectId: string | null;
  proposalId: string;
  reason?: string;
}): Promise<DataConnectionWriteBackProposalExecutionResponse> {
  return apiPost<DataConnectionWriteBackProposalExecutionResponse>(
    withProjectIdQuery(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute`, projectId),
    {
      ...(reason ? { reason } : {})
    }
  );
}

export function reconcileDataConnectionWriteBackProposalRevision({
  fieldResolutions,
  projectId,
  proposalId,
  reason
}: {
  fieldResolutions?: DataConnectionWriteBackProposalFieldReconciliation[];
  projectId: string | null;
  proposalId: string;
  reason?: string;
}): Promise<DataConnectionWriteBackProposalResponse> {
  return apiPost<DataConnectionWriteBackProposalResponse>(
    withProjectIdQuery(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/reconcile`, projectId),
    {
      ...(reason ? { reason } : {}),
      ...(fieldResolutions?.length ? { fieldResolutions } : {})
    }
  );
}

export function drainDataConnectionWriteBackProposals({
  autoReconcileRevisionConflicts = true,
  limit = 10,
  projectId,
  reason
}: {
  autoReconcileRevisionConflicts?: boolean;
  limit?: number;
  projectId: string | null;
  reason?: string;
}): Promise<DataConnectionWriteBackProposalDrainResponse> {
  return apiPost<DataConnectionWriteBackProposalDrainResponse>(
    withProjectIdQuery("/api/data-connection/writeback/proposals/drain", projectId),
    {
      limit,
      autoReconcileRevisionConflicts,
      ...(reason ? { reason } : {})
    }
  );
}

export function drainDataConnectionWriteBackProjectionWorker({
  maxBatchesPerWorker = 1
}: {
  maxBatchesPerWorker?: number;
} = {}): Promise<PlatformProjectionWorkerDrainResponse> {
  return apiPost<PlatformProjectionWorkerDrainResponse>(
    "/api/runtime/projections/drain",
    { maxBatchesPerWorker }
  );
}

export function loadGovernedWriteProposals(
  projectId: string | null,
  limit = 20
): Promise<WriteProposalListResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<WriteProposalListResponse>(
    withProjectIdQuery(`/api/proposals?${params.toString()}`, projectId)
  );
}

export function loadGovernedWriteExecutionOutbox(
  projectId: string | null,
  limit = 20
): Promise<WriteExecutionOutboxListResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<WriteExecutionOutboxListResponse>(
    withProjectIdQuery(`/api/proposals/execution-outbox?${params.toString()}`, projectId)
  );
}

export function drainGovernedWriteExecutionOutbox({
  force = true,
  limit = 5,
  projectId
}: {
  force?: boolean;
  limit?: number;
  projectId: string | null;
}): Promise<WriteExecutionOutboxDrainResponse> {
  return apiPost<WriteExecutionOutboxDrainResponse>(
    withProjectIdQuery("/api/proposals/execution-outbox/drain", projectId),
    { force, limit }
  );
}

export function approveGovernedWriteProposal({
  approvalSecret,
  comment,
  projectId,
  proposalId
}: WriteProposalApprovalRequest & {
  projectId: string | null;
  proposalId: string;
}): Promise<WriteProposalTransitionResponse> {
  return apiPost<WriteProposalTransitionResponse>(
    withProjectIdQuery(`/api/proposals/${encodeURIComponent(proposalId)}/approve`, projectId),
    {
      approvalSecret,
      ...(comment ? { comment } : {})
    }
  );
}

export function dryRunGovernedWriteProposal({
  projectId,
  proposalId
}: {
  projectId: string | null;
  proposalId: string;
}): Promise<WriteDryRunResponse> {
  return apiPost<WriteDryRunResponse>(
    withProjectIdQuery(`/api/proposals/${encodeURIComponent(proposalId)}/dry-run`, projectId),
    {}
  );
}

export function executeGovernedWriteProposal({
  approvalSecret,
  confirmRealWrite = true,
  projectId,
  proposalId
}: {
  approvalSecret: string;
  confirmRealWrite?: boolean;
  projectId: string | null;
  proposalId: string;
}): Promise<WriteExecutionResponse> {
  return apiPost<WriteExecutionResponse>(
    withProjectIdQuery(`/api/proposals/${encodeURIComponent(proposalId)}/execute`, projectId),
    {
      approvalSecret,
      confirmRealWrite
    }
  );
}

export function retryGovernedWriteExecutionOutbox({
  outboxId,
  projectId,
  reason,
  externalReviewConfirmed
}: {
  outboxId: string;
  projectId: string | null;
  reason: string;
  externalReviewConfirmed?: boolean;
}): Promise<WriteExecutionOutboxRetryResponse> {
  return apiPost<WriteExecutionOutboxRetryResponse>(
    withProjectIdQuery(`/api/proposals/execution-outbox/${encodeURIComponent(outboxId)}/retry`, projectId),
    { reason, ...(externalReviewConfirmed === undefined ? {} : { externalReviewConfirmed }) }
  );
}

export function revertGovernedWriteExecutionOutbox({
  outboxId,
  projectId,
  reason
}: {
  outboxId: string;
  projectId: string | null;
  reason?: string;
}): Promise<WriteExecutionRevertResponse> {
  return apiPost<WriteExecutionRevertResponse>(
    withProjectIdQuery(`/api/proposals/execution-outbox/${encodeURIComponent(outboxId)}/revert`, projectId),
    {
      attestation: "revert_as_current_principal",
      ...(reason?.trim() ? { reason: reason.trim() } : {})
    }
  );
}

export function createDataConnectionOutputFolder(
  request: CreateDataConnectionOutputFolderRequest
): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(request.currentProjectId)}/resources`,
    {
      resourceId: request.resourceId,
      name: request.folderName,
      kind: "folder",
      resourceType: "folder",
      icon: "folder-close",
      status: "draft",
      tags: ["data-connection", "output-folder"],
      metadata: {
        defaultOutputForSource: request.sourceName,
        sourceTypeName: request.sourceTypeName,
        generatedBy: "data-connection-source-wizard",
        ...(request.parentFolderId ? { parentFolderId: request.parentFolderId } : {}),
        ...(request.parentFolderName ? { parentFolderName: request.parentFolderName } : {}),
        parentFolderPath: request.parentFolderPath
      }
    }
  );
}

export type CreatedDataConnectionOutputFolder = PlatformProjectResourceRecord;

function uniqueResources(resources: PlatformProjectResourceRecord[]): PlatformProjectResourceRecord[] {
  const seen = new Set<string>();
  return resources.filter((resource) => {
    const key = `${resource.projectId}:${resource.resourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dataConnectionSourceMirrorStatusPath(
  path: string,
  query: DataConnectionSourceMirrorStatusQuery
): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string | number | undefined]> = [
    ["checkpointId", query.checkpointId],
    ["resourceId", query.resourceId],
    ["resourceType", query.resourceType],
    ["mirrorId", query.mirrorId],
    ["sourceId", query.sourceId],
    ["sourceInstanceId", query.sourceInstanceId],
    ["status", query.status],
    ["mode", query.mode],
    ["targetDatasetId", query.targetDatasetId],
    ["targetObjectTypeId", query.targetObjectTypeId],
    ["schemaDigest", query.schemaDigest],
    ["staleAfterSeconds", query.staleAfterSeconds],
    ["cursorDueAt", query.cursor?.dueAt],
    ["cursorCheckpointId", query.cursor?.checkpointId],
    ["limit", query.limit]
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `${path}?${encoded}` : path;
}

function dataConnectionSourceMirrorRunsPath(
  query: DataConnectionSourceMirrorRunsClientQuery
): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string | number | undefined]> = [
    ["resourceId", query.resourceId],
    ["resourceType", query.resourceType],
    ["runId", query.runId],
    ["mirrorId", query.mirrorId],
    ["sourceId", query.sourceId],
    ["sourceInstanceId", query.sourceInstanceId],
    ["status", query.status],
    ["mode", query.mode],
    ["targetDatasetId", query.targetDatasetId],
    ["targetObjectTypeId", query.targetObjectTypeId],
    ["schemaDigest", query.schemaDigest],
    ["cursorMirrorRunStartedAt", query.cursor?.startedAt],
    ["cursorMirrorRunId", query.cursor?.runId],
    ["limit", query.limit]
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `/api/data-connection/source-mirror-runs?${encoded}` : "/api/data-connection/source-mirror-runs";
}

function dataConnectionMirroredDatasetRowsPath(
  query: DataConnectionMirroredDatasetRowsClientQuery
): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string | number | boolean | undefined]> = [
    ["mirrorId", query.mirrorId],
    ["rowId", query.rowId],
    ["sourceId", query.sourceId],
    ["sourceInstanceId", query.sourceInstanceId],
    ["sourcePrimaryKey", query.sourcePrimaryKey],
    ["targetDatasetId", query.targetDatasetId],
    ["targetObjectTypeId", query.targetObjectTypeId],
    ["schemaDigest", query.schemaDigest],
    ["active", query.active],
    ["cursorUpdatedAt", query.cursor?.updatedAt],
    ["cursorRowId", query.cursor?.rowId],
    ["cursorMirrorId", query.cursor?.mirrorId],
    ["limit", query.limit]
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `/api/data-connection/mirrored-dataset/rows?${encoded}` : "/api/data-connection/mirrored-dataset/rows";
}

function dataConnectionMirrorSchemaReviewsPath(
  query: DataConnectionMirrorSchemaReviewsClientQuery
): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string | number | undefined]> = [
    ["resourceId", query.resourceId],
    ["resourceType", query.resourceType],
    ["status", query.status],
    ["changeStatus", query.changeStatus],
    ["mirrorId", query.mirrorId],
    ["sourceId", query.sourceId],
    ["sourceInstanceId", query.sourceInstanceId],
    ["targetDatasetId", query.targetDatasetId],
    ["targetObjectTypeId", query.targetObjectTypeId],
    ["datasetKernelRepairReviewId", query.datasetKernelRepairReviewId],
    ["schemaDigest", query.schemaDigest],
    ["fieldFingerprint", query.fieldFingerprint],
    ["cursorReviewRequestedAt", query.cursor?.requestedAt],
    ["cursorReviewId", query.cursor?.reviewId],
    ["limit", query.limit]
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `/api/data-connection/mirror-schema-reviews?${encoded}` : "/api/data-connection/mirror-schema-reviews";
}

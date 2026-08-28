import {
  randomUUID, isDeepStrictEqual,
  summarizeLogicFunctionRuns, PlatformPersistenceEvent,
  PlatformPersistenceEventQuery, PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim, PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint, PlatformPersistenceProjectionCheckpointKey,
  PlatformPersistenceProjectionLease, PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease, PlatformPersistenceRecord,
  PlatformPersistenceRecordKey, PlatformPersistenceRecordQuery,
  PlatformPersistenceRecordWriteExpectation, PlatformPersistenceStatus,
  PlatformPersistenceStoredEvent, PlatformPersistenceTransaction,
  PlatformPersistenceTransactionType, PlatformPersistenceTransactionQuery,
  PlatformPersistenceValueKey, PlatformPersistenceValueQuery,
  PlatformPersistenceValueRecord, PlatformPersistenceService,
  PlatformPersistenceWriteOperation, PlatformPersistenceAdvisoryLockAdmission,
  PlatformPersistenceAdvisoryLockMetrics, PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError, platformAdvisoryLockTimeoutMs,
  PlatformOntologyDefinitionProjection, PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation, PlatformOntologyVersionActivateOperation,
  PlatformOntologyVersionRecord, OntologyActiveVersion,
  OntologyHealthObservation, platformPersistenceProjectionHealth,
  PlatformPersistenceProjectionHealthRecordInput, boundedProjectResourceFileListLimit,
  DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME, decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor, decodeProjectResourceFileTransactionCursor,
  encodeProjectResourceFileBranchCursor, encodeProjectResourceFileCursor,
  encodeProjectResourceFileTransactionCursor, normalizeProjectResourceFileBranchName,
  projectResourceFileBranchResolutionChain, PlatformProjectResourceFileBranchCreateOptions,
  PlatformProjectResourceFileBranchListOptions, PlatformProjectResourceFileBranchListPage,
  PlatformProjectResourceFileBranchRecord, PlatformProjectResourceFileListOptions,
  PlatformProjectResourceFileListPage, PlatformProjectResourceFileTransactionListOptions,
  PlatformProjectResourceFileTransactionListPage, PlatformProjectResourceFileBlob,
  PlatformProjectResourceFileMetadata, PlatformProjectResourceFileStorageManifest,
  PlatformProjectResourceFileTransactionRecord, PlatformProjectResourceFileTransactionType,
  PlatformProjectRecord, PlatformProjectResourceRecord,
  decodeProjectCursor, decodeProjectResourceCursor,
  projectIsAfterCursor, projectResourceIsAfterCursor,
  PlatformProjectResourceSearchFilters, PlatformMaterializationJobClaimOptions,
  PlatformMaterializationJobListFilters, PlatformMaterializationJobRecord,
  PlatformMaterializationJobLeaseLostError, PlatformMaterializationJobStateConflictError,
  PlatformApplicationWorkbenchRecord, PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord, PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobContextCompaction, PlatformAgentJobRecord,
  PlatformAgentProviderUsageAlertRecord, PlatformAgentRuntimeBudgetPolicyRecord,
  PlatformAgentRunRecord, PlatformAgentSessionRecord,
  ModelStudioModelRecord, ModelStudioTrainingJobRecord,
  PlatformSecretMetadata, ResourceManagementAnomalyDetectorRecord,
  ResourceManagementAipUsageRecord, ResourceManagementBudgetRecord,
  ResourceManagementResourceQueueRecord, ResourceManagementUsageRecord,
  StoredAipControlSettings, CodeCommit,
  CodeRepository, PostgresCodeBranchRecord,
  PostgresCodeFileMetadata, PostgresCodeFileRecord,
  FoundryCodeBuildRecord, FoundryCodeProposalRecord,
  PlatformObjectProviderRegistryResponse, PlatformObjectRecord,
  matchesPlatformObjectPropertyFilters, matchesPlatformObjectSearch,
  platformObjectFilterMatcher, spatialPosition,
  spatialPositionInBounds, SpatialPosition,
  decodeFoundryConfigDraftCursor,
  decodeFoundryConfigPublishedDraftCursor, foundryConfigDraftAfterCursor,
  foundryConfigPublishedDraftAfterCursor, FoundryConfigDraftListOptions,
  FoundryConfigDraftRecord, FoundryConfigOntologyOverlayApprovalRecord,
  LogicDraftRecord, LogicEvalRunComparisonRecord,
  LogicEvalRunRecord, LogicFunctionMonitorRecord,
  LogicFunctionMonitoringAlertEvent, LogicFunctionMonitoringAlertRecord,
  LogicFunctionAlertNotificationRecord, LogicFunctionAlertSubscriptionRecord,
  LogicFunctionVersionRecord, LogicFunctionRunRecord,
  DataConnectionConnectorAgentRecord, DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord, DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotListFilters, DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionOperationRecord, DataConnectionSourceMirrorCheckpointListFilters,
  DataConnectionSourceMirrorCheckpointRecord, DataConnectionSourceAccessRecord,
  DataConnectionSourceMirrorGovernanceSummary, DataConnectionSourceMirrorHealthListFilters,
  DataConnectionSourceMirrorHealthSummary, DataConnectionSourceMirrorListFilters,
  DataConnectionSourceMirrorRecord, DataConnectionSourceMirrorRunListFilters,
  DataConnectionSourceMirrorRunRecord, DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord, DataConnectionSyncSnapshot,
  DataConnectionWriteBackProposalRecord, WriteExecutionOutboxRecord,
  WriteProposalRecord, ControlPanelApprovalRecord,
  MarketplaceInstallation, WorkshopDraftRecord,
  WorkshopPublishedAppRecord, StoredPlatformSecretEnvelope,
  PlatformWorkflowLineageRelationshipsSnapshot, PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageRemovedEdgeState, PlatformWorkflowLineageSettingsRecord,
  AgentSessionRecord, PlatformMemoryEntry,
  PlatformMemoryProposalRecord, PlatformMemorySkillRecord,
  PlatformMemoryLongTurnIngestJobPageOptions, PlatformMemoryLongTurnIngestJobQueuePointerPageOptions,
  PlatformMemorySettingsRecord, PersistedToolResultRecord,
  AiScenarioRunRecord, SqlStudioWorkspaceStateRecord,
  SqlStudioHistoryItem, PersistedCheckoutIntentRecord,
  PersistedSubscriptionRecord, PlatformSubscriptionPersistence,
  PlatformAssetGraphPersistedSnapshot, platformAssetGraphPersistedSnapshot,
  PlatformResourceManagementPersistence, platformAgentJobHasRuntimeContinuationClaimAffinity,
  PlatformAgentProviderUsageState, PlatformAgentRuntimeSessionFileRecord,
  PlatformGovernedWriteAuditEvent, claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobHasRuntimeDynamicSubplanClaimAffinity, platformAgentJobsRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems, PlatformObjectIndexHistoryEntry,
  PlatformObjectIndexObjectListOptions, PlatformObjectIndexSnapshot,
  PlatformObjectLinkRecord, PlatformObjectSetMemberCollectionKind,
  PlatformObjectSetMemberRecord, PlatformObjectSetIndexRecord,
  platformObjectSetQueryMembershipVersion, decodePlatformObjectIndexCursor,
  decodePlatformObjectIndexHistoryCursor, decodePlatformObjectSetMemberCursor,
  encodePlatformObjectSetMemberCursor, encodePlatformObjectIndexCursor,
  encodePlatformObjectIndexHistoryCursor, platformObjectSetHistoryCoverageSummary,
  StoredModelResourceRegistry, PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord, decodePersistenceRecordCursor,
  decodePersistenceEventCursor, decodePersistenceValueCursor,
  persistenceRecordAfterCursor, persistenceEventAfterCursor,
  persistenceValueAfterCursor, PlatformPersistenceConflictError,
  persistenceTransactionContentMatches, projectionBatchLimit,
  DEFAULT_PLATFORM_ORGANIZATION_ID, DEFAULT_PLATFORM_SPACE_ID,
  platformTenantScope, PlatformTenantScope,
  NotepadAiApplicationAuditRecord, NotepadAiApplicationPreparationRecord,
  NotepadAiJobRecord, NotepadAiProposalAuditRecord,
  NotepadAiSessionMessageRecord, NotepadAiSessionRecord,
  claimNotepadAiJob, NOTEPAD_AI_APPLICATION_RECORD_TYPE,
  NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE, NOTEPAD_AI_AUDIT_AREA,
  NOTEPAD_AI_PROPOSAL_RECORD_TYPE, NOTEPAD_AI_JOB_AREA,
  NOTEPAD_AI_JOB_RECORD_TYPE, NOTEPAD_AI_SESSION_AREA,
  NOTEPAD_AI_SESSION_MESSAGE_RECORD_TYPE, NOTEPAD_AI_SESSION_RECORD_TYPE,
  createPlatformGovernedExternalTaskPersistence, PipelineEventReplayGovernanceStatusRecord,
  PipelineEventReplayGovernanceAlertEvent, PipelineEventReplayGovernanceSchedulerRunEvidence,
} from "./platform_persistence_memory_dependencies.test_support.js";
import {
  dataConnectionAuditKey, dataConnectionAuditKeyPrefix,
  dataConnectionAuditRecordMatches, memoryDataConnectionSourceMirrorHealthSummary,
  memoryDataConnectionSourceMirrorGovernanceSummary, memorySourceMirrorStaleAfterSeconds,
  latestMemoryTimestamp, maxMemoryNumber,
  dataConnectionMirrorSchemaReviewMatches, dataConnectionSourceMirrorMatches,
  dataConnectionSourceMirrorRunMatches, dataConnectionSourceMirrorCheckpointMatches,
  dataConnectionSourceMirrorCheckpointRunnableDueAtOrBefore, dataConnectionSourceMirrorCheckpointDueCursorAt,
  dataConnectionMirrorSchemaSnapshotMatches, dataConnectionMirroredDatasetRowMatches,
  dataConnectionMirroredDatasetRowEventMatches, dataConnectionMirroredDatasetRowFromEvent,
} from "./platform_persistence_memory_helpers_data_connection.test_support.js";
import {
  coreAuditKey, coreAuditKeyPrefix,
  memoryKey, memoryKeyPrefix,
  codeKey, codeKeyPrefix,
  codeScopedKey, codeScopedKeyPrefix,
  codeFileKey, codeFileKeyPrefix,
  codeFileMetadata, scenarioRunKey,
  scenarioRunKeyPrefix, sqlStudioKey,
  applicationWorkbenchKey, applicationWorkbenchKeyPrefix,
  modelStudioKey, modelStudioKeyPrefix,
  matchesModelStudioKey, secretKey,
  secretKeyPrefix, secretMetadataFromEnvelope,
  secretOwnerMatches, objectKey,
  objectKeyPrefix, objectRecordMapKey,
  objectLinkMapKey,
} from "./platform_persistence_memory_helpers_records.test_support.js";
import {
  memoryProjectObjectIndexReplacement, appendMemoryHistoricalProjectObjectIndex,
  clearObjectIndexMaps, experienceKey,
  matchesExperienceKey, checkpointKey,
  projectionLeaseKey, projectionIdentityKey,
  projectionStreamKey, materializationJobKey,
  materializationJobKeyPrefix, matchesMaterializationJobFilters,
  matchesMaterializationJobClaim, compareMaterializationJobs,
  boundedMaterializationJobLimit, boundedMaterializationLeaseMs,
  projectResourceFileCollectionKey, cleanString,
  sameTenant, replaceMemoryObjectSetMembers,
  objectSetMemberKeyPrefix, matchesIndexedObjectQuery,
  matchesIndexedObjectFilters, memoryIndexedObjectExpressionMatcher,
  recordPayloadStatusEquals, recordMatchesPayloadTextFilters,
  payloadPathValue, matchesIndexedObjectScope,
  indexedObjectProjectBinding, compareIndexedObjectRecords,
  compareIndexedObjectRecordToCursor, normalizedExcludeProjectIds,
  writeProposalVisibleForScope, writeOutboxVisibleForScope,
  writeOutboxEligibleForDrain, validIsoDate,
  tenantOrganizationId, tenantSpaceId,
} from "./platform_persistence_memory_helpers_objects.test_support.js";

export function compareProjectResourceFileMetadata(
  left: PlatformProjectResourceFileMetadata,
  right: PlatformProjectResourceFileMetadata
): number {
  return left.createdAt.localeCompare(right.createdAt) || left.fileId.localeCompare(right.fileId);
}

export function compareProjectResourceFileCursor(
  file: PlatformProjectResourceFileMetadata,
  cursor: { createdAt: string; fileId: string }
): number {
  return file.createdAt.localeCompare(cursor.createdAt) || file.fileId.localeCompare(cursor.fileId);
}

export function compareProjectResourceFileTransaction(
  left: PlatformProjectResourceFileTransactionRecord,
  right: PlatformProjectResourceFileTransactionRecord
): number {
  return right.committedAt.localeCompare(left.committedAt) || right.transactionId.localeCompare(left.transactionId);
}

export function compareProjectResourceFileTransactionCursor(
  transaction: PlatformProjectResourceFileTransactionRecord,
  cursor: { committedAt: string; transactionId: string }
): number {
  return cursor.committedAt.localeCompare(transaction.committedAt) || cursor.transactionId.localeCompare(transaction.transactionId);
}

export function compareProjectResourceFileBranch(
  left: PlatformProjectResourceFileBranchRecord,
  right: PlatformProjectResourceFileBranchRecord
): number {
  return left.branchName.localeCompare(right.branchName);
}

export function projectResourceFileTransactionViewKey(collectionKey: string, transactionId: string): string {
  return `${collectionKey}\0${transactionId}`;
}

export function subscriptionKey(namespace: string, userId: string): string {
  return `${namespace}\0${userId}`;
}

export function subscriptionCheckoutIntentKey(namespace: string, referenceId: string): string {
  return `${namespace}\0${referenceId}`;
}

export function resourceManagementKey(input: {
  namespace: string;
  id: string;
  tenant?: PlatformTenantScope;
  organizationId?: string;
  spaceId?: string;
}): string {
  const tenant = input.tenant ?? input;
  return [
    tenantOrganizationId(tenant),
    tenantSpaceId(tenant),
    input.namespace,
    input.id
  ].join("\0");
}

export function resourceManagementKeyPrefix(namespace: string, tenant: PlatformTenantScope = {}): string {
  return [
    tenantOrganizationId(tenant),
    tenantSpaceId(tenant),
    namespace,
    ""
  ].join("\0");
}

export function listMemoryResourceManagementRecords<T>(
  records: Map<string, T>,
  namespace: string,
  tenant: PlatformTenantScope,
  compare: (left: T, right: T) => number
): T[] {
  const prefix = resourceManagementKeyPrefix(namespace, tenant);
  return Array.from(records.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, record]) => record)
    .sort(compare);
}

export function boundedResourceManagementLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return 500;
  return Math.max(1, Math.min(Math.floor(value ?? 500), 500));
}

export function recordKey(key: PlatformPersistenceRecordKey): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.area,
    key.recordType,
    key.recordId
  ].join("\0");
}

export function valueKey(key: PlatformPersistenceValueKey): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.area,
    key.key
  ].join("\0");
}

export function foundryConfigKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  id: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.id
  ].join("\0");
}

export function foundryConfigKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    ""
  ].join("\0");
}

export function projectKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  id: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.id
  ].join("\0");
}

export function projectKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace
  ].join("\0");
}

export function projectResourceKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.projectId,
    key.resourceId
  ].join("\0");
}

export function projectResourceKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.projectId
  ].join("\0");
}

export function projectResourceNamespaceKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    ""
  ].join("\0");
}

export function normalizedMemoryProjectResourceSearchProjectIds(
  filters: PlatformProjectResourceSearchFilters
): Set<string> | null {
  const values = filters.projectIds?.map((projectId) => projectId.trim()).filter(Boolean) ?? [];
  return values.length ? new Set(values) : null;
}

export function memoryProjectResourceMatchesQuery(resource: PlatformProjectResourceRecord, query: string | null | undefined): boolean {
  const terms = (query ?? "").toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/i).map((term) => term.trim()).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    resource.name,
    resource.resourceId,
    resource.kind,
    resource.resourceType,
    resource.status,
    resource.section,
    resource.sourceUrl,
    ...(resource.tags ?? []),
    ...(resource.fileNames ?? []),
    safeMemoryJsonText(resource.metadata)
  ].filter(Boolean).join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function safeMemoryJsonText(value: unknown): string {
  if (!value) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

export function limitMemoryProjectResourcesPerProject(
  rows: PlatformProjectResourceRecord[],
  limitPerProject: number
): PlatformProjectResourceRecord[] {
  const counts = new Map<string, number>();
  const limited: PlatformProjectResourceRecord[] = [];
  for (const resource of rows) {
    const count = counts.get(resource.projectId) ?? 0;
    if (count >= limitPerProject) continue;
    counts.set(resource.projectId, count + 1);
    limited.push(resource);
  }
  return limited;
}

export function memoryCodeFileMatchesExtensions(path: string, extensions: readonly string[] | undefined): boolean {
  const normalized = normalizedMemoryCodeFileExtensions(extensions);
  return !normalized.length || normalized.some((extension) => path.toLowerCase().endsWith(extension));
}

export function normalizedMemoryCodeFileExtensions(values: readonly string[] | undefined): string[] {
  return Array.from(new Set((values ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter((value) => /^\.[a-z0-9]+$/.test(value))
  ));
}

export function logicDraftKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  draftId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.draftId
  ].join("\0");
}

export function logicDraftKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace
  ].join("\0");
}

export function logicFunctionVersionKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  functionId: string;
  version: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.functionId,
    key.version
  ].join("\0");
}

export function logicNamedKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  id: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.id
  ].join("\0");
}

export function logicRunKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  runId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.runId
  ].join("\0");
}

export function logicEvalRunKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  evalRunId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.evalRunId
  ].join("\0");
}

export function logicEvalComparisonKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  comparisonId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.comparisonId
  ].join("\0");
}

export function logicKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace
  ].join("\0");
}

export function workflowLineageRelationshipKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  runtimeId: string;
  relationshipId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.runtimeId,
    key.relationshipId
  ].join("\0");
}

export function workflowLineageRemovedEdgeKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  runtimeId: string;
  edgeId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.runtimeId,
    key.edgeId
  ].join("\0");
}

export function workflowLineageKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  runtimeId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.runtimeId
  ].join("\0");
}

export function workflowLineageKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  runtimeId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.runtimeId
  ].join("\0");
}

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
  compareProjectResourceFileMetadata, compareProjectResourceFileCursor,
  compareProjectResourceFileTransaction, compareProjectResourceFileTransactionCursor,
  compareProjectResourceFileBranch, projectResourceFileTransactionViewKey,
  subscriptionKey, subscriptionCheckoutIntentKey,
  resourceManagementKey, resourceManagementKeyPrefix,
  listMemoryResourceManagementRecords, boundedResourceManagementLimit,
  recordKey, valueKey,
  foundryConfigKey, foundryConfigKeyPrefix,
  projectKey, projectKeyPrefix,
  projectResourceKey, projectResourceKeyPrefix,
  projectResourceNamespaceKeyPrefix, normalizedMemoryProjectResourceSearchProjectIds,
  memoryProjectResourceMatchesQuery, safeMemoryJsonText,
  limitMemoryProjectResourcesPerProject, memoryCodeFileMatchesExtensions,
  normalizedMemoryCodeFileExtensions, logicDraftKey,
  logicDraftKeyPrefix, logicFunctionVersionKey,
  logicNamedKey, logicRunKey,
  logicEvalRunKey, logicEvalComparisonKey,
  logicKeyPrefix, workflowLineageRelationshipKey,
  workflowLineageRemovedEdgeKey, workflowLineageKey,
  workflowLineageKeyPrefix,
} from "./platform_persistence_memory_helpers_keys.test_support.js";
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

export function coreAuditKey(key: {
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

export function coreAuditKeyPrefix(key: {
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

export function memoryKey(key: {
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

export function memoryKeyPrefix(key: {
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

export function codeKey(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  id: string;
}): string {
  return [
    tenantOrganizationId(input.tenant ?? {}),
    tenantSpaceId(input.tenant ?? {}),
    input.namespace,
    input.id
  ].join("\0");
}

export function codeKeyPrefix(input: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace
  ].join("\0");
}

export function codeScopedKey(input: {
  namespace: string;
  repoId: string;
  tenant?: { organizationId?: string; spaceId?: string };
  id: string;
}): string {
  return [
    tenantOrganizationId(input.tenant ?? {}),
    tenantSpaceId(input.tenant ?? {}),
    input.namespace,
    input.repoId,
    input.id
  ].join("\0");
}

export function codeScopedKeyPrefix(input: {
  namespace: string;
  repoId: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return `${[
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace,
    input.repoId
  ].join("\0")}\0`;
}

export function codeFileKey(input: {
  namespace: string;
  repoId: string;
  path: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace,
    input.repoId,
    input.path
  ].join("\0");
}

export function codeFileKeyPrefix(input: {
  namespace: string;
  repoId: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return `${[
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace,
    input.repoId
  ].join("\0")}\0`;
}

export function codeFileMetadata(file: PostgresCodeFileRecord): PostgresCodeFileMetadata {
  return {
    repoId: file.repoId,
    path: file.path,
    language: file.language,
    size: file.size,
    modifiedAt: file.modifiedAt,
    ...(file.deleted ? { deleted: file.deleted } : {}),
    ...(file.deletedAt ? { deletedAt: file.deletedAt } : {}),
    ...(file.deletedBy ? { deletedBy: file.deletedBy } : {}),
    ...(file.updatedBy ? { updatedBy: file.updatedBy } : {})
  };
}

export function scenarioRunKey(key: {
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

export function scenarioRunKeyPrefix(key: {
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

export function sqlStudioKey(key: {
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

export function applicationWorkbenchKey(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  applicationId: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.applicationId
  ].join("\0");
}

export function applicationWorkbenchKeyPrefix(key: {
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

export function modelStudioKey(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  id: string;
}): string {
  return [
    tenantOrganizationId(input.tenant ?? {}),
    tenantSpaceId(input.tenant ?? {}),
    input.namespace,
    input.id
  ].join("\0");
}

export function modelStudioKeyPrefix(input: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace
  ].join("\0");
}

export function matchesModelStudioKey(input: string, filters: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): boolean {
  return input.startsWith(modelStudioKeyPrefix(filters));
}

export function secretKey(input: {
  namespace: string;
  ref: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    input.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    input.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
    input.namespace,
    input.ref
  ].join("\u0000");
}

export function secretKeyPrefix(input: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    input.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
    input.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
    input.namespace
  ].join("\u0000") + "\u0000";
}

export function secretMetadataFromEnvelope(secret: StoredPlatformSecretEnvelope): PlatformSecretMetadata {
  return {
    kind: "platform_secret_ref",
    scope: secret.scope,
    purpose: secret.purpose,
    ref: secret.ref,
    ...(secret.label ? { label: secret.label } : {}),
    ...(secret.ownerUserId ? { ownerUserId: secret.ownerUserId } : {}),
    ...(secret.ownerUsername ? { ownerUsername: secret.ownerUsername } : {}),
    createdAt: secret.createdAt,
    updatedAt: secret.updatedAt,
    ...(secret.updatedBy ? { updatedBy: secret.updatedBy } : {}),
    status: "configured"
  };
}

export function secretOwnerMatches(
  secret: StoredPlatformSecretEnvelope,
  owner?: { userId?: string; username?: string }
): boolean {
  if (!owner) return true;
  const ownerUserId = cleanString(owner.userId);
  const ownerUsername = cleanString(owner.username)?.toLowerCase();
  return Boolean(
    (ownerUserId && secret.ownerUserId === ownerUserId) ||
    (ownerUsername && secret.ownerUsername?.toLowerCase() === ownerUsername)
  );
}

export function objectKey(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  id: string;
}): string {
  return [
    tenantOrganizationId(input.tenant ?? {}),
    tenantSpaceId(input.tenant ?? {}),
    input.namespace,
    input.id
  ].join("\0");
}

export function objectKeyPrefix(input: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(input),
    tenantSpaceId(input),
    input.namespace
  ].join("\0");
}

export function objectRecordMapKey(record: { objectTypeId: string; objectId: string }): string {
  return `${record.objectTypeId}:${record.objectId}`;
}

export function objectLinkMapKey(link: PlatformObjectLinkRecord): string {
  return `${link.sourceObjectTypeId}:${link.sourceObjectId}:${link.linkTypeId}:${link.targetObjectId}:${link.targetObjectTypeId ?? ""}`;
}

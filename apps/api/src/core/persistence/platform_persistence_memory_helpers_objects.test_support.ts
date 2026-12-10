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
  SqlStudioHistoryItem,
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

export function memoryProjectObjectIndexReplacement(
  operation: Extract<PlatformPersistenceWriteOperation, { kind: "object-index.replace-project" }>,
  state: {
    objectProviders: Map<string, PlatformObjectProviderRegistryResponse["providers"][number]>;
    indexedObjects: Map<string, { payload: unknown; updatedAt: string }>;
    indexedLinks: Map<string, PlatformObjectLinkRecord>;
    objectIndexSnapshots: Map<string, PlatformObjectIndexSnapshot>;
  }
): Extract<PlatformPersistenceWriteOperation, { kind: "object-index.replace" }> {
  const prefix = objectKeyPrefix(operation);
  const latest = state.objectIndexSnapshots.get(objectKey({
    namespace: operation.namespace,
    tenant: operation,
    id: "latest"
  }));
  if (latest?.snapshotId === operation.snapshot.snapshotId) {
    return {
      ...operation,
      kind: "object-index.replace",
      providers: Array.from(state.objectProviders.entries()).filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
      objects: Array.from(state.indexedObjects.entries()).filter(([key]) => key.startsWith(prefix)).map(([, value]) => value.payload as PlatformObjectRecord),
      links: Array.from(state.indexedLinks.entries()).filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
      snapshot: latest
    };
  }
  const latestSnapshotId = latest?.snapshotId ?? null;
  if (latestSnapshotId !== operation.expectedLatestSnapshotId) {
    throw new PlatformPersistenceConflictError(`object index project replacement base changed: expected ${operation.expectedLatestSnapshotId ?? "none"}, got ${latestSnapshotId ?? "none"}`);
  }
  const encodedProjectPrefix = `dataset:${encodeURIComponent(operation.projectId)}:`;
  const belongsToProject = (dataSourceId: string | undefined) => dataSourceId?.startsWith(encodedProjectPrefix) ?? false;
  const currentObjects = Array.from(state.indexedObjects.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, value]) => value.payload as PlatformObjectRecord);
  const currentObjectsByKey = new Map(currentObjects.map((record) => [objectRecordMapKey(record), record]));
  const objects = new Map(currentObjects
    .filter((record) => !belongsToProject(record.source?.dataSourceId))
    .map((record) => [objectRecordMapKey(record), record]));
  for (const record of operation.objects) objects.set(objectRecordMapKey(record), record);
  const links = new Map(Array.from(state.indexedLinks.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, link]) => link)
    .filter((link) => !belongsToProject(currentObjectsByKey.get(`${link.sourceObjectTypeId}:${link.sourceObjectId}`)?.source?.dataSourceId))
    .map((link) => [objectLinkMapKey(link), link]));
  for (const link of operation.links) links.set(objectLinkMapKey(link), link);
  const providers = new Map(Array.from(state.objectProviders.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, provider]) => provider)
    .filter((provider) => !belongsToProject(provider.dataSourceId))
    .map((provider) => [provider.id, provider]));
  for (const provider of operation.providers) providers.set(provider.id, provider);
  const replacementObjects = Array.from(objects.values());
  return {
    kind: "object-index.replace",
    namespace: operation.namespace,
    organizationId: operation.organizationId,
    spaceId: operation.spaceId,
    indexedAt: operation.indexedAt,
    providers: Array.from(providers.values()),
    objects: replacementObjects,
    links: Array.from(links.values()),
    snapshot: {
      ...operation.snapshot,
      totalObjects: replacementObjects.length,
      totalLinks: links.size,
      objectTypes: replacementObjects.reduce<Record<string, number>>((counts, record) => {
        counts[record.objectTypeId] = (counts[record.objectTypeId] ?? 0) + 1;
        return counts;
      }, {})
    }
  };
}

export function appendMemoryHistoricalProjectObjectIndex(
  operation: Extract<PlatformPersistenceWriteOperation, { kind: "object-index.append-historical-project" }>,
  state: {
    objectIndexSnapshots: Map<string, PlatformObjectIndexSnapshot>;
    objectIndexSnapshotHistory: Map<string, PlatformObjectIndexSnapshot[]>;
    objectIndexHistory: Map<string, PlatformObjectIndexHistoryEntry[]>;
  }
): void {
  const latest = state.objectIndexSnapshots.get(objectKey({ namespace: operation.namespace, tenant: operation, id: "latest" }));
  if (latest?.snapshotId !== operation.expectedLatestSnapshotId) {
    throw new Error(`object index historical append latest anchor changed: expected ${operation.expectedLatestSnapshotId}, got ${latest?.snapshotId ?? "none"}`);
  }
  const historyKey = objectKey({ namespace: operation.namespace, tenant: operation, id: "history" });
  const snapshots = state.objectIndexSnapshotHistory.get(historyKey) ?? [];
  if (snapshots.some((snapshot) => snapshot.snapshotId === operation.snapshot.snapshotId)) return;
  const base = snapshots.find((snapshot) => snapshot.snapshotId === operation.baseSnapshotId);
  if (!base) throw new Error(`object index historical append base ${operation.baseSnapshotId} is not retained`);
  if (base.indexedAt > operation.indexedAt || operation.indexedAt >= latest.indexedAt) {
    throw new Error("object index historical append timestamp must be between its retained base and current latest snapshot");
  }
  const encodedProjectPrefix = `dataset:${encodeURIComponent(operation.projectId)}:`;
  if (operation.objects.some((record) => !record.source?.dataSourceId?.startsWith(encodedProjectPrefix))) {
    throw new Error("object index historical append object escaped the approved project scope");
  }
  const replaceKeys = new Set(operation.replaceRefs.map((ref) => `${ref.objectTypeId}:${ref.objectId}`));
  const baseObjects = new Map<string, PlatformObjectRecord>();
  const prefix = objectKeyPrefix(operation);
  for (const [key, entries] of state.objectIndexHistory.entries()) {
    if (!key.startsWith(prefix)) continue;
    const entry = entries.find((candidate) => candidate.snapshot.snapshotId === base.snapshotId);
    if (entry?.record) baseObjects.set(objectRecordMapKey(entry.record), entry.record);
  }
  for (const key of replaceKeys) baseObjects.delete(key);
  for (const record of operation.objects) baseObjects.set(objectRecordMapKey(record), record);
  const objects = [...baseObjects.values()];
  const snapshot: PlatformObjectIndexSnapshot = {
    ...operation.snapshot,
    totalObjects: objects.length,
    totalLinks: operation.links.length,
    objectTypes: objects.reduce<Record<string, number>>((counts, record) => {
      counts[record.objectTypeId] = (counts[record.objectTypeId] ?? 0) + 1;
      return counts;
    }, {})
  };
  state.objectIndexSnapshotHistory.set(historyKey, [
    snapshot,
    ...snapshots
  ].sort((left, right) => right.indexedAt.localeCompare(left.indexedAt) || right.snapshotId.localeCompare(left.snapshotId)));
  const allKeys = new Set([...baseObjects.keys(), ...replaceKeys]);
  for (const key of allKeys) {
    const historyObjectKey = objectKey({ namespace: operation.namespace, tenant: operation, id: key });
    const prior = state.objectIndexHistory.get(historyObjectKey) ?? [];
    state.objectIndexHistory.set(historyObjectKey, [
      { snapshot, record: baseObjects.get(key) ?? null },
      ...prior
    ].sort((left, right) => right.snapshot.indexedAt.localeCompare(left.snapshot.indexedAt) || right.snapshot.snapshotId.localeCompare(left.snapshot.snapshotId)));
  }
}

export function clearObjectIndexMaps(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  objectProviders: Map<string, PlatformObjectProviderRegistryResponse["providers"][number]>;
  indexedObjects: Map<string, { payload: unknown; updatedAt: string }>;
  indexedLinks: Map<string, PlatformObjectLinkRecord>;
  objectIndexSnapshots: Map<string, PlatformObjectIndexSnapshot>;
}): void {
  const prefix = objectKeyPrefix({
    namespace: input.namespace,
    organizationId: input.tenant?.organizationId,
    spaceId: input.tenant?.spaceId
  });
  for (const key of [...input.objectProviders.keys()]) {
    if (key.startsWith(prefix)) input.objectProviders.delete(key);
  }
  for (const key of [...input.indexedObjects.keys()]) {
    if (key.startsWith(prefix)) input.indexedObjects.delete(key);
  }
  for (const key of [...input.indexedLinks.keys()]) {
    if (key.startsWith(prefix)) input.indexedLinks.delete(key);
  }
  for (const key of [...input.objectIndexSnapshots.keys()]) {
    if (key.startsWith(prefix)) input.objectIndexSnapshots.delete(key);
  }
}

export function experienceKey(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  id: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}): string {
  return [
    tenantOrganizationId(input.tenant ?? {}),
    tenantSpaceId(input.tenant ?? {}),
    input.namespace,
    input.projectId ?? "",
    input.resourceId ?? "",
    input.resourceType ?? "",
    input.id
  ].join("\0");
}

export function matchesExperienceKey(key: string, input: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  installationId?: string;
}): boolean {
  const [organizationId, spaceId, namespace, projectId, resourceId, resourceType, installationId] = key.split("\0");
  return organizationId === tenantOrganizationId(input) &&
    spaceId === tenantSpaceId(input) &&
    namespace === input.namespace &&
    (!input.projectId || projectId === input.projectId) &&
    (!input.resourceId || resourceId === input.resourceId) &&
    (!input.resourceType || resourceType === input.resourceType) &&
    (!input.installationId || installationId === input.installationId);
}

export function checkpointKey(key: PlatformPersistenceProjectionCheckpointKey): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.area,
    key.projectionId,
    key.stream
  ].join("\0");
}

export function projectionLeaseKey(key: { namespace: string; area: string; projectionId: string; stream: string; organizationId?: string; spaceId?: string }): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.area,
    key.projectionId,
    key.stream
  ].join("\0");
}

export function projectionIdentityKey(key: { namespace: string; area: string; projectionId: string; stream: string; organizationId?: string; spaceId?: string }): string {
  return projectionLeaseKey(key);
}

export function projectionStreamKey(key: { namespace: string; area: string; stream: string; organizationId?: string; spaceId?: string }): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.area,
    key.stream
  ].join("\0");
}

export function materializationJobKey(key: {
  namespace: string;
  jobId: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace,
    key.jobId
  ].join("\0");
}

export function materializationJobKeyPrefix(key: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
}): string {
  return [
    tenantOrganizationId(key),
    tenantSpaceId(key),
    key.namespace
  ].join("\0") + "\0";
}

export function matchesMaterializationJobFilters(
  job: PlatformMaterializationJobRecord,
  filters: PlatformMaterializationJobListFilters
): boolean {
  return (!filters.status || job.status === filters.status) &&
    (!filters.kind || job.kind === filters.kind) &&
    (!filters.targetKind || job.target.kind === filters.targetKind) &&
    (!filters.projectId || job.target.projectId === filters.projectId) &&
    (!filters.materializationId || job.materializationId === filters.materializationId);
}

export function matchesMaterializationJobClaim(
  job: PlatformMaterializationJobRecord,
  options: PlatformMaterializationJobClaimOptions,
  now: string
): boolean {
  const statusClaimable = job.status === "queued" || (job.status === "running" && (job.leaseUntil ?? "") <= now);
  return statusClaimable &&
    (!options.kinds?.length || options.kinds.includes(job.kind)) &&
    (!options.projectId || job.target.projectId === options.projectId);
}

export function compareMaterializationJobs(left: PlatformMaterializationJobRecord, right: PlatformMaterializationJobRecord): number {
  return (right.priority ?? 0) - (left.priority ?? 0) ||
    left.queuedAt.localeCompare(right.queuedAt) ||
    left.jobId.localeCompare(right.jobId);
}

export function boundedMaterializationJobLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(Math.floor(value ?? 100), 500));
}

export function boundedMaterializationLeaseMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return 30_000;
  return Math.max(1000, Math.min(Math.floor(value ?? 30_000), 30 * 60 * 1000));
}

export function projectResourceFileCollectionKey(key: {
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

export function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function sameTenant(
  left: { organizationId?: string; spaceId?: string },
  right: { organizationId?: string; spaceId?: string }
): boolean {
  return tenantOrganizationId(left) === tenantOrganizationId(right)
    && tenantSpaceId(left) === tenantSpaceId(right);
}

export function replaceMemoryObjectSetMembers(
  members: Map<string, { collectionKind: PlatformObjectSetMemberCollectionKind; objectSetId: string; objectTypeId?: string; objectId: string; ordinal: number }>,
  input: {
    namespace: string;
    tenant: { organizationId?: string; spaceId?: string };
    collectionKind: PlatformObjectSetMemberCollectionKind;
    objectSetId: string;
    objectTypeId?: string;
    objectIds: string[];
    /** Native query materialization preserves each row's actual type. */
    objectTypeIds?: string[];
  }
): void {
  if(input.objectTypeIds&&input.objectTypeIds.length!==input.objectIds.length)throw new Error("Native ObjectSet member identities are incomplete");
  const prefix = objectSetMemberKeyPrefix(input);
  for (const key of [...members.keys()]) {
    if (key.startsWith(prefix)) members.delete(key);
  }
  input.objectIds.forEach((objectId, ordinal) => {
    const objectTypeId=input.objectTypeIds?.[ordinal]??input.objectTypeId;
    members.set(`${prefix}${ordinal}`, {
      collectionKind: input.collectionKind,
      objectSetId: input.objectSetId,
      ...(objectTypeId ? { objectTypeId } : {}),
      objectId,
      ordinal
    });
  });
}

export function objectSetMemberKeyPrefix(input: {
  namespace: string;
  tenant?: { organizationId?: string; spaceId?: string };
  organizationId?: string;
  spaceId?: string;
  collectionKind: PlatformObjectSetMemberCollectionKind;
  objectSetId: string;
}): string {
  const tenant = input.tenant ?? input;
  return [
    tenantOrganizationId(tenant),
    tenantSpaceId(tenant),
    input.namespace,
    input.collectionKind,
    input.objectSetId,
    ""
  ].join("\0");
}

export function matchesIndexedObjectQuery(record: PlatformObjectRecord, query?: string): boolean {
  if (!query?.trim()) return true;
  return matchesPlatformObjectSearch(query, [
    record.objectTypeId,
    record.objectId,
    record.displayName,
    ...Object.values(record.properties).map((value) => String(value ?? ""))
  ]);
}

export function matchesIndexedObjectFilters(record: PlatformObjectRecord, filters?: Record<string, unknown>): boolean {
  return matchesPlatformObjectPropertyFilters(record.properties, filters);
}

export function memoryIndexedObjectExpressionMatcher(
  namespace: string,
  options: PlatformObjectIndexObjectListOptions,
  indexedObjects: Map<string, { payload: unknown; updatedAt: string }>,
  indexedLinks: Map<string, PlatformObjectLinkRecord>
) {
  const prefix = objectKeyPrefix({ namespace, ...options });
  const records = Array.from(indexedObjects.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, record]) => record.payload as PlatformObjectRecord);
  const links = Array.from(indexedLinks.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, link]) => link);
  return platformObjectFilterMatcher(records, links);
}

export function recordPayloadStatusEquals(payload: unknown, expected: string): boolean {
  return typeof payload === "object" &&
    payload !== null &&
    "status" in payload &&
    String((payload as { status?: unknown }).status ?? "") === expected;
}

export function recordMatchesPayloadTextFilters(
  payload: unknown,
  filters: PlatformPersistenceRecordQuery["payloadTextFilters"] = []
): boolean {
  return filters.every((filter) => String(payloadPathValue(payload, filter.path) ?? "") === filter.equals);
}

export function payloadPathValue(payload: unknown, path: string[]): unknown {
  let current = payload;
  for (const key of path) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function matchesIndexedObjectScope(
  record: PlatformObjectRecord,
  request: { projectId?: string; resourceId?: string; scope?: "global" | "project" | "all" }
): boolean {
  const binding = indexedObjectProjectBinding(record.source?.dataSourceId);
  if (!request.projectId) {
    return request.scope === "all" || !binding;
  }
  if (!binding) return false;
  return binding.projectId === request.projectId &&
    (!request.resourceId || binding.resourceId === request.resourceId);
}

export function indexedObjectProjectBinding(dataSourceId?: string): { projectId: string; resourceId: string } | null {
  const parts = dataSourceId?.trim().split(":") ?? [];
  if (parts.length !== 3 || parts[0] !== "dataset") return null;
  try {
    const projectId = decodeURIComponent(parts[1]);
    const resourceId = decodeURIComponent(parts[2]);
    return projectId && resourceId ? { projectId, resourceId } : null;
  } catch {
    return null;
  }
}

export function compareIndexedObjectRecords(
  left: { payload: PlatformObjectRecord; updatedAt: string },
  right: { payload: PlatformObjectRecord; updatedAt: string }
): number {
  return right.updatedAt.localeCompare(left.updatedAt) ||
    right.payload.objectId.localeCompare(left.payload.objectId) ||
    right.payload.objectTypeId.localeCompare(left.payload.objectTypeId);
}

export function compareIndexedObjectRecordToCursor(
  record: { payload: PlatformObjectRecord; updatedAt: string },
  cursor: { updatedAt: string; objectId: string; objectTypeId?: string }
): number {
  return cursor.updatedAt.localeCompare(record.updatedAt) ||
    cursor.objectId.localeCompare(record.payload.objectId) ||
    (cursor.objectTypeId?.localeCompare(record.payload.objectTypeId) ?? 0);
}

export function normalizedExcludeProjectIds(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

export function writeProposalVisibleForScope(
  proposal: WriteProposalRecord,
  filters: { projectId?: string; resourceId?: string; resourceType?: string; organizationId?: string; spaceId?: string }
): boolean {
  return (!filters.projectId || proposal.projectId === filters.projectId) &&
    (!filters.resourceId || proposal.resourceId === filters.resourceId) &&
    (!filters.resourceType || proposal.resourceType === filters.resourceType) &&
    (!filters.organizationId || proposal.organizationId === filters.organizationId) &&
    (!filters.spaceId || proposal.spaceId === filters.spaceId);
}

export function writeOutboxVisibleForScope(
  outbox: WriteExecutionOutboxRecord,
  filters: { projectId?: string; resourceId?: string; resourceType?: string; organizationId?: string; spaceId?: string }
): boolean {
  return (!filters.projectId || outbox.projectId === filters.projectId) &&
    (!filters.resourceId || outbox.resourceId === filters.resourceId) &&
    (!filters.resourceType || outbox.resourceType === filters.resourceType) &&
    (!filters.organizationId || outbox.organizationId === filters.organizationId) &&
    (!filters.spaceId || outbox.spaceId === filters.spaceId);
}

export function writeOutboxEligibleForDrain(
  outbox: WriteExecutionOutboxRecord,
  now: string,
  force: boolean
): boolean {
  return ["waiting_executor", "ready_for_retry"].includes(outbox.status) &&
    (force || !outbox.nextRetryAt || outbox.nextRetryAt <= now);
}

export function validIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function tenantOrganizationId(scope: { organizationId?: string }): string {
  return scope.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID;
}

export function tenantSpaceId(scope: { spaceId?: string }): string {
  return scope.spaceId ?? DEFAULT_PLATFORM_SPACE_ID;
}

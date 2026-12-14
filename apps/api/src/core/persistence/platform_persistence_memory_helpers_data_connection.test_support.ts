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

export function dataConnectionAuditKey(key: {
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

export function dataConnectionAuditKeyPrefix(key: {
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

export function dataConnectionAuditRecordMatches(
  key: string,
  record: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    snapshotId?: string;
    sourceId?: string;
    syncId?: string;
  },
  namespace: string,
  filters: {
    organizationId?: string;
    spaceId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    snapshotId?: string;
    sourceId?: string;
    syncId?: string;
  }
): boolean {
  return key.startsWith(dataConnectionAuditKeyPrefix({ namespace, ...filters }))
    && (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.resourceType || record.resourceType === filters.resourceType)
    && (!filters.snapshotId || record.snapshotId === filters.snapshotId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.syncId || record.syncId === filters.syncId);
}

export function memoryDataConnectionSourceMirrorHealthSummary(
  mirrors: DataConnectionSourceMirrorRecord[],
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  filters: DataConnectionSourceMirrorHealthListFilters
): DataConnectionSourceMirrorHealthSummary {
  const staleAfterSeconds = memorySourceMirrorStaleAfterSeconds(filters.staleAfterSeconds);
  const now = Date.now();
  const staleCutoffMs = now - staleAfterSeconds * 1000;
  const latestSuccessfulRunAt = latestMemoryTimestamp(mirrors.map((mirror) => mirror.lastSuccessfulRunAt));
  const latestCheckpointSuccessfulRunAt = latestMemoryTimestamp(checkpoints.map((checkpoint) => checkpoint.lastSuccessfulRunAt));
  const latestPendingRequestedAt = latestMemoryTimestamp(reviews
    .filter((review) => review.status === "pending")
    .map((review) => review.requestedAt));
  const maxLagSeconds = maxMemoryNumber(mirrors.map((mirror) => mirror.lagSeconds));
  const nowIso = new Date(now).toISOString();
  return {
    totalMirrors: mirrors.length,
    healthyMirrors: mirrors.filter((mirror) => mirror.status === "healthy").length,
    runningMirrors: mirrors.filter((mirror) => mirror.status === "running").length,
    laggingMirrors: mirrors.filter((mirror) => mirror.status === "lagging").length,
    failedMirrors: mirrors.filter((mirror) => mirror.status === "failed").length,
    pausedMirrors: mirrors.filter((mirror) => mirror.status === "paused").length,
    staleMirrors: mirrors.filter((mirror) => {
      if (!mirror.lastSuccessfulRunAt) return true;
      const parsed = Date.parse(mirror.lastSuccessfulRunAt);
      return Number.isNaN(parsed) || parsed <= staleCutoffMs;
    }).length,
    ...(maxLagSeconds !== undefined ? { maxLagSeconds } : {}),
    ...(latestSuccessfulRunAt ? { latestSuccessfulRunAt } : {}),
    checkpoints: {
      total: checkpoints.length,
      ready: checkpoints.filter((checkpoint) => checkpoint.status === "ready").length,
      running: checkpoints.filter((checkpoint) => checkpoint.status === "running").length,
      replayRequired: checkpoints.filter((checkpoint) => checkpoint.status === "replay_required").length,
      blocked: checkpoints.filter((checkpoint) => checkpoint.status === "blocked").length,
      paused: checkpoints.filter((checkpoint) => checkpoint.status === "paused").length,
      due: checkpoints.filter((checkpoint) => !checkpoint.nextRunAt || checkpoint.nextRunAt <= nowIso).length,
      retryDue: checkpoints.filter((checkpoint) =>
        checkpoint.status === "replay_required"
        && (!checkpoint.nextRunAt || checkpoint.nextRunAt <= nowIso)
      ).length,
      retryWaiting: checkpoints.filter((checkpoint) =>
        checkpoint.status === "replay_required"
        && !!checkpoint.nextRunAt
        && checkpoint.nextRunAt > nowIso
      ).length,
      circuitOpen: checkpoints.filter((checkpoint) => checkpoint.status === "blocked").length,
      activeLeases: checkpoints.filter((checkpoint) =>
        checkpoint.status === "running"
        && !!checkpoint.leaseExpiresAt
        && checkpoint.leaseExpiresAt > nowIso
      ).length,
      expiredLeases: checkpoints.filter((checkpoint) =>
        checkpoint.status === "running"
        && !!checkpoint.leaseExpiresAt
        && checkpoint.leaseExpiresAt <= nowIso
      ).length,
      maxConsecutiveFailures: checkpoints.reduce(
        (maximum, checkpoint) => Math.max(maximum, checkpoint.consecutiveFailures ?? 0),
        0
      ),
      ...(latestCheckpointSuccessfulRunAt ? { latestSuccessfulRunAt: latestCheckpointSuccessfulRunAt } : {})
    },
    schemaReviews: {
      pending: reviews.filter((review) => review.status === "pending").length,
      changed: reviews.filter((review) => review.change.status === "changed").length,
      ...(latestPendingRequestedAt ? { latestPendingRequestedAt } : {})
    }
  };
}

export function memoryDataConnectionSourceMirrorGovernanceSummary(
  mirrors: DataConnectionSourceMirrorHealthSummary,
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  snapshots: DataConnectionMirrorSchemaSnapshotRecord[]
): DataConnectionSourceMirrorGovernanceSummary {
  const latestPendingRequestedAt = latestMemoryTimestamp(reviews
    .filter((review) => review.status === "pending")
    .map((review) => review.requestedAt));
  const latestDecidedAt = latestMemoryTimestamp(reviews.map((review) => review.decidedAt));
  const latestRecordedAt = latestMemoryTimestamp(snapshots.map((snapshot) => snapshot.recordedAt));
  return {
    mirrors,
    schemaReviews: {
      total: reviews.length,
      pending: reviews.filter((review) => review.status === "pending").length,
      approved: reviews.filter((review) => review.status === "approved").length,
      rejected: reviews.filter((review) => review.status === "rejected").length,
      superseded: reviews.filter((review) => review.status === "superseded").length,
      changed: reviews.filter((review) => review.change.status === "changed").length,
      ...(latestPendingRequestedAt ? { latestPendingRequestedAt } : {}),
      ...(latestDecidedAt ? { latestDecidedAt } : {})
    },
    schemaSnapshots: {
      total: snapshots.length,
      changed: snapshots.filter((snapshot) => snapshot.change.status === "changed").length,
      unchanged: snapshots.filter((snapshot) => snapshot.change.status === "unchanged").length,
      firstSeen: snapshots.filter((snapshot) => snapshot.change.status === "first_seen").length,
      artifactCount: snapshots.reduce((total, snapshot) => total + snapshot.artifactCount, 0),
      fieldCount: snapshots.reduce((total, snapshot) => total + snapshot.fieldCount, 0),
      ...(latestRecordedAt ? { latestRecordedAt } : {})
    }
  };
}

export function memorySourceMirrorStaleAfterSeconds(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 24 * 60 * 60;
  return Math.max(60, Math.min(Math.floor(value), 90 * 24 * 60 * 60));
}

export function latestMemoryTimestamp(values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => !!value).sort().at(-1);
}

export function maxMemoryNumber(values: Array<number | undefined>): number | undefined {
  const finite = values.filter((value): value is number => value !== undefined && Number.isFinite(value));
  return finite.length ? Math.max(...finite) : undefined;
}

export function dataConnectionMirrorSchemaReviewMatches(
  record: DataConnectionMirrorSchemaReviewRecord,
  filters: {
    status?: string;
    changeStatus?: string;
    mirrorId?: string;
    sourceId?: string;
    sourceInstanceId?: string;
    targetDatasetId?: string;
    targetObjectTypeId?: string;
    datasetKernelRepairReviewId?: string;
    schemaDigest?: string;
    fieldFingerprint?: string;
  }
): boolean {
  return (!filters.status || record.status === filters.status)
    && (!filters.changeStatus || record.change.status === filters.changeStatus)
    && (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.datasetKernelRepairReviewId || record.datasetKernelRepairReviewId === filters.datasetKernelRepairReviewId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest)
    && (!filters.fieldFingerprint || record.fieldFingerprint === filters.fieldFingerprint);
}

export function dataConnectionSourceMirrorMatches(
  record: DataConnectionSourceMirrorRecord,
  filters: DataConnectionSourceMirrorListFilters
): boolean {
  return (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.status || record.status === filters.status)
    && (!filters.mode || record.mode === filters.mode)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest);
}

export function dataConnectionSourceMirrorRunMatches(
  record: DataConnectionSourceMirrorRunRecord,
  filters: DataConnectionSourceMirrorRunListFilters
): boolean {
  return (!filters.runId || record.runId === filters.runId)
    && (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.status || record.status === filters.status)
    && (!filters.mode || record.mode === filters.mode)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest);
}

export function dataConnectionSourceMirrorCheckpointMatches(
  record: DataConnectionSourceMirrorCheckpointRecord,
  filters: DataConnectionSourceMirrorCheckpointListFilters
): boolean {
  return (!filters.checkpointId || record.checkpointId === filters.checkpointId)
    && (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.status || record.status === filters.status)
    && (!filters.mode || record.mode === filters.mode)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest);
}

export function dataConnectionSourceMirrorCheckpointRunnableDueAtOrBefore(
  record: DataConnectionSourceMirrorCheckpointRecord,
  now: string
): boolean {
  if (record.status === "running") {
    return Boolean(record.leaseExpiresAt && record.leaseExpiresAt <= now);
  }
  if (record.status === "replay_required") {
    return !record.nextRunAt || record.nextRunAt <= now;
  }
  if (record.status === "ready") {
    return Boolean(record.nextRunAt && record.nextRunAt <= now);
  }
  return false;
}

export function dataConnectionSourceMirrorCheckpointDueCursorAt(
  record: DataConnectionSourceMirrorCheckpointRecord
): string {
  if (record.status === "running" && record.leaseExpiresAt) {
    return record.leaseExpiresAt;
  }
  return record.nextRunAt ?? record.updatedAt;
}

export function dataConnectionMirrorSchemaSnapshotMatches(
  record: DataConnectionMirrorSchemaSnapshotRecord,
  filters: DataConnectionMirrorSchemaSnapshotListFilters
): boolean {
  return (!filters.snapshotId || record.snapshotId === filters.snapshotId)
    && (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.runId || record.runId === filters.runId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.mode || record.mode === filters.mode)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest)
    && (!filters.fieldFingerprint || record.fieldFingerprint === filters.fieldFingerprint)
    && (!filters.changeStatus || record.change.status === filters.changeStatus);
}

export function dataConnectionMirroredDatasetRowMatches(
  record: DataConnectionMirroredDatasetRowRecord,
  filters: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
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
): boolean {
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.resourceType || record.resourceType === filters.resourceType)
    && (!filters.mirrorId || record.mirrorId === filters.mirrorId)
    && (!filters.rowId || record.rowId === filters.rowId)
    && (!filters.sourceId || record.sourceId === filters.sourceId)
    && (!filters.sourceInstanceId || record.sourceInstanceId === filters.sourceInstanceId)
    && (!filters.sourcePrimaryKey || record.sourcePrimaryKey === filters.sourcePrimaryKey)
    && (!filters.targetDatasetId || record.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || record.targetObjectTypeId === filters.targetObjectTypeId)
    && (!filters.schemaDigest || record.schemaDigest === filters.schemaDigest)
    && (typeof filters.active !== "boolean" || record.active === filters.active);
}

export function dataConnectionMirroredDatasetRowEventMatches(
  record: DataConnectionMirroredDatasetRowEventRecord,
  filters: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    mirrorId?: string;
    rowId?: string;
    sourceId?: string;
    sourceInstanceId?: string;
    sourcePrimaryKey?: string;
    targetDatasetId?: string;
    targetObjectTypeId?: string;
    schemaDigest?: string;
    active?: boolean;
    eventIds?: string[];
    runId?: string;
    operation?: string;
  }
): boolean {
  return dataConnectionMirroredDatasetRowMatches(
    {
      ...dataConnectionMirroredDatasetRowFromEvent(record),
      active: record.operation !== "delete"
    },
    filters
  )
    && (filters.eventIds === undefined || filters.eventIds.includes(record.eventId))
    && (!filters.runId || record.runId === filters.runId)
    && (!filters.operation || record.operation === filters.operation);
}

export function dataConnectionMirroredDatasetRowFromEvent(
  event: DataConnectionMirroredDatasetRowEventRecord,
  existing?: DataConnectionMirroredDatasetRowRecord
): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: event.rowId,
    mirrorId: event.mirrorId,
    ...(event.projectId ? { projectId: event.projectId } : {}),
    ...(event.resourceId ? { resourceId: event.resourceId } : {}),
    ...(event.resourceType ? { resourceType: event.resourceType } : {}),
    sourceId: event.sourceId,
    ...(event.sourceInstanceId ? { sourceInstanceId: event.sourceInstanceId } : {}),
    sourcePrimaryKey: event.sourcePrimaryKey,
    ...(event.targetDatasetId ? { targetDatasetId: event.targetDatasetId } : {}),
    ...(event.targetObjectTypeId ? { targetObjectTypeId: event.targetObjectTypeId } : {}),
    ...(event.schemaVersion ? { schemaVersion: event.schemaVersion } : {}),
    ...(event.schemaDigest ? { schemaDigest: event.schemaDigest } : {}),
    contentDigest: event.contentDigest,
    payload: event.payload,
    ...(event.searchText ? { searchText: event.searchText } : {}),
    latestEventId: event.eventId,
    lastRunId: event.runId,
    active: event.operation !== "delete",
    firstSeenAt: existing?.firstSeenAt ?? event.committedAt,
    updatedAt: event.committedAt,
    ...(event.operation === "delete"
      ? { deletedAt: event.deletedAt ?? event.committedAt }
      : {}),
    ...(event.security ? { security: event.security } : {}),
    diagnostics: event.diagnostics,
    provenance: event.provenance
  };
}

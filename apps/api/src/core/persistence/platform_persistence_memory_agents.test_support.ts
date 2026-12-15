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
import type { MemoryPlatformPersistenceContext } from "./platform_persistence_memory_state.test_support.js";

export function createMemoryAgentsPersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
  const {
    records, values, events, transactions,
    advisoryLockAdmission, advisoryLockMetrics, checkpoints, projectionLeases,
    foundryConfigDrafts, foundryConfigPublishedDrafts, ontologyDefinitions, ontologyVersions,
    ontologyActiveVersions, ontologyHealthObservations, foundryConfigWorkspace,
    foundryConfigAuditEvents, foundryConfigApprovals, codeBuilds, codeProposals,
    codeRepositories, codeFiles, codeBranches, codeCommits,
    projects, projectResources, agentDrafts, agentRuns,
    agentHarnessRuns, agentHarnessSuites, agentJobs, agentContextCompactions,
    agentJobSchedulerFairnessStates, agentProviderUsageStates, agentProviderUsageAlerts, agentRuntimeBudgetPolicies,
    agentRuntimeSessions, agentRuntimeSessionFiles, objectSets, savedObjectSets,
    objectSetMembers, objectSetPolicies, objectProviders, indexedObjects,
    indexedLinks, objectIndexSnapshots, objectIndexSnapshotHistory, objectIndexHistory,
    assetGraphSnapshots, logicDrafts, logicFunctionVersions, logicFunctionMonitors,
    logicFunctionMonitoringAlerts, logicFunctionMonitoringAlertEvents, logicFunctionAlertSubscriptions, logicFunctionAlertNotifications,
    logicRuns, logicEvalRuns, logicEvalComparisons, workflowLineageSettings,
    workflowLineageSnapshots, workflowLineageRelationships, workflowLineageRemovedEdges, connectorAgents,
    dataConnectionOperations, dataConnectionSourceAccesses, dataConnectionSyncRuns, dataConnectionSyncSnapshots,
    dataConnectionSyncSchedules, dataConnectionSourceMirrors, dataConnectionSourceMirrorRuns, dataConnectionSourceMirrorCheckpoints,
    dataConnectionMirrorSchemaSnapshots, dataConnectionMirrorSchemaReviews, dataConnectionMirroredDatasetRows, dataConnectionMirroredDatasetRowEvents,
    dataConnectionWriteBackProposals, toolResults, memorySettings,
    memoryEntries, memoryProposals, memorySkills, memoryLongTurnIngestJobs,
    scenarioRuns, aipControlSettings, sqlStudioStates,
    sqlStudioHistory, applicationWorkbenchApps, applicationWorkbenchVersions, modelStudioModels,
    modelStudioTrainingJobs, modelResourceRegistries, platformSecrets, marketplaceInstallations,
    workshopDrafts, workshopPublishedApps, controlPanelApprovals, projectResourceFiles,
    projectResourceFileTransactions, projectResourceFileTransactionViews, projectResourceFileBranches, writeProposals,
    writeExecutionOutbox, resourceManagementAipUsage,
    resourceManagementUsage, resourceManagementBudgets, resourceManagementAnomalyDetectors, resourceManagementResourceQueues,
    governedWriteEvents, materializationJobs, pipelineEventReplayGovernanceAlerts, pipelineEventReplayGovernanceRuns,
    status, rememberProjectResourceFileTransaction, appendFoundryConfigTransaction, ontologyDefinitionKey,
    replaceOntologyDefinitions, activateOntologyVersion, replaceOntologyHealthObservations, ontologyDefinitionUsageRows,
    completeMemoryMaterializationJob, upsertMemoryProjectResourceFileBranch,
  } = context;
  return {
    agents: {
      upsertAgentRuntimeSession: async (namespace, session) => {
        agentRuntimeSessions.set(
          experienceKey({
            namespace,
            tenant: session,
            id: session.sessionId,
            projectId: session.projectId,
            resourceId: session.resourceId,
            resourceType: session.resourceType
          }),
          session
        );
      },
      getAgentRuntimeSession: async (namespace, agentId, sessionId, filters = {}) => {
        const matches = Array.from(agentRuntimeSessions.entries())
          .filter(([key, session]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            session.agentId === agentId &&
            session.sessionId === sessionId &&
            (!filters.projectId || session.projectId === filters.projectId) &&
            (!filters.resourceId || session.resourceId === filters.resourceId) &&
            (!filters.resourceType || session.resourceType === filters.resourceType)
          )
          .map(([, session]) => session);
        return matches[0] ?? null;
      },
      listAgentRuntimeSessions: async (namespace, limit = 100, filters = {}) => Array.from(agentRuntimeSessions.entries())
        .filter(([key, session]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || session.projectId === filters.projectId) &&
          (!filters.resourceId || session.resourceId === filters.resourceId) &&
          (!filters.resourceType || session.resourceType === filters.resourceType)
        )
        .map(([, session]) => session)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.sessionId.localeCompare(left.sessionId))
        .slice(0, limit),
      listAgentRuntimeSessionCleanupCandidates: async (namespace, now, limit = 100, filters = {}) => Array.from(agentRuntimeSessions.entries())
        .filter(([key, session]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || session.projectId === filters.projectId) &&
          (!filters.resourceId || session.resourceId === filters.resourceId) &&
          (!filters.resourceType || session.resourceType === filters.resourceType) &&
          session.status !== "deleted" &&
          (session.status === "closing" ||
            session.status === "cleanup_failed" ||
            session.status === "expired" ||
            (session.status === "active" && session.expiresAt <= now))
        )
        .map(([, session]) => session)
        .sort((left, right) => left.expiresAt.localeCompare(right.expiresAt) || left.sessionId.localeCompare(right.sessionId))
        .slice(0, limit),
      upsertAgentRuntimeSessionFiles: async (namespace, files) => {
        for (const file of files) {
          agentRuntimeSessionFiles.set(
            experienceKey({
              namespace,
              tenant: file,
              id: `${file.sessionId}:${file.fileId}`,
              projectId: file.projectId,
              resourceId: file.resourceId,
              resourceType: file.resourceType
            }),
            file
          );
        }
      },
      listAgentRuntimeSessionFiles: async (namespace, agentId, sessionId, filters = {}) => Array.from(agentRuntimeSessionFiles.entries())
        .filter(([key, file]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          file.agentId === agentId &&
          file.sessionId === sessionId &&
          (!filters.projectId || file.projectId === filters.projectId) &&
          (!filters.resourceId || file.resourceId === filters.resourceId) &&
          (!filters.resourceType || file.resourceType === filters.resourceType)
        )
        .map(([, file]) => file)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.fileId.localeCompare(left.fileId)),
      getAgentDraft: async (namespace, agentId, filters = {}) => {
        const matches = Array.from(agentDrafts.entries())
          .filter(([key, draft]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            draft.agentId === agentId &&
            (!filters.projectId || draft.projectId === filters.projectId) &&
            (!filters.resourceId || draft.resourceId === filters.resourceId) &&
            (!filters.resourceType || draft.resourceType === filters.resourceType)
          )
          .map(([, draft]) => draft)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId));
        return matches[0] ?? null;
      },
      getAgentDraftByPublishedFunctionId: async (namespace, functionId, filters = {}) => {
        const matches = Array.from(agentDrafts.entries())
          .filter(([key, draft]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            draft.status === "published" &&
            draft.publishedFunction?.functionId === functionId &&
            (!filters.projectId || draft.projectId === filters.projectId) &&
            (!filters.resourceId || draft.resourceId === filters.resourceId) &&
            (!filters.resourceType || draft.resourceType === filters.resourceType)
          )
          .map(([, draft]) => draft)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId));
        return matches[0] ?? null;
      },
      listAgentDrafts: async (namespace, limit = 100, filters = {}) => Array.from(agentDrafts.entries())
        .filter(([key, draft]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || draft.projectId === filters.projectId) &&
          (!filters.resourceId || draft.resourceId === filters.resourceId) &&
          (!filters.resourceType || draft.resourceType === filters.resourceType)
        )
        .map(([, draft]) => draft)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))
        .slice(0, limit),
      listAgentDraftsPage: async (namespace, options = {}) => {
        const requestedLimit = Number(options.limit ?? 100);
        const limit = Math.max(1, Math.min(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100, 500));
        const matches = Array.from(agentDrafts.entries())
          .filter(([key, draft]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            (!options.projectId || draft.projectId === options.projectId) &&
            (!options.resourceId || draft.resourceId === options.resourceId) &&
            (!options.resourceType || draft.resourceType === options.resourceType) &&
            (!options.status || draft.status === options.status)
          )
          .map(([, draft]) => draft)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))
          .filter((draft) => !options.cursor ||
            draft.updatedAt < options.cursor.updatedAt ||
            (draft.updatedAt === options.cursor.updatedAt && draft.agentId < options.cursor.agentId)
          );
        const drafts = matches.slice(0, limit);
        const last = matches.length > limit ? drafts.at(-1) : undefined;
        return {
          drafts,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, agentId: last.agentId } } : {})
        };
      },
      getAgentRun: async (namespace, runId, tenant = {}) =>
        Array.from(agentRuns.entries()).find(([key, run]) =>
          matchesExperienceKey(key, { namespace, ...tenant }) && run.runId === runId
        )?.[1] ?? null,
      listAgentRuns: async (namespace, agentId, limit = 100, filters = {}) => Array.from(agentRuns.entries())
        .filter(([key, run]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          run.agentId === agentId &&
          (!filters.excludeDeleted || run.historyStatus !== "deleted") &&
          (!filters.conversationId || run.conversationId === filters.conversationId) &&
          (!filters.projectId || run.projectId === filters.projectId) &&
          (!filters.resourceId || run.resourceId === filters.resourceId) &&
          (!filters.resourceType || run.resourceType === filters.resourceType)
        )
        .map(([, run]) => run)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.runId.localeCompare(left.runId))
        .slice(0, limit),
      getAgentHarnessRun: async (namespace, harnessRunId, filters = {}) => {
        const matches = Array.from(agentHarnessRuns.entries())
          .filter(([key, run]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            run.harnessRunId === harnessRunId &&
            (!filters.projectId || run.projectId === filters.projectId) &&
            (!filters.resourceId || run.resourceId === filters.resourceId) &&
            (!filters.resourceType || run.resourceType === filters.resourceType)
          )
          .map(([, run]) => run)
          .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.harnessRunId.localeCompare(left.harnessRunId));
        return matches[0] ?? null;
      },
      listAgentHarnessRuns: async (namespace, agentId, limit = 100, filters = {}) => Array.from(agentHarnessRuns.entries())
        .filter(([key, run]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          run.agentId === agentId &&
          (!filters.projectId || run.projectId === filters.projectId) &&
          (!filters.resourceId || run.resourceId === filters.resourceId) &&
          (!filters.resourceType || run.resourceType === filters.resourceType)
        )
        .map(([, run]) => run)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.harnessRunId.localeCompare(left.harnessRunId))
        .slice(0, limit),
      getAgentHarnessSuite: async (namespace, suiteId, filters = {}) => {
        const matches = Array.from(agentHarnessSuites.entries())
          .filter(([key, suite]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            suite.suiteId === suiteId &&
            (!filters.projectId || suite.projectId === filters.projectId) &&
            (!filters.resourceId || suite.resourceId === filters.resourceId) &&
            (!filters.resourceType || suite.resourceType === filters.resourceType)
          )
          .map(([, suite]) => suite)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.suiteId.localeCompare(left.suiteId));
        return matches[0] ?? null;
      },
      listAgentHarnessSuites: async (namespace, agentId, limit = 100, filters = {}) => Array.from(agentHarnessSuites.entries())
        .filter(([key, suite]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          suite.agentId === agentId &&
          suite.status !== "archived" &&
          (!filters.projectId || suite.projectId === filters.projectId) &&
          (!filters.resourceId || suite.resourceId === filters.resourceId) &&
          (!filters.resourceType || suite.resourceType === filters.resourceType)
        )
        .map(([, suite]) => suite)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.suiteId.localeCompare(left.suiteId))
        .slice(0, limit),
      claimDueAgentHarnessSuites: async (namespace, options) => {
        const now = validIsoDate(options.now) ?? new Date().toISOString();
        const leaseUntil = new Date(Date.parse(now) + Math.max(1000, options.leaseMs)).toISOString();
        const leaseToken = randomUUID();
        const matches = Array.from(agentHarnessSuites.entries())
          .filter(([key, suite]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            (!options.projectId || suite.projectId === options.projectId) &&
            (!options.resourceId || suite.resourceId === options.resourceId) &&
            (!options.resourceType || suite.resourceType === options.resourceType) &&
            suite.status !== "archived" &&
            suite.schedule?.enabled === true &&
            suite.schedule.nextRunAt <= now &&
            (!suite.schedule.leaseUntil || suite.schedule.leaseUntil <= now)
          )
          .sort(([, left], [, right]) =>
            (left.schedule?.nextRunAt ?? "").localeCompare(right.schedule?.nextRunAt ?? "") ||
            left.suiteId.localeCompare(right.suiteId)
          )
          .slice(0, options.limit ?? 100);
        const claimed: PlatformAgentHarnessSuiteRecord[] = [];
        for (const [key, suite] of matches) {
          if (!suite.schedule?.enabled) continue;
          const updated: PlatformAgentHarnessSuiteRecord = {
            ...suite,
            updatedAt: now,
            updatedBy: options.workerId,
            schedule: {
              ...suite.schedule,
              leaseUntil,
              leaseToken,
              leaseWorkerId: options.workerId,
              updatedAt: now,
              updatedBy: options.workerId
            }
          };
          agentHarnessSuites.set(key, updated);
          claimed.push(updated);
        }
        return claimed;
      },
      getAgentJob: async (namespace, jobId, filters = {}) => {
        const matches = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            job.jobId === jobId &&
            (!filters.projectId || job.projectId === filters.projectId) &&
            (!filters.resourceId || job.resourceId === filters.resourceId) &&
            (!filters.resourceType || job.resourceType === filters.resourceType)
          )
          .map(([, job]) => job)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId));
        return matches[0] ?? null;
      },
      listAgentJobs: async (namespace, agentId, limit = 100, filters = {}) => Array.from(agentJobs.entries())
        .filter(([key, job]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          job.agentId === agentId &&
          (!filters.projectId || job.projectId === filters.projectId) &&
          (!filters.resourceId || job.resourceId === filters.resourceId) &&
          (!filters.resourceType || job.resourceType === filters.resourceType) &&
          (!filters.status || job.status === filters.status)
        )
        .map(([, job]) => job)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .slice(0, limit),
      listAgentJobsPage: async (namespace, agentId, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const matches = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            job.agentId === agentId &&
            (!options.projectId || job.projectId === options.projectId) &&
            (!options.resourceId || job.resourceId === options.resourceId) &&
            (!options.resourceType || job.resourceType === options.resourceType) &&
            (!options.status || job.status === options.status) &&
            (!options.jobCursor || job.updatedAt < options.jobCursor.updatedAt || (
              job.updatedAt === options.jobCursor.updatedAt && job.jobId < options.jobCursor.jobId
            ))
          )
          .map(([, job]) => job)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId));
        const rows = matches.slice(0, limit + 1);
        const jobs = rows.slice(0, limit);
        const last = rows.length > limit ? jobs.at(-1) : undefined;
        return {
          jobs,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, jobId: last.jobId } } : {})
        };
      },
      saveAgentContextCompaction: async (record) => {
        const key = memoryKey({
          namespace: record.namespace,
          organizationId: record.organizationId,
          spaceId: record.spaceId,
          id: `context-compaction:${record.jobId}`
        });
        agentContextCompactions.set(key, record.compaction);
        return {
          kind: "persistence_value",
          key: `context-compaction:${record.jobId}`,
          updatedAt: record.updatedAt
        };
      },
      loadAgentContextCompaction: async (namespace, jobId, tenant = {}) =>
        agentContextCompactions.get(memoryKey({
          namespace,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          id: `context-compaction:${jobId}`
        })) ?? null,
      loadAgentJobSchedulerFairnessState: async (namespace, key, tenant = {}) =>
        agentJobSchedulerFairnessStates.get(memoryKey({
          namespace,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          id: `job-scheduler-fairness:${key}`
        })) ?? null,
      saveAgentJobSchedulerFairnessState: async (record, mergeRecentProjectIds) => {
        const stateKey = memoryKey({
          namespace: record.namespace,
          organizationId: record.organizationId,
          spaceId: record.spaceId,
          id: `job-scheduler-fairness:${record.key}`
        });
        const recentProjectIds = mergeRecentProjectIds
          ? mergeRecentProjectIds(agentJobSchedulerFairnessStates.get(stateKey)?.recentProjectIds ?? [])
          : record.recentProjectIds;
        agentJobSchedulerFairnessStates.set(stateKey, {
          recentProjectIds: [...recentProjectIds],
          updatedAt: record.updatedAt
        });
      },
      loadAgentProviderUsageState: async (namespace, key, tenant = {}) =>
        agentProviderUsageStates.get(memoryKey({
          namespace,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          id: `provider-usage:${key}`
        })) ?? null,
      withAgentProviderUsageState: async (namespace, key, task, tenant = {}) => {
        const stateKey = memoryKey({
          namespace,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          id: `provider-usage:${key}`
        });
        const mutation = await task(agentProviderUsageStates.get(stateKey) ?? null);
        agentProviderUsageStates.set(stateKey, mutation.state);
        return mutation.result;
      },
      listAgentRuntimeDynamicNodeQueueItems: async (namespace, limit = 100, filters = {}) => {
        const jobs = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            (!filters.projectId || job.projectId === filters.projectId) &&
            (!filters.resourceId || job.resourceId === filters.resourceId) &&
            (!filters.resourceType || job.resourceType === filters.resourceType)
          )
          .map(([, job]) => job);
        return platformAgentJobsRuntimeDynamicNodeQueueItems(jobs).slice(0, limit);
      },
      summarizeAgentRuntimeDynamicNodeQueue: async (namespace, filters = {}) => {
        const jobs = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            (!filters.projectId || job.projectId === filters.projectId) &&
            (!filters.resourceId || job.resourceId === filters.resourceId) &&
            (!filters.resourceType || job.resourceType === filters.resourceType)
          )
          .map(([, job]) => job);
        return summarizePlatformAgentRuntimeDynamicNodeQueueItems(
          platformAgentJobsRuntimeDynamicNodeQueueItems(jobs)
        );
      },
      claimNextAgentJob: async (namespace, options) => {
        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();
        const leaseUntil = new Date(nowMs + Math.max(1000, options.leaseMs)).toISOString();
        const excludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
        const preferRuntimeContinuations = options.preferRuntimeContinuations === true;
        const preferRuntimeDynamicSubplans = options.preferRuntimeDynamicSubplans === true;
        const candidate = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            (!options.projectId || job.projectId === options.projectId) &&
            (!options.resourceId || job.resourceId === options.resourceId) &&
            (!options.resourceType || job.resourceType === options.resourceType) &&
            !excludeProjectIds.includes(job.projectId) &&
            (!options.jobId || job.jobId === options.jobId) &&
            (job.status === "queued" || (["running", "cancel_requested"].includes(job.status) && job.leaseUntil !== undefined && job.leaseUntil <= now))
          )
          .sort(([, left], [, right]) =>
            right.priority - left.priority ||
            (preferRuntimeContinuations
              ? Number(platformAgentJobHasRuntimeContinuationClaimAffinity(right)) -
                Number(platformAgentJobHasRuntimeContinuationClaimAffinity(left))
              : 0) ||
            (preferRuntimeDynamicSubplans
              ? Number(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(right)) -
                Number(platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(left))
              : 0) ||
            left.queuedAt.localeCompare(right.queuedAt) ||
            left.jobId.localeCompare(right.jobId)
          )[0];
        if (!candidate) return null;
        const [key, job] = candidate;
        const claimed: PlatformAgentJobRecord = {
          ...job,
          status: job.status === "cancel_requested" ? "cancel_requested" : "running",
          attempts: job.attempts + (job.status === "cancel_requested" ? 0 : 1),
          startedAt: job.startedAt ?? now,
          updatedAt: now,
          updatedBy: options.workerId,
          workerId: options.workerId,
          leaseToken: randomUUID(),
          leaseUntil,
          error: undefined
        };
        agentJobs.set(key, claimed);
        return claimed;
      },
      claimAgentJobRuntimeDynamicNodes: async (namespace, options) => {
        const match = Array.from(agentJobs.entries()).find(([key, job]) =>
          matchesExperienceKey(key, { namespace, ...options }) &&
          job.jobId === options.jobId &&
          (!options.projectId || job.projectId === options.projectId) &&
          (!options.resourceId || job.resourceId === options.resourceId) &&
          (!options.resourceType || job.resourceType === options.resourceType)
        );
        if (!match) return null;
        const [key, job] = match;
        if (!job.progress) {
          return {
            job,
            claimedWorkItems: []
          };
        }
        const claim = claimPlatformAgentRuntimeDynamicSubplanLease(job.progress, {
          workerId: options.workerId,
          leaseMs: options.leaseMs,
          ...(options.workItems ? { workItems: options.workItems } : {}),
          ...(options.maxWorkItems ? { maxWorkItems: options.maxWorkItems } : {})
        });
        const updated: PlatformAgentJobRecord = {
          ...job,
          updatedAt: claim.lease?.claimedAt ?? job.updatedAt,
          updatedBy: claim.lease?.workerId ?? job.updatedBy,
          progress: claim.progress
        };
        agentJobs.set(key, updated);
        return {
          job: updated,
          claimedWorkItems: claim.claimedWorkItems,
          ...(claim.lease ? { lease: claim.lease } : {})
        };
      },
      claimNextAgentJobRuntimeDynamicNodes: async (namespace, options) => {
        const now = new Date().toISOString();
        const excludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
        const match = Array.from(agentJobs.entries())
          .filter(([key, job]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            !excludeProjectIds.includes(job.projectId) &&
            job.jobType === "agent_run" &&
            job.status === "running" &&
            job.workerId === options.workerId &&
            (job.leaseUntil === undefined || job.leaseUntil > now) &&
            platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(job)
          )
          .sort(([, left], [, right]) =>
            right.priority - left.priority ||
            left.queuedAt.localeCompare(right.queuedAt) ||
            left.jobId.localeCompare(right.jobId)
          )[0];
        if (!match) return null;
        const [key, job] = match;
        if (!job.progress) {
          return {
            job,
            claimedWorkItems: []
          };
        }
        const claim = claimPlatformAgentRuntimeDynamicSubplanLease(job.progress, {
          workerId: options.workerId,
          leaseMs: options.leaseMs,
          ...(options.maxWorkItems ? { maxWorkItems: options.maxWorkItems } : {})
        });
        const updated: PlatformAgentJobRecord = {
          ...job,
          updatedAt: claim.lease?.claimedAt ?? job.updatedAt,
          updatedBy: claim.lease?.workerId ?? job.updatedBy,
          progress: claim.progress
        };
        agentJobs.set(key, updated);
        return {
          job: updated,
          claimedWorkItems: claim.claimedWorkItems,
          ...(claim.lease ? { lease: claim.lease } : {})
        };
      },
      getAgentRuntimeBudgetPolicy: async (namespace, agentId, filters = {}) => {
        const matches = Array.from(agentRuntimeBudgetPolicies.entries())
          .filter(([key, policy]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            policy.agentId === agentId &&
            (!filters.projectId || policy.projectId === filters.projectId) &&
            (!filters.resourceId || policy.resourceId === filters.resourceId) &&
            (!filters.resourceType || policy.resourceType === filters.resourceType)
          )
          .map(([, policy]) => policy)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId));
        return matches[0] ?? null;
      },
      listAgentProviderUsageAlerts: async (namespace, agentId, limit = 100, filters = {}) => Array.from(agentProviderUsageAlerts.entries())
        .filter(([key, alert]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          alert.agentId === agentId &&
          (!filters.projectId || alert.projectId === filters.projectId) &&
          (!filters.resourceId || alert.resourceId === filters.resourceId) &&
          (!filters.resourceType || alert.resourceType === filters.resourceType)
        )
        .map(([, alert]) => alert)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.alertId.localeCompare(left.alertId))
        .slice(0, limit)
    },
  };
}

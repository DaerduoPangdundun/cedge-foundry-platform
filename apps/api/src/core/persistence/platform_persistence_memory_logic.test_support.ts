import {
  platformDatasetKernelLogicRunHistoryContentDigest
} from "#shared/platform-dataset-kernel";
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
import { workflowLineageCompactionEvent } from "../../workflow_lineage/relationships/relationship_operations.js";

export function createMemoryLogicPersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
    logicDrafts: {
      getFunctionVersionByRid:async(namespace,rid,version,tenant={})=>{
        const matches=[...logicFunctionVersions.entries()].filter(([key,record])=>key.startsWith(logicKeyPrefix({namespace,...tenant}))&&record.definition.rid===rid&&record.version===version);
        if(matches.length>1)throw Object.assign(new Error("Immutable Function RID/version is ambiguous"),{status:409});
        return matches[0]?.[1]??null;
      },
      getFunctionVersion: async (namespace, functionId, version, tenant = {}) =>
        logicFunctionVersions.get(logicFunctionVersionKey({ namespace, functionId, version, ...tenant })) ?? null,
      listFunctionVersions: async (namespace, functionId, limit = 100, tenant = {}) =>
        Array.from(logicFunctionVersions.entries())
          .filter(([key, record]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            record.functionId === functionId
          )
          .map(([, record]) => record)
          .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || right.version.localeCompare(left.version))
          .slice(0, limit),
      getFunctionMonitor: async (namespace, monitorId, tenant = {}) =>
        logicFunctionMonitors.get(logicNamedKey({ namespace, id: monitorId, ...tenant })) ?? null,
      listFunctionMonitors: async (namespace, functionId, tenant = {}) =>
        Array.from(logicFunctionMonitors.entries())
          .filter(([key, monitor]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            monitor.functionId === functionId
          )
          .map(([, monitor]) => monitor)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.monitorId.localeCompare(left.monitorId)),
      listDueFunctionMonitors: async (namespace, dueAt, limit = 100, tenant = {}) =>
        Array.from(logicFunctionMonitors.entries())
          .filter(([key]) => key.startsWith(logicNamedKey({ namespace, id: "", ...tenant })))
          .map(([, monitor]) => monitor)
          .filter((monitor) => (monitor.nextEvaluationAt || monitor.updatedAt) <= dueAt)
          .sort((left, right) =>
            (left.nextEvaluationAt || left.updatedAt).localeCompare(right.nextEvaluationAt || right.updatedAt)
            || left.monitorId.localeCompare(right.monitorId)
          )
          .slice(0, limit),
      listFunctionMonitoringAlerts: async (namespace, functionId, tenant = {}) =>
        Array.from(logicFunctionMonitoringAlerts.entries())
          .filter(([key, alert]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            alert.functionId === functionId
          )
          .map(([, alert]) => alert)
          .sort((left, right) => right.changedAt.localeCompare(left.changedAt) || right.alertId.localeCompare(left.alertId)),
      listFunctionMonitoringAlertEvents: async (namespace, functionId, limit = 100, tenant = {}) =>
        Array.from(logicFunctionMonitoringAlertEvents.entries())
          .filter(([key, event]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            event.functionId === functionId
          )
          .map(([, event]) => event)
          .sort((left, right) => right.timestamp.localeCompare(left.timestamp) || right.eventId.localeCompare(left.eventId))
          .slice(0, limit),
      listFunctionAlertSubscriptions: async (namespace, functionId, tenant = {}) =>
        Array.from(logicFunctionAlertSubscriptions.entries())
          .filter(([key, subscription]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            subscription.functionId === functionId
          )
          .map(([, subscription]) => subscription)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.subscriptionId.localeCompare(left.subscriptionId)),
      listFunctionAlertNotifications: async (namespace, functionId, limit = 100, tenant = {}) =>
        Array.from(logicFunctionAlertNotifications.entries())
          .filter(([key, notification]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...tenant })) &&
            notification.functionId === functionId
          )
          .map(([, notification]) => notification)
          .sort((left, right) => right.deliveredAt.localeCompare(left.deliveredAt) || right.notificationId.localeCompare(left.notificationId))
          .slice(0, limit),
      getDraft: async (namespace, draftId, tenant = {}) =>
        structuredClone(logicDrafts.get(logicDraftKey({ namespace, draftId, ...tenant })) ?? null),
      listDrafts: async (namespace, limit = 100, filters = {}) => Array.from(logicDrafts.entries())
        .filter(([key, draft]) =>
          key.startsWith(logicDraftKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || draft.projectId === filters.projectId) &&
          (!filters.resourceId || draft.resourceId === filters.resourceId) &&
          (filters.includeArchived || !draft.archivedAt)
        )
        .map(([, draft]) => structuredClone(draft))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
        .slice(0, limit),
      listDraftsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const matches = Array.from(logicDrafts.entries())
          .filter(([key, draft]) =>
            key.startsWith(logicDraftKeyPrefix({ namespace, ...options })) &&
            (!options.projectId || draft.projectId === options.projectId) &&
            (!options.resourceId || draft.resourceId === options.resourceId) &&
            (!options.functionId || (draft.publishedFunctionId === options.functionId && draft.branch?.branchName === options.branchName)) &&
            (options.includeArchived || !draft.archivedAt)
          )
          .map(([, draft]) => structuredClone(draft))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
          .filter((draft) => !options.cursor ||
            draft.updatedAt < options.cursor.updatedAt ||
            (draft.updatedAt === options.cursor.updatedAt && draft.draftId < options.cursor.draftId)
          );
        const drafts = matches.slice(0, limit);
        const last = matches.length > limit ? drafts.at(-1) : undefined;
        return {
          drafts,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, draftId: last.draftId } } : {})
        };
      },
      getRun: async (namespace, runId, tenant = {}) =>
        logicRuns.get(logicRunKey({ namespace, runId, ...tenant })) ?? null,
      listRuns: async (namespace, limit = 100, filters = {}) => Array.from(logicRuns.entries())
        .filter(([key, run]) =>
          key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || run.projectId === filters.projectId) &&
          (!filters.resourceId || run.resourceId === filters.resourceId) &&
          (!filters.functionId || run.functionId === filters.functionId)
        )
        .map(([, run]) => run)
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || right.runId.localeCompare(left.runId))
        .slice(0, limit),
      summarizeFunctionMonitoring: async (namespace, functionId, from, to, filters = {}) =>
        summarizeLogicFunctionRuns(
          functionId,
          from,
          to,
          Array.from(logicRuns.entries())
            .filter(([key, run]) =>
              key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
              (!filters.projectId || run.projectId === filters.projectId) &&
              (!filters.resourceId || run.resourceId === filters.resourceId) &&
              (!filters.functionId || run.functionId === filters.functionId)
            )
            .map(([, run]) => run)
        ),
      summarizeFunctionsMonitoring: async (namespace, functionIds, from, to, filters = {}) =>
        summarizeLogicFunctionRuns(
          functionIds,
          from,
          to,
          Array.from(logicRuns.entries())
            .filter(([key, run]) =>
              key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
              functionIds.includes(run.functionId) &&
              (!filters.projectId || run.projectId === filters.projectId) &&
              (!filters.resourceId || run.resourceId === filters.resourceId)
            )
            .map(([, run]) => run)
        ),
      getEvalRun: async (namespace, evalRunId, tenant = {}) =>
        logicEvalRuns.get(logicEvalRunKey({ namespace, evalRunId, ...tenant })) ?? null,
      listEvalRuns: async (namespace, limit = 100, filters = {}) => Array.from(logicEvalRuns.entries())
        .filter(([key, evalRun]) =>
          key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || evalRun.projectId === filters.projectId) &&
          (!filters.resourceId || evalRun.resourceId === filters.resourceId)
        )
        .map(([, evalRun]) => evalRun)
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || right.evalRunId.localeCompare(left.evalRunId))
        .slice(0, limit),
      summarizeRunHistory: async (namespace, filters = {}, pending = {}) => {
        const runsById = new Map<string, LogicFunctionRunRecord>(Array.from(logicRuns.entries())
          .filter(([key, run]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
            (!filters.projectId || run.projectId === filters.projectId) &&
            (!filters.resourceId || run.resourceId === filters.resourceId)
          )
          .map(([, run]) => [run.runId, run]));
        if (pending.run) {
          runsById.set(pending.run.runId, pending.run);
        }
        for (const run of pending.runs ?? []) {
          runsById.set(run.runId, run);
        }
        const evalRunsById = new Map<string, LogicEvalRunRecord>(Array.from(logicEvalRuns.entries())
          .filter(([key, evalRun]) =>
            key.startsWith(logicKeyPrefix({ namespace, ...filters })) &&
            (!filters.projectId || evalRun.projectId === filters.projectId) &&
            (!filters.resourceId || evalRun.resourceId === filters.resourceId)
          )
          .map(([, evalRun]) => [evalRun.evalRunId, evalRun]));
        if (pending.evalRun) {
          evalRunsById.set(pending.evalRun.evalRunId, pending.evalRun);
        }
        for (const evalRun of pending.evalRuns ?? []) {
          evalRunsById.set(evalRun.evalRunId, evalRun);
        }
        const runs = [...runsById.values()];
        const evalRuns = [...evalRunsById.values()];
        return {
          rowCount: runs.length + evalRuns.length,
          contentDigest: platformDatasetKernelLogicRunHistoryContentDigest({ runs, evalRuns })
        };
      },
      getEvalComparison: async (namespace, comparisonId, tenant = {}) =>
        logicEvalComparisons.get(logicEvalComparisonKey({ namespace, comparisonId, ...tenant })) ?? null,
      listEvalComparisons: async (namespace, limit = 100, tenant = {}) => Array.from(logicEvalComparisons.entries())
        .filter(([key]) => key.startsWith(logicKeyPrefix({ namespace, ...tenant })))
        .map(([, comparison]) => comparison)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.comparisonId.localeCompare(left.comparisonId))
        .slice(0, limit)
    },
    modelResourceRegistry: {
      getRegistry: async (namespace, tenant = {}) =>
        modelResourceRegistries.get(memoryKey({ namespace, id: "__model_resource_registry__", ...tenant })) ?? null
    },
    workflowLineage: {
      getSettings: async (namespace, runtimeId, tenant = {}) =>
        workflowLineageSettings.get(workflowLineageKey({ namespace, runtimeId, ...tenant })) ?? null,
      getRelationshipsSnapshot: async (namespace, runtimeId, tenant = {}) =>
        workflowLineageSnapshots.get(workflowLineageKey({ namespace, runtimeId, ...tenant })) ?? null,
      listRelationshipStates: async (namespace, runtimeId, tenant = {}, limit = 500) => Array.from(workflowLineageRelationships.entries())
        .filter(([key, state]) =>
          key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
          state.runtimeId === runtimeId
        )
        .map(([, state]) => state)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.relationshipId.localeCompare(left.relationshipId))
        .slice(0, limit),
      listRelationshipStatesPage: async (namespace, runtimeId, tenant = {}, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 1000), 1000));
        const states = Array.from(workflowLineageRelationships.entries())
          .filter(([key, state]) =>
            key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
            state.runtimeId === runtimeId
          )
          .map(([, state]) => state)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.relationshipId.localeCompare(left.relationshipId))
          .filter((state) => !options.cursor
            || state.updatedAt < options.cursor.updatedAt
            || (state.updatedAt === options.cursor.updatedAt && state.relationshipId < options.cursor.id));
        const page = states.slice(0, limit);
        return {
          states: page,
          ...(states.length > limit && page.length
            ? { nextCursor: { updatedAt: page[page.length - 1].updatedAt, id: page[page.length - 1].relationshipId } }
            : {})
        };
      },
      listRemovedEdgeStates: async (namespace, runtimeId, tenant = {}, limit = 500) => Array.from(workflowLineageRemovedEdges.entries())
        .filter(([key, state]) =>
          key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
          state.runtimeId === runtimeId
        )
        .map(([, state]) => state)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.edgeId.localeCompare(left.edgeId))
        .slice(0, limit),
      listRemovedEdgeStatesPage: async (namespace, runtimeId, tenant = {}, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 1000), 1000));
        const states = Array.from(workflowLineageRemovedEdges.entries())
          .filter(([key, state]) =>
            key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
            state.runtimeId === runtimeId
          )
          .map(([, state]) => state)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.edgeId.localeCompare(left.edgeId))
          .filter((state) => !options.cursor
            || state.updatedAt < options.cursor.updatedAt
            || (state.updatedAt === options.cursor.updatedAt && state.edgeId < options.cursor.id));
        const page = states.slice(0, limit);
        return {
          states: page,
          ...(states.length > limit && page.length
            ? { nextCursor: { updatedAt: page[page.length - 1].updatedAt, id: page[page.length - 1].edgeId } }
            : {})
        };
      },
      compactRelationshipOverlays: async (namespace, runtimeId, tenant = {}, options) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 5000), 20000));
        const relationshipKeys = Array.from(workflowLineageRelationships.entries())
          .filter(([key, state]) =>
            key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
            state.runtimeId === runtimeId &&
            state.state === "deleted" &&
            state.updatedAt <= options.updatedAtThrough
          )
          .sort((left, right) => left[1].updatedAt.localeCompare(right[1].updatedAt) || left[1].relationshipId.localeCompare(right[1].relationshipId))
          .slice(0, limit)
          .map(([key]) => key);
        const removedEdgeKeys = Array.from(workflowLineageRemovedEdges.entries())
          .filter(([key, state]) =>
            key.startsWith(workflowLineageKeyPrefix({ namespace, runtimeId, ...tenant })) &&
            state.runtimeId === runtimeId &&
            state.state === "inactive" &&
            state.updatedAt <= options.updatedAtThrough
          )
          .sort((left, right) => left[1].updatedAt.localeCompare(right[1].updatedAt) || left[1].edgeId.localeCompare(right[1].edgeId))
          .slice(0, limit)
          .map(([key]) => key);
        const result = {
          relationshipRowsDeleted: relationshipKeys.length,
          removedEdgeRowsDeleted: removedEdgeKeys.length,
          updatedAtThrough: options.updatedAtThrough
        };
        const event = workflowLineageCompactionEvent(namespace, runtimeId, tenant, options.audit, result);
        const completion = options.prepareCompletion?.(result);
        if (completion && !completeMemoryMaterializationJob(completion.namespace, completion.job, completion)) {
          throw new PlatformMaterializationJobLeaseLostError(completion.namespace, completion.job.jobId);
        }
        for (const key of relationshipKeys) workflowLineageRelationships.delete(key);
        for (const key of removedEdgeKeys) workflowLineageRemovedEdges.delete(key);
        context.eventSequence += 1;
        events.push({ ...event, eventId: String(context.eventSequence), createdAt: new Date().toISOString() });
        return result;
      },
      listRelationshipHistory: async () => []
    },
  };
}

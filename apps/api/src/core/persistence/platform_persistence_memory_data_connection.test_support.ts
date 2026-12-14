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
import { hasUnresolvedDataConnectionWriteBackDispatch } from "#shared/data-connection";
import { dataConnectionSourceAccessAllowed } from "../../data_connection/scope/scope.js";
import { syncRunFinishedAfter } from "../../data_connection/scope/sync_run_window.js";
import {
  createWriteBackProposalSummaryAccumulator,
  writeBackProposalRetryDue
} from "../../data_connection/writeback/writeback_proposal_summary.js";

// Keyset filters use < and >. Locale collation would skip or repeat tied mixed-case IDs.
function compareCursorText(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

export function createMemoryDataConnectionPersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
    dataConnectionSourceMirrorAlerts, dataConnectionSourceMirrorAlertEvents,
    dataConnectionSourceMirrorAlertSubscriptions, dataConnectionSourceMirrorAlertNotifications,
    dataConnectionMirrorSchemaSnapshots, dataConnectionMirrorSchemaReviews, dataConnectionMirroredDatasetRows,
    dataConnectionMirroredDatasetRowTombstones, dataConnectionMirroredDatasetRowEvents,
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
    dataConnectionAudit: {
      listBackgroundScopesPage: async (namespace, kind, options) => {
        const keys = kind === "sync-schedules" ? [...dataConnectionSyncSchedules.keys()] : [
          ...[...dataConnectionSourceMirrorCheckpoints].filter(([, checkpoint]) =>
            checkpoint.status === "replay_required"
            || (checkpoint.status === "ready" && Boolean(checkpoint.nextRunAt))
            || (checkpoint.status === "running" && Boolean(checkpoint.leaseExpiresAt))
          ).map(([key]) => key),
          ...[...dataConnectionSourceMirrorAlertSubscriptions].filter(([, subscription]) => subscription.enabled).map(([key]) => key)
        ];
        const matches = new Map<string, { organizationId: string; spaceId: string }>();
        const cursorKey = options.cursor && `${options.cursor.organizationId}\0${options.cursor.spaceId}`;
        for (const key of keys) {
          const [organizationId, spaceId, recordNamespace] = key.split("\0");
          if (!organizationId || !spaceId || recordNamespace !== namespace) continue;
          const scopeKey = `${organizationId}\0${spaceId}`;
          if (!cursorKey || scopeKey > cursorKey) matches.set(scopeKey, { organizationId, spaceId });
        }
        const limit = Math.max(1, Math.min(Math.floor(options.limit), 100));
        const scopes = [...matches.keys()].sort().slice(0, limit).map((key) => matches.get(key)!);
        return { scopes, ...(matches.size > limit ? { nextCursor: scopes.at(-1) } : {}) };
      },
      listSourceAccesses: async (namespace, limit, filters) => Array.from(dataConnectionSourceAccesses.entries())
        .filter(([key, access]) =>
          key.startsWith(dataConnectionAuditKeyPrefix({
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId
          }))
          && access.projectId === filters.projectId
          && access.actor === filters.actor
        )
        .map(([, access]) => access)
        .sort((left, right) => right.lastViewedAt.localeCompare(left.lastViewedAt) || right.sourceId.localeCompare(left.sourceId))
        .slice(0, limit),
      upsertSourceAccess: async (namespace, access, scope = {}) => {
        dataConnectionSourceAccesses.set(dataConnectionAuditKey({
          namespace,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          id: JSON.stringify([access.projectId, access.actor, access.sourceId])
        }), access);
      },
      getWriteBackProposal: async (namespace, proposalId, filters = {}) => {
        const proposal = dataConnectionWriteBackProposals.get(dataConnectionAuditKey({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId,
          id: proposalId
        })) ?? null;
        return proposal && dataConnectionAuditRecordMatches(
          dataConnectionAuditKey({
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId,
            id: proposalId
          }),
          proposal,
          namespace,
          filters
        ) ? proposal : null;
      },
      listWriteBackProposalsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const proposals = Array.from(dataConnectionWriteBackProposals.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .sort((left, right) => compareCursorText(right.createdAt, left.createdAt) || compareCursorText(right.proposalId, left.proposalId))
          .filter((proposal) =>
            !options.cursor ||
            proposal.createdAt < options.cursor.createdAt ||
            (proposal.createdAt === options.cursor.createdAt && proposal.proposalId < options.cursor.proposalId)
          );
        const pageProposals = proposals.slice(0, limit);
        const last = proposals.length > limit ? pageProposals.at(-1) : undefined;
        return {
          proposals: pageProposals,
          ...(last ? { nextCursor: { createdAt: last.createdAt, proposalId: last.proposalId } } : {})
        };
      },
      summarizeWriteBackProposals: async (namespace, options) => {
        const now = new Date(options.now);
        if (!Number.isFinite(now.getTime())) throw new Error("Data Connection writeback summary now must be an ISO timestamp");
        const summary = createWriteBackProposalSummaryAccumulator(now);
        for (const [key, proposal] of dataConnectionWriteBackProposals.entries()) {
          if (dataConnectionAuditRecordMatches(key, proposal, namespace, options)) summary.add(proposal);
        }
        return summary.value();
      },
      listWriteBackProposalCandidates: async (namespace, options) => {
        const dueAt = new Date(options.dueAt);
        if (!Number.isFinite(dueAt.getTime())) throw new Error("Data Connection writeback candidate dueAt must be an ISO timestamp");
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 10), 50));
        const candidates: DataConnectionWriteBackProposalRecord[] = [];
        for (const [key, proposal] of dataConnectionWriteBackProposals.entries()) {
          if (!dataConnectionAuditRecordMatches(key, proposal, namespace, options)) continue;
          const runnable = !hasUnresolvedDataConnectionWriteBackDispatch(proposal) && (
            proposal.status === "approved" || (proposal.status === "execution_failed" && writeBackProposalRetryDue(proposal, dueAt))
          );
          if ((options.selection === "runnable") !== runnable) continue;
          insertNewestWriteBackProposal(candidates, proposal, limit);
        }
        return candidates;
      },
      listOperationsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const operations = Array.from(dataConnectionOperations.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .filter((operation) => !options.operationType || operation.operationType === options.operationType)
          .sort((left, right) => compareCursorText(right.finishedAt, left.finishedAt) || compareCursorText(right.operationId, left.operationId))
          .filter((operation) => !options.cursor ||
            operation.finishedAt < options.cursor.finishedAt ||
            (operation.finishedAt === options.cursor.finishedAt && operation.operationId < options.cursor.operationId)
          );
        const page = operations.slice(0, limit);
        const last = operations.length > limit ? page.at(-1) : undefined;
        return {
          operations: page,
          ...(last ? { nextCursor: { finishedAt: last.finishedAt, operationId: last.operationId } } : {})
        };
      },
      listSyncRunsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const runs = Array.from(dataConnectionSyncRuns.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .filter((run) => memoryDataConnectionArtifactBranchMatches(run, options.branchName))
          .filter((run) => syncRunFinishedAfter(run.finishedAt, options.finishedAfter))
          .sort((left, right) => compareCursorText(right.startedAt, left.startedAt) || compareCursorText(right.runId, left.runId))
          .filter((run) => !options.cursor ||
            run.startedAt < options.cursor.startedAt ||
            (run.startedAt === options.cursor.startedAt && run.runId < options.cursor.runId)
          );
        const page = runs.slice(0, limit);
        const last = runs.length > limit ? page.at(-1) : undefined;
        return {
          runs: page,
          ...(last ? { nextCursor: { startedAt: last.startedAt, runId: last.runId } } : {})
        };
      },
      listSyncSnapshotsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const filteredSnapshots = Array.from(dataConnectionSyncSnapshots.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .filter((snapshot) => memoryDataConnectionArtifactBranchMatches(snapshot, options.branchName))
          .sort((left, right) => compareCursorText(right.finishedAt, left.finishedAt) || compareCursorText(right.snapshotId, left.snapshotId));
        const snapshots = filteredSnapshots
          .filter((snapshot) => !options.cursor ||
            snapshot.finishedAt < options.cursor.finishedAt ||
            (snapshot.finishedAt === options.cursor.finishedAt && snapshot.snapshotId < options.cursor.snapshotId)
          );
        const page = snapshots.slice(0, limit);
        const last = snapshots.length > limit ? page.at(-1) : undefined;
        return {
          total: filteredSnapshots.length,
          totalMode: "exact",
          snapshots: page,
          ...(last ? { nextCursor: { finishedAt: last.finishedAt, snapshotId: last.snapshotId } } : {})
        };
      },
      listSyncSchedulesPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const schedules = Array.from(dataConnectionSyncSchedules.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .filter((schedule) => !options.sourceId || schedule.sourceId === options.sourceId)
          .filter((schedule) => !options.syncId || schedule.syncId === options.syncId)
          .filter((schedule) => !options.status || schedule.status === options.status)
          .filter((schedule) => !options.dueAtOrBefore || schedule.nextRunAt <= options.dueAtOrBefore)
          .sort((left, right) => compareCursorText(left.nextRunAt, right.nextRunAt) || compareCursorText(left.scheduleId, right.scheduleId))
          .filter((schedule) => !options.cursor ||
            schedule.nextRunAt > options.cursor.nextRunAt ||
            (schedule.nextRunAt === options.cursor.nextRunAt && schedule.scheduleId > options.cursor.scheduleId)
          );
        const page = schedules.slice(0, limit);
        const last = schedules.length > limit ? page.at(-1) : undefined;
        return {
          schedules: page,
          ...(last ? { nextCursor: { nextRunAt: last.nextRunAt, scheduleId: last.scheduleId } } : {})
        };
      },
      summarizeSyncSchedules: async (namespace, options) => {
        const dueAt = Date.parse(options.dueAtOrBefore);
        if (!Number.isFinite(dueAt)) throw new Error("sync schedule summary dueAtOrBefore must be an ISO timestamp");
        const schedules = Array.from(dataConnectionSyncSchedules.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record);
        const active = schedules.filter((schedule) => schedule.status === "active");
        const nextRunAt = active
          .map((schedule) => schedule.nextRunAt)
          .sort((left, right) => left.localeCompare(right))[0];
        return {
          total: schedules.length,
          active: active.length,
          paused: schedules.filter((schedule) => schedule.status === "paused").length,
          blocked: schedules.filter((schedule) => schedule.status === "blocked").length,
          due: active.filter((schedule) => {
            const nextRunAtMs = Date.parse(schedule.nextRunAt);
            return Number.isFinite(nextRunAtMs) && nextRunAtMs <= dueAt;
          }).length,
          ...(nextRunAt ? { nextRunAt } : {})
        };
      },
      summarizeSyncScheduleHealth: async (namespace, options) => {
        const dueAt = Date.parse(options.dueAtOrBefore);
        if (!Number.isFinite(dueAt)) throw new Error("sync schedule health summary dueAtOrBefore must be an ISO timestamp");
        const authorizedSourceIds = options.authorizedSourceIds
          ? new Set(options.authorizedSourceIds)
          : undefined;
        const schedules = Array.from(dataConnectionSyncSchedules.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .map(([, record]) => record)
          .filter((schedule) => !options.sourceId || schedule.sourceId === options.sourceId)
          .filter((schedule) => !authorizedSourceIds || authorizedSourceIds.has(schedule.sourceId));
        const active = schedules.filter((schedule) => schedule.status === "active");
        const latestRunAt = schedules
          .map((schedule) => schedule.lastRunAt)
          .filter((value): value is string => Boolean(value))
          .sort((left, right) => right.localeCompare(left))[0];
        const latestFailureAt = schedules
          .map((schedule) => schedule.lastFailureAt)
          .filter((value): value is string => Boolean(value))
          .sort((left, right) => right.localeCompare(left))[0];
        return {
          total: schedules.length,
          active: active.length,
          paused: schedules.filter((schedule) => schedule.status === "paused").length,
          blocked: schedules.filter((schedule) => schedule.status === "blocked").length,
          due: active.filter((schedule) => {
            const nextRunAtMs = Date.parse(schedule.nextRunAt);
            return Number.isFinite(nextRunAtMs) && nextRunAtMs <= dueAt;
          }).length,
          maxConsecutiveFailures: schedules.reduce(
            (maximum, schedule) => Math.max(maximum, schedule.consecutiveFailures ?? 0),
            0
          ),
          ...(latestRunAt ? { latestRunAt } : {}),
          ...(latestFailureAt ? { latestFailureAt } : {})
        };
      },
      getSyncSchedule: async (namespace, scheduleId, filters = {}) => {
        const key = dataConnectionAuditKey({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId,
          id: scheduleId
        });
        const schedule = dataConnectionSyncSchedules.get(key) ?? null;
        return schedule && dataConnectionAuditRecordMatches(key, schedule, namespace, filters) ? schedule : null;
      },
      listSourceMirrors: async (namespace, limit = 30, filters = {}) => Array.from(dataConnectionSourceMirrors.entries())
        .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
        .filter(([, record]) => dataConnectionSourceMirrorMatches(record, filters))
        .map(([, record]) => record)
        .sort((left, right) => compareCursorText(right.updatedAt, left.updatedAt) || compareCursorText(left.mirrorId, right.mirrorId))
        .slice(0, limit),
      listSourceMirrorsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const mirrors = Array.from(dataConnectionSourceMirrors.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .filter(([, record]) => dataConnectionSourceMirrorMatches(record, options))
          .map(([, record]) => record)
          .sort((left, right) => compareCursorText(right.updatedAt, left.updatedAt) || compareCursorText(left.mirrorId, right.mirrorId))
          .filter((mirror) =>
            !options.cursor ||
            mirror.updatedAt < options.cursor.updatedAt ||
            (mirror.updatedAt === options.cursor.updatedAt && mirror.mirrorId > options.cursor.mirrorId)
          );
        const pageMirrors = mirrors.slice(0, limit);
        const last = mirrors.length > limit ? pageMirrors.at(-1) : undefined;
        return {
          mirrors: pageMirrors,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, mirrorId: last.mirrorId } } : {})
        };
      },
      summarizeSourceMirrorHealth: async (namespace, filters = {}) => {
        const mirrors = Array.from(dataConnectionSourceMirrors.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionSourceMirrorMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const checkpoints = Array.from(dataConnectionSourceMirrorCheckpoints.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionSourceMirrorCheckpointMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const reviews = Array.from(dataConnectionMirrorSchemaReviews.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionMirrorSchemaReviewMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const sourceIds = new Set(mirrors.map((mirror) => mirror.sourceId));
        const schedules = Array.from(dataConnectionSyncSchedules.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .map(([, record]) => record)
          .filter((schedule) => sourceIds.has(schedule.sourceId));
        return {
          ...memoryDataConnectionSourceMirrorHealthSummary(mirrors, checkpoints, reviews, filters),
          syncSchedules: memoryDataConnectionSyncScheduleHealthSummary(schedules)
        };
      },
      summarizeSourceMirrorGovernance: async (namespace, filters = {}) => {
        const mirrors = Array.from(dataConnectionSourceMirrors.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionSourceMirrorMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const checkpoints = Array.from(dataConnectionSourceMirrorCheckpoints.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionSourceMirrorCheckpointMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const reviews = Array.from(dataConnectionMirrorSchemaReviews.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionMirrorSchemaReviewMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const snapshots = Array.from(dataConnectionMirrorSchemaSnapshots.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionMirrorSchemaSnapshotMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const sourceIds = new Set(mirrors.map((mirror) => mirror.sourceId));
        const schedules = Array.from(dataConnectionSyncSchedules.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .map(([, record]) => record)
          .filter((schedule) => sourceIds.has(schedule.sourceId));
        return memoryDataConnectionSourceMirrorGovernanceSummary(
          {
            ...memoryDataConnectionSourceMirrorHealthSummary(mirrors, checkpoints, reviews, filters),
            syncSchedules: memoryDataConnectionSyncScheduleHealthSummary(schedules)
          },
          reviews,
          snapshots
        );
      },
      getSourceMirror: async (namespace, mirrorId, filters = {}) => {
        const mirror = dataConnectionSourceMirrors.get(dataConnectionAuditKey({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId,
          id: mirrorId
        }));
        return mirror && dataConnectionAuditRecordMatches(
          dataConnectionAuditKey({
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId,
            id: mirrorId
          }),
          mirror,
          namespace,
          filters
        ) && dataConnectionSourceMirrorMatches(mirror, filters) ? mirror : null;
      },
      listSourceMirrorRunsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const runs = Array.from(dataConnectionSourceMirrorRuns.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .filter(([, record]) => dataConnectionSourceMirrorRunMatches(record, options))
          .map(([, record]) => record)
          .sort((left, right) => compareCursorText(right.startedAt, left.startedAt) || compareCursorText(right.runId, left.runId))
          .filter((run) => !options.cursor ||
            run.startedAt < options.cursor.startedAt ||
            (run.startedAt === options.cursor.startedAt && run.runId < options.cursor.runId)
          );
        const page = runs.slice(0, limit);
        const last = runs.length > limit ? page.at(-1) : undefined;
        return {
          runs: page,
          ...(last ? { nextCursor: { startedAt: last.startedAt, runId: last.runId } } : {})
        };
      },
      summarizeSourceMirrorRuns: async (namespace, filters = {}) => {
        const runs = Array.from(dataConnectionSourceMirrorRuns.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionSourceMirrorRunMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        const latestFinishedAt = runs
          .map((run) => run.finishedAt)
          .filter((value): value is string => Boolean(value))
          .sort((left, right) => right.localeCompare(left))[0];
        return {
          total: runs.length,
          running: runs.filter((run) => run.status === "running").length,
          completed: runs.filter((run) => run.status === "completed").length,
          failed: runs.filter((run) => run.status === "failed").length,
          canceled: runs.filter((run) => run.status === "canceled").length,
          rowsMirrored: runs.reduce((total, run) => total + (run.rowsMirrored ?? 0), 0),
          bytesMirrored: runs.reduce((total, run) => total + (run.bytesMirrored ?? 0), 0),
          ...(latestFinishedAt ? { latestFinishedAt } : {})
        };
      },
      listSourceMirrorCheckpointsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const checkpoints = Array.from(dataConnectionSourceMirrorCheckpoints.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .filter(([, record]) => dataConnectionSourceMirrorCheckpointMatches(record, options))
          .filter(([, record]) => !options.runnableDueAtOrBefore || dataConnectionSourceMirrorCheckpointRunnableDueAtOrBefore(record, options.runnableDueAtOrBefore))
          .map(([, record]) => record)
          .sort((left, right) =>
            compareCursorText(dataConnectionSourceMirrorCheckpointDueCursorAt(left), dataConnectionSourceMirrorCheckpointDueCursorAt(right))
            || compareCursorText(left.checkpointId, right.checkpointId)
          )
          .filter((checkpoint) =>
            !options.cursor
            || dataConnectionSourceMirrorCheckpointDueCursorAt(checkpoint) > options.cursor.dueAt
            || (
              dataConnectionSourceMirrorCheckpointDueCursorAt(checkpoint) === options.cursor.dueAt
              && checkpoint.checkpointId > options.cursor.checkpointId
            )
          );
        const pageCheckpoints = checkpoints.slice(0, limit);
        const last = checkpoints.length > limit ? pageCheckpoints.at(-1) : undefined;
        return {
          checkpoints: pageCheckpoints,
          ...(last ? { nextCursor: { dueAt: dataConnectionSourceMirrorCheckpointDueCursorAt(last), checkpointId: last.checkpointId } } : {})
        };
      },
      getSourceMirrorCheckpoint: async (namespace, checkpointId, filters = {}) => {
        const checkpoint = dataConnectionSourceMirrorCheckpoints.get(dataConnectionAuditKey({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId,
          id: checkpointId
        }));
        return checkpoint && dataConnectionAuditRecordMatches(
          dataConnectionAuditKey({
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId,
            id: checkpointId
          }),
          checkpoint,
          namespace,
          filters
        ) && dataConnectionSourceMirrorCheckpointMatches(checkpoint, filters) ? checkpoint : null;
      },
      resolveSourceMirrorCheckpointCursor: async (namespace, options) => {
        const targetObjectTypeIds = new Set((options.targetObjectTypeIds ?? [])
          .map((value) => value.trim())
          .filter(Boolean));
        const cursors = new Set<string>();
        for (const [key, checkpoint] of dataConnectionSourceMirrorCheckpoints.entries()) {
          if (!dataConnectionAuditRecordMatches(key, checkpoint, namespace, options)) continue;
          if (!dataConnectionSourceMirrorCheckpointMatches(checkpoint, options)) continue;
          if (checkpoint.mode === "snapshot") continue;
          if (checkpoint.status !== "ready" && checkpoint.status !== "running" && checkpoint.status !== "replay_required") continue;
          if (targetObjectTypeIds.size
            && (!checkpoint.targetObjectTypeId || !targetObjectTypeIds.has(checkpoint.targetObjectTypeId))) continue;
          const cursor = (checkpoint.replayFromCheckpoint ?? checkpoint.checkpoint)?.trim();
          if (!cursor) continue;
          cursors.add(cursor);
          if (cursors.size > 1) break;
        }
        const values = [...cursors];
        return {
          ...(values.length === 1 ? { cursor: values[0] } : {}),
          ambiguous: values.length > 1,
          matchedDistinctCursors: values.length
        };
      },
      listSourceMirrorAlerts: async (namespace, filters = {}) =>
        Array.from(dataConnectionSourceMirrorAlerts.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .map(([, record]) => record)
          .sort((left, right) => right.changedAt.localeCompare(left.changedAt) || right.alertId.localeCompare(left.alertId)),
      listSourceMirrorAlertEvents: async (namespace, limit = 200, filters = {}) =>
        Array.from(dataConnectionSourceMirrorAlertEvents.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .map(([, record]) => record)
          .sort((left, right) => right.timestamp.localeCompare(left.timestamp) || right.eventId.localeCompare(left.eventId))
          .slice(0, Math.max(1, Math.min(Math.floor(limit), 500))),
      listSourceMirrorAlertSubscriptions: async (namespace, filters = {}) =>
        Array.from(dataConnectionSourceMirrorAlertSubscriptions.entries())
          .filter(([key, record]) =>
            dataConnectionAuditRecordMatches(key, record, namespace, filters)
            && (!filters.userId || record.userId === filters.userId)
          )
          .map(([, record]) => record)
          .sort((left, right) =>
            right.updatedAt.localeCompare(left.updatedAt) || right.subscriptionId.localeCompare(left.subscriptionId)
          ),
      listSourceMirrorAlertNotifications: async (namespace, limit = 200, filters = {}) =>
        Array.from(dataConnectionSourceMirrorAlertNotifications.entries())
          .filter(([key, record]) =>
            dataConnectionAuditRecordMatches(key, record, namespace, filters)
            && (!filters.userId || record.userId === filters.userId)
          )
          .map(([, record]) => record)
          .sort((left, right) =>
            right.deliveredAt.localeCompare(left.deliveredAt) || right.notificationId.localeCompare(left.notificationId)
          )
          .slice(0, Math.max(1, Math.min(Math.floor(limit), 500))),
      listMirrorSchemaSnapshots: async (namespace, limit = 30, filters = {}) => Array.from(dataConnectionMirrorSchemaSnapshots.entries())
        .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
        .filter(([, record]) => dataConnectionMirrorSchemaSnapshotMatches(record, filters))
        .map(([, record]) => record)
        .sort((left, right) => compareCursorText(right.recordedAt, left.recordedAt) || compareCursorText(right.snapshotId, left.snapshotId))
        .slice(0, limit),
      listMirrorSchemaSnapshotsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const snapshots = Array.from(dataConnectionMirrorSchemaSnapshots.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .filter(([, record]) => dataConnectionMirrorSchemaSnapshotMatches(record, options))
          .map(([, record]) => record)
          .sort((left, right) => compareCursorText(right.recordedAt, left.recordedAt) || compareCursorText(right.snapshotId, left.snapshotId))
          .filter((snapshot) =>
            !options.cursor ||
            snapshot.recordedAt < options.cursor.recordedAt ||
            (snapshot.recordedAt === options.cursor.recordedAt && snapshot.snapshotId < options.cursor.snapshotId)
          );
        const pageSnapshots = snapshots.slice(0, limit);
        const last = snapshots.length > limit ? pageSnapshots.at(-1) : undefined;
        return {
          snapshots: pageSnapshots,
          ...(last ? { nextCursor: { recordedAt: last.recordedAt, snapshotId: last.snapshotId } } : {})
        };
      },
      getMirrorSchemaReview: async (namespace, reviewId, filters = {}) => {
        const review = dataConnectionMirrorSchemaReviews.get(dataConnectionAuditKey({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId,
          id: reviewId
        }));
        return review && dataConnectionAuditRecordMatches(
          dataConnectionAuditKey({
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId,
            id: reviewId
          }),
          review,
          namespace,
          filters
        ) ? review : null;
      },
      listMirrorSchemaReviewsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const reviews = Array.from(dataConnectionMirrorSchemaReviews.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options))
          .filter(([, record]) => dataConnectionMirrorSchemaReviewMatches(record, options))
          .map(([, record]) => record)
          .sort((left, right) => compareCursorText(right.requestedAt, left.requestedAt) || compareCursorText(right.reviewId, left.reviewId))
          .filter((review) =>
            !options.cursor ||
            review.requestedAt < options.cursor.requestedAt ||
            (review.requestedAt === options.cursor.requestedAt && review.reviewId < options.cursor.reviewId)
          );
        const pageReviews = reviews.slice(0, limit);
        const last = reviews.length > limit ? pageReviews.at(-1) : undefined;
        return {
          reviews: pageReviews,
          ...(last ? { nextCursor: { requestedAt: last.requestedAt, reviewId: last.reviewId } } : {})
        };
      },
      summarizeMirrorSchemaReviews: async (namespace, filters = {}) => {
        const reviews = Array.from(dataConnectionMirrorSchemaReviews.entries())
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
          .filter(([, record]) => dataConnectionMirrorSchemaReviewMatches(record, filters))
          .map(([, record]) => record)
          .filter((record) => dataConnectionSourceAccessAllowed(record.security, filters));
        return {
          total: reviews.length,
          pending: reviews.filter((review) => review.status === "pending").length,
          approved: reviews.filter((review) => review.status === "approved").length,
          rejected: reviews.filter((review) => review.status === "rejected").length,
          superseded: reviews.filter((review) => review.status === "superseded").length,
          changed: reviews.filter((review) => review.change.status === "changed").length,
          firstSeen: reviews.filter((review) => review.change.status === "first_seen").length
        };
      }
    },
    dataConnectionMirrorDataset: {
      listRows: async (namespace, limit = 50, filters = {}) => [
        ...dataConnectionMirroredDatasetRows.entries(),
        ...dataConnectionMirroredDatasetRowTombstones.entries()
      ]
        .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
        .filter(([, record]) => dataConnectionMirroredDatasetRowMatches(record, filters))
        .map(([, record]) => record)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.rowId.localeCompare(right.rowId))
        .slice(0, limit),
      listRowsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 1000));
        const cursor = options.cursor;
        const filteredRows = [
          ...dataConnectionMirroredDatasetRows.entries(),
          ...dataConnectionMirroredDatasetRowTombstones.entries()
        ]
          .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, options.filters ?? {}))
          .filter(([, record]) => dataConnectionMirroredDatasetRowMatches(record, {
            ...(options.filters ?? {}),
            ...(options.activeOnly ? { active: true } : {})
          }))
          .map(([, record]) => record)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.rowId.localeCompare(right.rowId));
        const rows = filteredRows
          .filter((record) =>
            !cursor ||
            record.updatedAt.localeCompare(cursor.updatedAt) < 0 ||
            (record.updatedAt === cursor.updatedAt && record.rowId.localeCompare(cursor.rowId) > 0)
          );
        const pageRows = rows.slice(0, limit);
        const hasMore = rows.length > limit;
        const last = pageRows[pageRows.length - 1];
        return {
          rows: pageRows,
          limit,
          ...(hasMore && last ? { nextCursor: { updatedAt: last.updatedAt, rowId: last.rowId } } : {}),
          summary: {
            total: filteredRows.length,
            active: filteredRows.filter((row) => row.active).length,
            deleted: filteredRows.filter((row) => !row.active).length
          }
        };
      },
      listRowEvents: async (namespace, limit = 50, filters = {}) => Array.from(dataConnectionMirroredDatasetRowEvents.entries())
        .filter(([key, record]) => dataConnectionAuditRecordMatches(key, record, namespace, filters))
        .filter(([, record]) => dataConnectionMirroredDatasetRowEventMatches(record, filters))
        .map(([, record]) => record)
        .sort((left, right) => right.committedAt.localeCompare(left.committedAt) || right.eventId.localeCompare(left.eventId))
        .slice(0, limit)
    },
  };
}

function memoryDataConnectionSyncScheduleHealthSummary(
  schedules: DataConnectionSyncScheduleRecord[],
  now = new Date()
): NonNullable<DataConnectionSourceMirrorHealthSummary["syncSchedules"]> {
  const nowIso = now.toISOString();
  const latestRunAt = schedules
    .map((schedule) => schedule.lastRunAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => right.localeCompare(left))[0];
  const latestFailureAt = schedules
    .map((schedule) => schedule.lastFailureAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => right.localeCompare(left))[0];
  return {
    total: schedules.length,
    active: schedules.filter((schedule) => schedule.status === "active").length,
    paused: schedules.filter((schedule) => schedule.status === "paused").length,
    blocked: schedules.filter((schedule) => schedule.status === "blocked").length,
    due: schedules.filter((schedule) => schedule.status === "active" && schedule.nextRunAt <= nowIso).length,
    maxConsecutiveFailures: schedules.reduce(
      (maximum, schedule) => Math.max(maximum, schedule.consecutiveFailures ?? 0),
      0
    ),
    ...(latestRunAt ? { latestRunAt } : {}),
    ...(latestFailureAt ? { latestFailureAt } : {})
  };
}

function memoryDataConnectionArtifactBranchMatches(
  record: { branchName?: string },
  branchName: string | undefined
): boolean {
  if (!branchName) return true;
  return (record.branchName?.trim() || "main") === branchName;
}

function insertNewestWriteBackProposal(
  proposals: DataConnectionWriteBackProposalRecord[],
  proposal: DataConnectionWriteBackProposalRecord,
  limit: number
): void {
  const index = proposals.findIndex((candidate) =>
    proposal.createdAt > candidate.createdAt || (
      proposal.createdAt === candidate.createdAt && proposal.proposalId > candidate.proposalId
    )
  );
  if (index < 0) proposals.push(proposal);
  else proposals.splice(index, 0, proposal);
  if (proposals.length > limit) proposals.pop();
}

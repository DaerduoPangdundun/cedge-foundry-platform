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

function marketplaceFoundryProductReportIsDue(
  installation: MarketplaceInstallation,
  now: string
): boolean {
  const management = installation.foundryProduct;
  if (management?.deliveryMode !== "managed") return false;
  const reporting = management.reporting;
  if (!reporting || reporting.status === "pending") return true;
  if (reporting.status === "retrying") return !reporting.nextAttemptAt || reporting.nextAttemptAt <= now;
  return reporting.status === "reporting" && Boolean(reporting.leaseUntil && reporting.leaseUntil <= now);
}

export function createMemoryFeaturePersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
    dataConnectionWriteBackProposals, agentSessions, toolResults, memorySettings,
    memoryEntries, memoryProposals, memorySkills, memoryLongTurnIngestJobs,
    memoryLongTurnIngestJobQueuePointers, scenarioRuns, aipControlSettings, sqlStudioStates,
    sqlStudioHistory, applicationWorkbenchApps, applicationWorkbenchVersions, modelStudioModels,
    modelStudioTrainingJobs, modelResourceRegistries, platformSecrets, marketplaceInstallations,
    workshopDrafts, workshopPublishedApps, controlPanelApprovals, projectResourceFiles,
    projectResourceFileTransactions, projectResourceFileTransactionViews, projectResourceFileBranches, writeProposals,
    writeExecutionOutbox, subscriptions, subscriptionCheckoutIntents, resourceManagementAipUsage,
    resourceManagementUsage, resourceManagementBudgets, resourceManagementAnomalyDetectors, resourceManagementResourceQueues,
    governedWriteEvents, materializationJobs, pipelineEventReplayGovernanceAlerts, pipelineEventReplayGovernanceRuns,
    status, rememberProjectResourceFileTransaction, appendFoundryConfigTransaction, ontologyDefinitionKey,
    replaceOntologyDefinitions, activateOntologyVersion, replaceOntologyHealthObservations, ontologyDefinitionUsageRows,
    completeMemoryMaterializationJob, upsertMemoryProjectResourceFileBranch,
  } = context;
  return {
    coreAudit: {
      listAgentSessions: async (namespace, limit = 20, filters = {}) => Array.from(agentSessions.entries())
        .filter(([key, record]) =>
          key.startsWith(coreAuditKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || record.projectId === filters.projectId) &&
          (!filters.resourceId || record.resourceId === filters.resourceId) &&
          (!filters.resourceType || record.resourceType === filters.resourceType)
        )
        .map(([, record]) => record)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.sessionId.localeCompare(left.sessionId))
        .slice(0, limit),
      getToolResult: async (namespace, resultId, tenant = {}) =>
        toolResults.get(coreAuditKey({ namespace, id: resultId, ...tenant })) ?? null
    },
    memory: {
      getSettings: async (namespace, tenant = {}) =>
        memorySettings.get(memoryKey({ namespace, id: "__memory_settings__", ...tenant })) ?? null,
      listEntries: async (namespace, limit = 40, tenant = {}) => Array.from(memoryEntries.entries())
        .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...tenant })))
        .map(([, entry]) => entry)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.memoryId.localeCompare(left.memoryId))
        .slice(0, limit),
      getProposal: async (namespace, proposalId, tenant = {}) =>
        memoryProposals.get(memoryKey({ namespace, id: proposalId, ...tenant })) ?? null,
      listProposals: async (namespace, limit = 20, tenant = {}) => Array.from(memoryProposals.entries())
        .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...tenant })))
        .map(([, proposal]) => proposal)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId))
        .slice(0, limit),
      listProposalsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const proposals = Array.from(memoryProposals.entries())
          .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...options })))
          .map(([, proposal]) => proposal)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId))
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
      getSkill: async (namespace, name, tenant = {}) =>
        memorySkills.get(memoryKey({ namespace, id: name, ...tenant })) ?? null,
      listSkills: async (namespace, limit = 500, tenant = {}) => Array.from(memorySkills.entries())
        .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...tenant })))
        .map(([, skill]) => skill)
        .sort((left, right) => left.name.localeCompare(right.name))
        .slice(0, limit),
      listSkillsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const skills = Array.from(memorySkills.entries())
          .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...options })))
          .map(([, skill]) => skill)
          .sort((left, right) => left.name.localeCompare(right.name))
          .filter((skill) => !options.cursor || skill.name > options.cursor.name);
        const pageSkills = skills.slice(0, limit);
        const last = skills.length > limit ? pageSkills.at(-1) : undefined;
        return {
          skills: pageSkills,
          ...(last ? { nextCursor: { name: last.name } } : {})
        };
      },
      upsertLongTurnIngestJob: async (job, queuePointer, event, expected) => {
        const jobKey = memoryKey({
          namespace: job.namespace,
          organizationId: job.organizationId,
          spaceId: job.spaceId,
          id: job.jobId
        });
        const existing = memoryLongTurnIngestJobs.get(jobKey);
        if (
          (expected?.updatedAt && existing?.updatedAt !== expected.updatedAt) ||
          (expected?.payloadStatus && existing?.status !== expected.payloadStatus)
        ) {
          throw new PlatformPersistenceConflictError();
        }
        memoryLongTurnIngestJobs.set(jobKey, {
          payload: job.job,
          status: job.status,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        });
        records.set(recordKey({
          namespace: job.namespace,
          area: "memory",
          recordType: "long-turn-ingest-job",
          recordId: job.jobId,
          organizationId: job.organizationId,
          spaceId: job.spaceId
        }), {
          namespace: job.namespace,
          area: "memory",
          recordType: "long-turn-ingest-job",
          recordId: job.jobId,
          payload: job.job,
          organizationId: job.organizationId,
          spaceId: job.spaceId,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        });
        const queueKey = memoryKey({
          namespace: queuePointer.namespace,
          organizationId: queuePointer.organizationId,
          spaceId: queuePointer.spaceId,
          id: queuePointer.jobId
        });
        memoryLongTurnIngestJobQueuePointers.set(queueKey, {
          payload: queuePointer.pointer,
          status: queuePointer.status,
          createdAt: queuePointer.createdAt,
          updatedAt: queuePointer.updatedAt
        });
        records.set(recordKey({
          namespace: queuePointer.namespace,
          area: "memory",
          recordType: "long-turn-ingest-job-queue-pointer",
          recordId: queuePointer.jobId,
          organizationId: queuePointer.organizationId,
          spaceId: queuePointer.spaceId
        }), {
          namespace: queuePointer.namespace,
          area: "memory",
          recordType: "long-turn-ingest-job-queue-pointer",
          recordId: queuePointer.jobId,
          payload: queuePointer.pointer,
          organizationId: queuePointer.organizationId,
          spaceId: queuePointer.spaceId,
          createdAt: queuePointer.createdAt,
          updatedAt: queuePointer.updatedAt
        });
        events.push(event);
      },
      getLongTurnIngestJob: async <TJob>(namespace: string, jobId: string, tenant = {}) =>
        (memoryLongTurnIngestJobs.get(memoryKey({ namespace, id: jobId, ...tenant }))?.payload as TJob | undefined) ?? null,
      listLongTurnIngestJobs: async <TJob>(namespace: string, limit: number, tenant = {}) => Array.from(memoryLongTurnIngestJobs.entries())
        .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...tenant })))
        .map(([key, record]) => ({ ...record, jobId: key.split("\0")[3] ?? "" }))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .map((record) => record.payload as TJob)
        .slice(0, limit),
      listLongTurnIngestJobsPage: async <TJob>(
        namespace: string,
        options: PlatformMemoryLongTurnIngestJobPageOptions = {}
      ) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const jobs = Array.from(memoryLongTurnIngestJobs.entries())
          .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...options })))
          .map(([key, record]) => ({ ...record, jobId: key.split("\0")[3] ?? "" }))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
          .filter((record) => !options.cursor ||
            record.updatedAt < options.cursor.updatedAt ||
            (record.updatedAt === options.cursor.updatedAt && record.jobId < options.cursor.jobId)
          );
        const page = jobs.slice(0, limit);
        const last = jobs.length > limit ? page.at(-1) : undefined;
        return {
          jobs: page.map((record) => record.payload as TJob),
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, jobId: last.jobId } } : {})
        };
      },
      listLongTurnIngestJobQueuePointers: async <TPointer>(namespace: string, limit: number) => Array.from(memoryLongTurnIngestJobQueuePointers.entries())
        .filter(([key]) => key.split("\0")[2] === namespace)
        .map(([key, record]) => ({ ...record, jobId: key.split("\0")[3] ?? "" }))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .map((record) => record.payload as TPointer)
        .slice(0, limit),
      listLongTurnIngestJobQueuePointersPage: async <TPointer>(
        namespace: string,
        options: PlatformMemoryLongTurnIngestJobQueuePointerPageOptions = {}
      ) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const pointers = Array.from(memoryLongTurnIngestJobQueuePointers.entries())
          .filter(([key]) => key.split("\0")[2] === namespace)
          .filter(([key]) => (!options.organizationId && !options.spaceId) || key.startsWith(memoryKeyPrefix({ namespace, ...options })))
          .map(([key, record]) => ({ ...record, jobId: key.split("\0")[3] ?? "" }))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
          .filter((record) => !options.cursor ||
            record.updatedAt < options.cursor.updatedAt ||
            (record.updatedAt === options.cursor.updatedAt && record.jobId < options.cursor.jobId)
          );
        const page = pointers.slice(0, limit);
        const last = pointers.length > limit ? page.at(-1) : undefined;
        return {
          pointers: page.map((record) => record.payload as TPointer),
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, jobId: last.jobId } } : {})
        };
      }
    },
    scenarioRuns: {
      getRun: async (namespace, runId, tenant = {}) =>
        scenarioRuns.get(scenarioRunKey({ namespace, runId, ...tenant })) ?? null,
      listRuns: async (namespace, limit = 20, filters = {}) => Array.from(scenarioRuns.entries())
        .filter(([key, run]) =>
          key.startsWith(scenarioRunKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || run.projectId === filters.projectId) &&
          (!filters.resourceId || run.resourceId === filters.resourceId) &&
          (!filters.resourceType || run.resourceType === filters.resourceType)
        )
        .map(([, run]) => run)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.runId.localeCompare(left.runId))
        .slice(0, limit)
    },
    sqlStudio: {
      getWorkspaceState: async (namespace, projectId, tenant = {}) =>
        sqlStudioStates.get(sqlStudioKey({ namespace, projectId, ...tenant })) ?? null,
      listHistory: async (namespace, projectId, tenant = {}) => Array.from(sqlStudioHistory.entries())
        .filter(([key]) => key.startsWith(`${sqlStudioKey({ namespace, projectId, ...tenant })}\0`))
        .map(([, item]) => item)
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || right.id.localeCompare(left.id))
    },
    applicationWorkbench: {
      getWorkbenchApp: async (namespace, applicationId, tenant = {}) =>
        applicationWorkbenchApps.get(applicationWorkbenchKey({ namespace, applicationId, ...tenant })) ?? null,
      getWorkbenchAppAt: async (namespace, applicationId, at, tenant = {}) => {
        const key = applicationWorkbenchKey({ namespace, applicationId, ...tenant });
        return [...(applicationWorkbenchVersions.get(key) ?? [])]
          .filter((record) =>
            record.status === "published" &&
            Boolean(record.publishedAt) &&
            Date.parse(record.publishedAt!) === Date.parse(record.updatedAt) &&
            Date.parse(record.publishedAt!) <= Date.parse(at)
          )
          .sort((left, right) =>
            Date.parse(right.publishedAt!) - Date.parse(left.publishedAt!) || right.version - left.version
          )[0] ?? null;
      },
      listWorkbenchApps: async (namespace, limit = 100, options = {}) => Array.from(applicationWorkbenchApps.entries())
        .filter(([key, record]) =>
          key.startsWith(applicationWorkbenchKeyPrefix({ namespace, ...options })) &&
          (!options.status || record.status === options.status)
        )
        .map(([, record]) => record)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.applicationId.localeCompare(left.applicationId))
        .slice(0, limit),
      listWorkbenchAppsPage: async (namespace, options = {}) => {
        const requestedLimit = Number(options.limit ?? 100);
        const limit = Math.max(1, Math.min(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100, 500));
        const matches = Array.from(applicationWorkbenchApps.entries())
          .filter(([key, record]) =>
            key.startsWith(applicationWorkbenchKeyPrefix({ namespace, ...options })) &&
            (!options.status || record.status === options.status)
          )
          .map(([, record]) => record)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.applicationId.localeCompare(left.applicationId))
          .filter((record) => !options.cursor ||
            record.updatedAt < options.cursor.updatedAt ||
            (record.updatedAt === options.cursor.updatedAt && record.applicationId < options.cursor.applicationId)
          );
        const apps = matches.slice(0, limit);
        const last = matches.length > limit ? apps.at(-1) : undefined;
        return {
          apps,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, applicationId: last.applicationId } } : {})
        };
      }
    },
    modelStudio: {
      getModel: async (namespace, modelId, tenant = {}) =>
        modelStudioModels.get(modelStudioKey({ namespace, tenant, id: modelId })) ?? null,
      listModels: async (namespace, limit = 500, filters = {}) => Array.from(modelStudioModels.entries())
        .filter(([key, model]) =>
          matchesModelStudioKey(key, { namespace, ...filters }) &&
          (!filters.projectId || model.projectBinding?.projectId === filters.projectId) &&
          (!filters.resourceId || model.projectBinding?.resourceId === filters.resourceId) &&
          (!filters.resourceType || model.projectBinding?.resourceType === filters.resourceType)
        )
        .map(([, model]) => model)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.modelId.localeCompare(left.modelId))
        .slice(0, limit),
      listModelsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const models = Array.from(modelStudioModels.entries())
          .filter(([key, model]) =>
            matchesModelStudioKey(key, { namespace, ...options }) &&
            (!options.projectId || model.projectBinding?.projectId === options.projectId) &&
            (!options.resourceId || model.projectBinding?.resourceId === options.resourceId) &&
            (!options.resourceType || model.projectBinding?.resourceType === options.resourceType)
          )
          .map(([, model]) => model)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.modelId.localeCompare(left.modelId))
          .filter((model) =>
            !options.cursor ||
            model.updatedAt < options.cursor.updatedAt ||
            (model.updatedAt === options.cursor.updatedAt && model.modelId < options.cursor.id)
          );
        const pageModels = models.slice(0, limit);
        const last = models.length > limit ? pageModels.at(-1) : undefined;
        return {
          models: pageModels,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, id: last.modelId } } : {})
        };
      },
      getTrainingJob: async (namespace, jobId, tenant = {}) =>
        modelStudioTrainingJobs.get(modelStudioKey({ namespace, tenant, id: jobId })) ?? null,
      listTrainingJobs: async (namespace, limit = 500, filters = {}) => Array.from(modelStudioTrainingJobs.entries())
        .filter(([key, job]) =>
          matchesModelStudioKey(key, { namespace, ...filters }) &&
          (!filters.projectId || job.projectBinding?.projectId === filters.projectId) &&
          (!filters.resourceId || job.projectBinding?.resourceId === filters.resourceId) &&
          (!filters.resourceType || job.projectBinding?.resourceType === filters.resourceType)
        )
        .map(([, job]) => job)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .slice(0, limit),
      listTrainingJobsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const trainingJobs = Array.from(modelStudioTrainingJobs.entries())
          .filter(([key, job]) =>
            matchesModelStudioKey(key, { namespace, ...options }) &&
            (!options.projectId || job.projectBinding?.projectId === options.projectId) &&
            (!options.resourceId || job.projectBinding?.resourceId === options.resourceId) &&
            (!options.resourceType || job.projectBinding?.resourceType === options.resourceType)
          )
          .map(([, job]) => job)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
          .filter((job) =>
            !options.cursor ||
            job.updatedAt < options.cursor.updatedAt ||
            (job.updatedAt === options.cursor.updatedAt && job.jobId < options.cursor.id)
          );
        const pageTrainingJobs = trainingJobs.slice(0, limit);
        const last = trainingJobs.length > limit ? pageTrainingJobs.at(-1) : undefined;
        return {
          trainingJobs: pageTrainingJobs,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, id: last.jobId } } : {})
        };
      }
    },
    secrets: {
      getSecret: async (namespace, ref, tenant = {}) =>
        platformSecrets.get(secretKey({ namespace, ref, ...tenant })) ?? null,
      deleteSecret: async (namespace, ref, tenant = {}) => {
        const key = secretKey({ namespace, ref, ...tenant });
        const secret = platformSecrets.get(key);
        if (!secret) return null;
        platformSecrets.delete(key);
        return secretMetadataFromEnvelope(secret);
      },
      listSecrets: async (namespace, limit = 500, filters = {}) => Array.from(platformSecrets.entries())
        .filter(([key, secret]) =>
          key.startsWith(secretKeyPrefix({ namespace, ...filters })) &&
          (!filters.scope || secret.scope === filters.scope) &&
          (!filters.purpose || secret.purpose === filters.purpose) &&
          secretOwnerMatches(secret, filters.owner)
        )
        .map(([, secret]) => secretMetadataFromEnvelope(secret))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.ref.localeCompare(right.ref))
        .slice(0, limit),
      listSecretsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const secrets = Array.from(platformSecrets.entries())
          .filter(([key, secret]) =>
            key.startsWith(secretKeyPrefix({ namespace, ...options })) &&
            (!options.scope || secret.scope === options.scope) &&
            (!options.purpose || secret.purpose === options.purpose) &&
            secretOwnerMatches(secret, options.owner)
          )
          .map(([, secret]) => secretMetadataFromEnvelope(secret))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.ref.localeCompare(right.ref))
          .filter((secret) =>
            !options.cursor ||
            secret.updatedAt < options.cursor.updatedAt ||
            (secret.updatedAt === options.cursor.updatedAt && secret.ref > options.cursor.ref)
          );
        const pageSecrets = secrets.slice(0, limit);
        const last = secrets.length > limit ? pageSecrets.at(-1) : undefined;
        return {
          secrets: pageSecrets,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, ref: last.ref } } : {})
        };
      },
      countSecretsByKeyId: async (namespace, excludedRef, tenant = {}) => {
        const counts = new Map<string, number>();
        for (const [key, secret] of platformSecrets.entries()) {
          if (!key.startsWith(secretKeyPrefix({ namespace, ...tenant })) || secret.ref === excludedRef) continue;
          counts.set(secret.keyId, (counts.get(secret.keyId) ?? 0) + 1);
        }
        return [...counts.entries()]
          .map(([keyId, secretCount]) => ({ keyId, secretCount }))
          .sort((left, right) => left.keyId.localeCompare(right.keyId));
      }
    },
    experience: {
      listMarketplaceInstallations: async (namespace, limit = 500, filters = {}) => Array.from(marketplaceInstallations.entries())
        .filter(([key, installation]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || installation.projectId === filters.projectId)
        )
        .map(([, installation]) => installation)
        .sort((left, right) => right.installedAt.localeCompare(left.installedAt) || right.installationId.localeCompare(left.installationId))
        .slice(0, limit),
      listMarketplaceInstallationsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 500));
        const installations = Array.from(marketplaceInstallations.entries())
          .filter(([key, installation]) =>
            matchesExperienceKey(key, { namespace, ...options }) &&
            (!options.projectId || installation.projectId === options.projectId) &&
            (!options.status || installation.status === options.status) &&
            (!options.statuses?.length || options.statuses.includes(installation.status)) &&
            (!options.productId || installation.productId === options.productId) &&
            (!options.installationId || installation.installationId === options.installationId) &&
            (!options.foundryProductOnly || Boolean(installation.foundryProduct)) &&
            (!options.foundryProductReportDueAt || marketplaceFoundryProductReportIsDue(
              installation,
              options.foundryProductReportDueAt
            ))
          )
          .map(([, installation]) => installation)
          .sort((left, right) => right.installedAt.localeCompare(left.installedAt) || right.installationId.localeCompare(left.installationId))
          .filter((installation) =>
            !options.cursor ||
            installation.installedAt < options.cursor.installedAt ||
            (installation.installedAt === options.cursor.installedAt && installation.installationId < options.cursor.installationId)
          );
        const pageInstallations = installations.slice(0, limit);
        const last = installations.length > limit ? pageInstallations.at(-1) : undefined;
        return {
          installations: pageInstallations,
          ...(last ? { nextCursor: { installedAt: last.installedAt, installationId: last.installationId } } : {})
        };
      },
      summarizeMarketplaceInstallationView: async (namespace, filters, pending) => {
        const { createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator } = await import(
          "#shared/platform-dataset-kernel"
        );
        const updates = new Map(pending.map((installation) => [installation.installationId, installation]));
        const accumulator = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
        for (const [key, installation] of marketplaceInstallations.entries()) {
          if (
            matchesExperienceKey(key, { namespace, ...filters })
            && (!filters.projectId || installation.projectId === filters.projectId)
          ) {
            accumulator.add(updates.get(installation.installationId) ?? installation);
            updates.delete(installation.installationId);
          }
        }
        for (const installation of updates.values()) accumulator.add(installation);
        return { rowCount: accumulator.count, contentDigest: accumulator.contentDigest() };
      },
      getWorkshopDraft: async (namespace, draftId, filters = {}) => {
        const matches = Array.from(workshopDrafts.entries())
          .filter(([key, draft]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            draft.draftId === draftId &&
            (!filters.projectId || draft.projectId === filters.projectId) &&
            (!filters.resourceId || draft.resourceId === filters.resourceId) &&
            (!filters.resourceType || draft.resourceType === filters.resourceType)
          )
          .map(([, draft]) => draft)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.version - left.version);
        return matches[0] ?? null;
      },
      listWorkshopDrafts: async (namespace, limit = 500, filters = {}) => Array.from(workshopDrafts.entries())
        .filter(([key, draft]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || draft.projectId === filters.projectId) &&
          (!filters.resourceId || draft.resourceId === filters.resourceId) &&
          (!filters.resourceType || draft.resourceType === filters.resourceType)
        )
        .map(([, draft]) => draft)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
        .slice(0, limit),
      getWorkshopPublishedApp: async (namespace, draftId, filters = {}) => {
        const matches = Array.from(workshopPublishedApps.entries())
          .filter(([key, app]) =>
            matchesExperienceKey(key, { namespace, ...filters }) &&
            app.draftId === draftId &&
            (!filters.projectId || app.projectId === filters.projectId) &&
            (!filters.resourceId || app.resourceId === filters.resourceId) &&
            (!filters.resourceType || app.resourceType === filters.resourceType)
          )
          .map(([, app]) => app)
          .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || right.version - left.version);
        return matches[0] ?? null;
      },
      listWorkshopPublishedApps: async (namespace, limit = 500, filters = {}) => Array.from(workshopPublishedApps.entries())
        .filter(([key, app]) =>
          matchesExperienceKey(key, { namespace, ...filters }) &&
          (!filters.projectId || app.projectId === filters.projectId) &&
          (!filters.resourceId || app.resourceId === filters.resourceId) &&
          (!filters.resourceType || app.resourceType === filters.resourceType)
        )
        .map(([, app]) => app)
        .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || right.draftId.localeCompare(left.draftId))
        .slice(0, limit),
      getControlPanelApproval: async (namespace, approvalId, tenant = {}) =>
        controlPanelApprovals.get(experienceKey({ namespace, tenant, id: approvalId })) ?? null,
      listControlPanelApprovalPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(options.limit ?? 100, 500));
        const matches = Array.from(controlPanelApprovals.entries())
          .filter(([key]) => matchesExperienceKey(key, {
            namespace,
            organizationId: options.organizationId,
            spaceId: options.spaceId
          }))
          .map(([, approval]) => approval)
          .filter((approval) => !options.status || approval.status === options.status)
          .filter((approval) => !options.moduleId || approval.moduleId === options.moduleId)
          .filter((approval) => !options.cursor
            || approval.createdAt < options.cursor.createdAt
            || (approval.createdAt === options.cursor.createdAt && approval.approvalId < options.cursor.approvalId))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.approvalId.localeCompare(left.approvalId));
        const approvals = matches.slice(0, limit);
        const last = matches.length > limit ? approvals.at(-1) : undefined;
        return {
          approvals,
          ...(last ? { nextCursor: { createdAt: last.createdAt, approvalId: last.approvalId } } : {})
        };
      },
      countControlPanelApprovals: async (namespace, filters = {}) => {
        const counts = { pending: 0, approved: 0, rejected: 0, total: 0 };
        for (const [key, approval] of controlPanelApprovals.entries()) {
          if (!matchesExperienceKey(key, {
            namespace,
            organizationId: filters.organizationId,
            spaceId: filters.spaceId
          })) continue;
          if (filters.moduleId && approval.moduleId !== filters.moduleId) continue;
          counts[approval.status] += 1;
          counts.total += 1;
        }
        return counts;
      }
    },
  };
}

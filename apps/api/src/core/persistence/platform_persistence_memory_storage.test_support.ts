import { ontologyVersionProjectId, ontologyVersionResourceChanges } from "../../ontology/lifecycle/ontology_version_resources.js";
import type { PlatformOntologyDefinitionPublishedCursor } from "../../ontology/storage/platform_ontology_definition_persistence.js";
import {
  compareOntologyHealthBoundaries, ontologyHealthIsActive, ontologyHealthMatchesQuery,
  ontologyHealthPageBoundary, ontologyHealthReadMatcher, ontologyHealthSummary
} from "../../ontology/storage/platform_ontology_health_read.js";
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
import type { OntologyRegistryResponse } from "#shared/ontology";
import { ontologyObjectSecurityReferenceUsage } from "../../ontology/security/ontology_object_security_reference_usage.js";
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

export function createMemoryStoragePersistence(
  context: MemoryPlatformPersistenceContext,
  service: Partial<PlatformPersistenceService>
): Partial<PlatformPersistenceService> {
  const completingProjectionBatches = new Set<string>();
  const {
    records, values, events, transactions,
    advisoryLockAdmission, advisoryLockMetrics, checkpoints, projectionLeases,
    foundryConfigDrafts, foundryConfigPublishedDrafts, ontologyDefinitions, ontologyVersions,
    ontologyActiveVersions, ontologyHealthObservations, foundryConfigWorkspace,
    foundryConfigAuditEvents, foundryConfigApprovals, codeBuilds, codeProposals,
    codeRepositories, codeFiles, codeBranches, codeCommits,
    projects, projectResources, projectOntologyResourceAccess, agentDrafts, agentRuns,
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
    code: {
      getBuild: async (namespace, buildId, tenant = {}) =>
        codeBuilds.get(codeKey({ namespace, tenant, id: buildId })) ?? null,
      listBuilds: async (namespace, limit = 100, filters = {}) => Array.from(codeBuilds.entries())
        .filter(([key, build]) =>
          key.startsWith(codeKeyPrefix({ namespace, ...filters })) &&
          (!filters.repoId || build.repoId === filters.repoId) &&
          (!filters.branch || build.branch === filters.branch)
        )
        .map(([, build]) => build)
        .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt) || right.buildId.localeCompare(left.buildId))
        .slice(0, limit),
      getProposal: async (namespace, proposalId, tenant = {}) =>
        codeProposals.get(codeKey({ namespace, tenant, id: proposalId })) ?? null,
      listProposals: async (namespace, limit = 100, filters = {}) => Array.from(codeProposals.entries())
        .filter(([key, proposal]) =>
          key.startsWith(codeKeyPrefix({ namespace, ...filters }))
          && (!filters.repoIds || filters.repoIds.includes(proposal.repoId))
          && (!filters.statuses || filters.statuses.includes(proposal.status))
        )
        .map(([, proposal]) => proposal)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId))
        .slice(0, limit),
      getRepository: async (namespace, repoId, tenant = {}) =>
        codeRepositories.get(codeKey({ namespace, tenant, id: repoId })) ?? null,
      listRepositories: async (namespace, limit = 500, filters = {}) => Array.from(codeRepositories.entries())
        .filter(([key, repository]) =>
          key.startsWith(codeKeyPrefix({ namespace, ...filters })) &&
          (!filters.projectId || repository.projectId === filters.projectId || repository.projectBinding?.projectId === filters.projectId || repository.projectContext?.projectId === filters.projectId) &&
          (filters.includeArchived || repository.status !== "archived") &&
          (!filters.cursor || repository.name.localeCompare(filters.cursor.name) > 0 || (repository.name === filters.cursor.name && repository.repoId.localeCompare(filters.cursor.repoId) > 0))
        )
        .map(([, repository]) => repository)
        .sort((left, right) => left.name.localeCompare(right.name) || left.repoId.localeCompare(right.repoId))
        .slice(0, limit),
      getFile: async (namespace, repoId, path, tenant = {}) =>
        codeFiles.get(codeFileKey({ namespace, repoId, path, ...tenant })) ?? null,
      listFiles: async (namespace, repoId, tenant = {}) => Array.from(codeFiles.entries())
        .filter(([key]) => key.startsWith(codeFileKeyPrefix({ namespace, repoId, ...tenant })))
        .map(([, file]) => file)
        .sort((left, right) => left.path.localeCompare(right.path)),
      listFileMetadata: async (namespace, repoId, options = {}) => Array.from(codeFiles.entries())
        .filter(([key, file]) =>
          key.startsWith(codeFileKeyPrefix({ namespace, repoId, ...options })) &&
          (options.includeDeleted || !file.deleted) &&
          (!options.pathPrefix || file.path.startsWith(options.pathPrefix)) &&
          memoryCodeFileMatchesExtensions(file.path, options.extensions)
        )
        .map(([, file]) => codeFileMetadata(file))
        .sort((left, right) => left.path.localeCompare(right.path))
        .slice(0, options.limit ?? 5000),
      searchFileMetadata: async (namespace, repoId, query, limit = 50, tenant = {}) => {
        const normalizedQuery = query.trim().toLowerCase();
        return Array.from(codeFiles.entries())
          .filter(([key, file]) =>
            key.startsWith(codeFileKeyPrefix({ namespace, repoId, ...tenant })) &&
            !file.deleted &&
            (!normalizedQuery ||
              file.path.toLowerCase().includes(normalizedQuery) ||
              file.content.toLowerCase().includes(normalizedQuery))
          )
          .map(([, file]) => codeFileMetadata(file))
          .sort((left, right) => left.path.localeCompare(right.path))
          .slice(0, limit);
      },
      listBranches: async (namespace, repoId, tenant = {}) => Array.from(codeBranches.entries())
        .filter(([key]) => key.startsWith(codeScopedKeyPrefix({ namespace, repoId, ...tenant })))
        .map(([, branch]) => branch)
        .sort((left, right) => left.name.localeCompare(right.name)),
      listCommits: async (namespace, repoId, limit = 20, tenant = {}) => Array.from(codeCommits.entries())
        .filter(([key]) => key.startsWith(codeScopedKeyPrefix({ namespace, repoId, ...tenant })))
        .map(([, commit]) => commit)
        .sort((left, right) => right.committedAt.localeCompare(left.committedAt) || right.hash.localeCompare(left.hash))
        .slice(0, limit),
      findArchivedCommit: async (namespace, repoId, branchStoragePrefix, commitHash, tenant = {}) => Array.from(codeCommits.entries())
        .filter(([key, commit]) => key.startsWith(`${codeKeyPrefix({ namespace, ...tenant })}\0`) && commit.hash === commitHash
          && !!commit.snapshotRepoId && (commit.repoId === repoId || commit.repoId.startsWith(branchStoragePrefix)))
        .map(([, commit]) => commit)
        .sort((left, right) => left.repoId.localeCompare(right.repoId))[0] ?? null
    },
    connectorAgents: {
      getConnectorAgent: async (namespace, agentId, tenant = {}) =>
        connectorAgents.get(memoryKey({ namespace, id: agentId, ...tenant })) ?? null,
      listConnectorAgentsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const agents = Array.from(connectorAgents.entries())
          .filter(([key]) => key.startsWith(memoryKeyPrefix({ namespace, ...options })))
          .map(([, agent]) => agent)
          .sort((left, right) => left.agentId.localeCompare(right.agentId))
          .filter((agent) => !options.cursor || agent.agentId > options.cursor.agentId);
        const pageAgents = agents.slice(0, limit);
        const last = agents.length > limit ? pageAgents.at(-1) : undefined;
        return {
          agents: pageAgents,
          ...(last ? { nextCursor: { agentId: last.agentId } } : {})
        };
      },
      findDispatchableConnectorAgent: async (namespace, connectorId, generatedAt, tenant = {}) => {
        const prefix = memoryKeyPrefix({ namespace, ...tenant });
        let selected: DataConnectionConnectorAgentRecord | null = null;
        for (const [key, agent] of connectorAgents.entries()) {
          if (!key.startsWith(prefix)
            || agent.status !== "ready"
            || !agent.connectorIds.includes(connectorId)
            || agent.reachability !== "platform_calls_agent"
            || agent.topologyMode === "reverse_tunnel"
            || agent.lease?.dispatchMode !== "direct_http"
            || Date.parse(agent.lease.expiresAt) <= Date.parse(generatedAt)
            || agent.dispatchEgress?.decision !== "allowed"
            || !agent.endpoint) continue;
          const candidateHeartbeat = agent.lastHeartbeatAt ?? agent.registeredAt;
          const selectedHeartbeat = selected ? (selected.lastHeartbeatAt ?? selected.registeredAt) : "";
          if (!selected || candidateHeartbeat > selectedHeartbeat || (
            candidateHeartbeat === selectedHeartbeat && agent.agentId < selected.agentId
          )) selected = agent;
        }
        return selected;
      }
    },
    foundryConfig: {
      getDraft: async (namespace, draftId, tenant = {}) =>
        foundryConfigDrafts.get(foundryConfigKey({ namespace, id: draftId, ...tenant })) ?? null,
      listDrafts: async (namespace, options: FoundryConfigDraftListOptions = {}) => Array.from(foundryConfigDrafts.entries())
        .filter(([key, draft]) =>
          key.startsWith(foundryConfigKeyPrefix({ namespace, ...options })) &&
          (!options.status || draft.status === options.status) &&
          (!options.kind || draft.kind === options.kind) &&
          (!options.projectId || draft.projectId === options.projectId) &&
          (!options.branchId || options.branchId === "main"
            ? !options.branchId || !draft.branchId || draft.branchId === "main"
            : draft.branchId === options.branchId) &&
          (!options.resourceId || draft.resourceId === options.resourceId) &&
          (!options.resourceType || draft.resourceType === options.resourceType) &&
          (!options.cursor || foundryConfigDraftAfterCursor(draft, decodeFoundryConfigDraftCursor(options.cursor)!))
        )
        .map(([, draft]) => draft)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
        .slice(0, options.limit ?? 50),
      hasActiveBranchDrafts: async (namespace, scope) => Array.from(foundryConfigDrafts.entries())
        .some(([key, draft]) => key.startsWith(foundryConfigKeyPrefix({ namespace, ...scope }))
          && draft.projectId === scope.projectId && scope.branchIds.includes(draft.branchId ?? "")
          && draft.status !== "published" && draft.status !== "rejected"),
      listPendingOntologyDrafts: async (namespace, scope) => Array.from(foundryConfigDrafts.entries())
        .filter(([key, draft]) => key.startsWith(foundryConfigKeyPrefix({ namespace, ...scope }))
          && draft.projectId === scope.projectId && (!scope.branchIds || scope.branchIds.includes(draft.branchId || "main"))
          && (draft.kind === "ontology" || draft.kind === "ontology_object_type")
          && ["draft", "validated", "in_review"].includes(draft.status))
        .map(([, draft]) => draft),
      getPublishedDraft: async (namespace, recordId, tenant = {}) =>
        foundryConfigPublishedDrafts.get(foundryConfigKey({ namespace, id: recordId, ...tenant })) ?? null,
      getPublishedDraftsByRecordIds: async (namespace, recordIds, tenant = {}) => {
        const requested = new Set(recordIds.map((recordId) => recordId.trim()).filter(Boolean));
        if (!requested.size) return [];
        return Array.from(foundryConfigPublishedDrafts.entries())
          .filter(([key]) => {
            if (!key.startsWith(foundryConfigKeyPrefix({ namespace, ...tenant }))) return false;
            return requested.has(key.split("\0").at(-1) ?? "");
          })
          .map(([key, draft]) => ({
            ...draft,
            recordId: key.split("\0").at(-1)!
          }));
      },
      listPublishedDrafts: async (namespace, options = {}) => Array.from(foundryConfigPublishedDrafts.entries())
        .filter(([key, draft]) =>
          key.startsWith(foundryConfigKeyPrefix({ namespace, ...options })) &&
          (!options.kind || draft.kind === options.kind) &&
          (!options.payloadKeys?.length || options.payloadKeys.some((key) =>
            Boolean(draft.payload)
            && typeof draft.payload === "object"
            && Object.prototype.hasOwnProperty.call(draft.payload, key)
          )) &&
          (!options.projectId || draft.projectId === options.projectId) &&
          (!options.branchId || options.branchId === "main"
            ? !options.branchId || !draft.branchId || draft.branchId === "main"
            : draft.branchId === options.branchId) &&
          (!options.resourceId || draft.resourceId === options.resourceId) &&
          (!options.resourceType || draft.resourceType === options.resourceType) &&
          (!options.publishedAtTo || (draft.publishedAt ?? draft.updatedAt) <= options.publishedAtTo) &&
          (!options.cursor || foundryConfigPublishedDraftAfterCursor(draft, decodeFoundryConfigPublishedDraftCursor(options.cursor)!))
        )
        .map(([key, draft]) => ({
          ...draft,
          recordId: key.split("\0").at(-1)!
        }))
        .sort((left, right) =>
          (left.publishedAt ?? left.updatedAt).localeCompare(right.publishedAt ?? right.updatedAt) ||
          left.draftId.localeCompare(right.draftId) ||
          (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "")
        )
        .slice(0, options.limit ?? 50),
      listPublishedOntologyDrafts: async (namespace, tenant = {}) => Array.from(foundryConfigPublishedDrafts.entries())
        .filter(([key, draft]) =>
          key.startsWith(foundryConfigKeyPrefix({ namespace, ...tenant })) &&
          draft.status === "published" &&
          (draft.kind === "ontology_object_type" || draft.kind === "ontology")
        )
        .map(([, draft]) => draft)
        .sort((left, right) =>
          (left.publishedAt ?? left.updatedAt).localeCompare(right.publishedAt ?? right.updatedAt) ||
          left.draftId.localeCompare(right.draftId) ||
          (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "")
        ),
      getWorkspaceLatestPublished: async (namespace, tenant = {}) =>
        foundryConfigWorkspace.get(foundryConfigKey({ namespace, id: "workspace", ...tenant })),
      listAuditEvents: async (namespace, options = {}) => foundryConfigAuditEvents
        .filter((event) =>
          event.namespace === namespace &&
          (!options.organizationId || event.organizationId === options.organizationId) &&
          (!options.spaceId || event.spaceId === options.spaceId) &&
          (!options.draftId || event.draftId === options.draftId)
        )
        .slice(-(options.limit ?? 200))
        .map((event, index) => ({
          ...event,
          eventId: String(index + 1)
        })),
      listOverlayApprovals: async (namespace, options = {}) => Array.from(foundryConfigApprovals.entries())
        .filter(([key]) => key.startsWith(foundryConfigKeyPrefix({ namespace, ...options })))
        .map(([, approval]) => approval)
        .filter((approval) => !options.artifactDigest || approval.artifact.digest === options.artifactDigest)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.approvalId.localeCompare(left.approvalId))
        .slice(0, options.limit ?? 20),
      listOverlayApprovalsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Number.isFinite(options.limit ?? 20) ? Math.floor(options.limit ?? 20) : 20, 500));
        const matches = Array.from(foundryConfigApprovals.entries())
          .filter(([key]) => key.startsWith(foundryConfigKeyPrefix({ namespace, ...options })))
          .map(([, approval]) => approval)
          .filter((approval) => !options.artifactDigest || approval.artifact.digest === options.artifactDigest)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.approvalId.localeCompare(left.approvalId))
          .filter((approval) => !options.cursor ||
            approval.updatedAt < options.cursor.updatedAt ||
            (approval.updatedAt === options.cursor.updatedAt && approval.approvalId < options.cursor.approvalId))
          .slice(0, limit + 1);
        const approvals = matches.slice(0, limit);
        const last = matches.length > limit ? approvals.at(-1) : undefined;
        return {
          approvals,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, approvalId: last.approvalId } } : {})
        };
      },
      getOverlayApproval: async (namespace, approvalId, tenant = {}) =>
        foundryConfigApprovals.get(foundryConfigKey({ namespace, id: approvalId, ...tenant })) ?? null
    },
    ontologyDefinitions: {
      listPublishedRevision: async (namespace, draftId, publishedVersion, tenantScope = {}) => {
        const tenant = platformTenantScope(tenantScope);
        return Array.from(ontologyDefinitions.values()).filter(definition => {
          const definitionTenant = platformTenantScope(definition);
          return definition.namespace === namespace && definition.status === "published"
            && definition.draftId === draftId && definition.publishedVersion === publishedVersion
            && definitionTenant.organizationId === tenant.organizationId && definitionTenant.spaceId === tenant.spaceId;
        });
      },
      listPublished: async (namespace, limit = 2000, tenantScope = {}, after) => {
        const tenant = platformTenantScope(tenantScope);
        const compare = (left: PlatformOntologyDefinitionPublishedCursor, right: PlatformOntologyDefinitionPublishedCursor) =>
          left.publishedAt.localeCompare(right.publishedAt) || left.draftId.localeCompare(right.draftId)
          || left.publishedVersion.localeCompare(right.publishedVersion) || left.definitionType.localeCompare(right.definitionType)
          || left.definitionId.localeCompare(right.definitionId) || (left.projectId ?? "").localeCompare(right.projectId ?? "")
          || (left.resourceId ?? "").localeCompare(right.resourceId ?? "")
          || (left.resourceType ?? "").localeCompare(right.resourceType ?? "");
        return Array.from(ontologyDefinitions.values())
        .filter((definition) => {
          const definitionTenant = platformTenantScope(definition);
          return definition.namespace === namespace
            && definition.status === "published"
            && definitionTenant.organizationId === tenant.organizationId
            && definitionTenant.spaceId === tenant.spaceId
            && (!after || compare(definition, after) > 0);
        })
        .sort(compare)
        .slice(0, limit);
      },
      objectSecurityReferenceUsage: async (namespace, request, tenantScope = {}) => {
        const tenant = platformTenantScope(tenantScope);
        const latest = new Map<string, PlatformOntologyDefinitionProjection>();
        Array.from(ontologyDefinitions.values())
          .filter((definition) => {
            const definitionTenant = platformTenantScope(definition);
            return definition.namespace === namespace
              && definition.status === "published"
              && definition.definitionType === "object_type"
              && definitionTenant.organizationId === tenant.organizationId
              && definitionTenant.spaceId === tenant.spaceId;
          })
          .sort((left, right) =>
            right.publishedAt.localeCompare(left.publishedAt)
            || right.updatedAt.localeCompare(left.updatedAt)
            || right.draftId.localeCompare(left.draftId)
            || right.publishedVersion.localeCompare(left.publishedVersion)
          )
          .forEach((definition) => {
            const key = `${definition.projectId ?? ""}\0${definition.definitionId}`;
            if (!latest.has(key)) latest.set(key, definition);
          });
        return ontologyObjectSecurityReferenceUsage({
          objectTypes: Array.from(latest.values()).map((definition) => definition.payload)
        } as unknown as OntologyRegistryResponse, request);
      },
      getActiveVersion: async (namespace, tenant = {}) =>
        ontologyActiveVersions.get(memoryKey({ namespace, ...tenant, id: "active" })) ?? null,
      listVersions: async (namespace, limit = 100, tenant = {}, scope) => {
        const prefix = `${memoryKeyPrefix({ namespace, ...tenant })}\0`;
        const versions = Array.from(ontologyVersions.entries())
          .filter(([key]) => key.startsWith(prefix))
          .map(([, version]) => structuredClone(version))
          .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || right.versionId.localeCompare(left.versionId));
        if (!scope) return versions.slice(0, limit);
        const projectVersions = versions.filter((version) => ontologyVersionProjectId(version.changeSet) === scope.projectId);
        const boundary = scope.beforeVersionId ? projectVersions.findIndex((version) => version.versionId === scope.beforeVersionId) : -1;
        if (scope.beforeVersionId && boundary === -1) return [];
        const resource = scope.resource;
        return projectVersions.slice(boundary + 1)
          .filter((version) => !scope.versionId || version.versionId === scope.versionId)
          .filter((version) => !resource || ontologyVersionResourceChanges(version).some(({ resource: changed }) =>
            changed.kind === resource.kind && changed.id === resource.id
          ))
          .slice(0, limit);
      },
      listHealthObservations: async (namespace, limit = 1000, tenant = {}) => {
        const prefix = `${memoryKeyPrefix({ namespace, ...tenant })}\0`;
        return Array.from(ontologyHealthObservations.entries())
          .filter(([key]) => key.startsWith(prefix))
          .map(([, observation]) => structuredClone(observation))
          .sort((left, right) => right.lastObservedAt.localeCompare(left.lastObservedAt) || left.issueId.localeCompare(right.issueId))
          .slice(0, limit);
      },
      pageHealthObservations: async (namespace, options, tenant = {}) => {
        const prefix = memoryKey({ namespace, ...tenant, id: "" });
        const visible = options.targets ? ontologyHealthReadMatcher(options.targets) : () => true;
        const observations = [...ontologyHealthObservations]
          .filter(([key, observation]) => key.startsWith(prefix) && visible(observation)
            && (!options.activeOnly || ontologyHealthIsActive(observation))
            && (!options.codes || options.codes.includes(observation.code))
            && (!options.query || ontologyHealthMatchesQuery(observation, options.query)))
          .map(([, observation]) => observation);
        const limit = Math.max(1, Math.min(10_000, Math.floor(options.limit)));
        const matches = observations.map(observation => ({ observation, sort: ontologyHealthPageBoundary(observation) }))
          .filter(({ sort }) => !options.after || compareOntologyHealthBoundaries(sort, options.after) > 0)
          .sort((left, right) => compareOntologyHealthBoundaries(left.sort, right.sort))
          .slice(0, limit + 1);
        return {
          observations: matches.slice(0, limit).map(({ observation }) => structuredClone(observation)),
          summary: ontologyHealthSummary(observations),
          next: matches.length > limit ? matches[limit - 1].sort : null
        };
      },
      getHealthObservation: async (namespace, issueId, tenant = {}) => {
        const observation = ontologyHealthObservations.get(memoryKey({ namespace, ...tenant, id: issueId }));
        return observation ? structuredClone(observation) : null;
      },
      updateHealthObservation: async (namespace, issueId, update, tenant = {}) => {
        const key = memoryKey({ namespace, ...tenant, id: issueId });
        const observation = ontologyHealthObservations.get(key);
        if (!observation) return false;
        ontologyHealthObservations.set(key, {
          ...observation,
          status: update.status,
          ...(update.owner ? { owner: update.owner } : {}),
          ...(update.remediation ? { remediation: update.remediation } : {}),
          resolvedAt: undefined,
          resolvedBy: undefined
        });
        return true;
      }
    },
    appendTransaction: async <T>(transaction: PlatformPersistenceTransaction<T>) => {
      const existing = transactions.find((item) =>
        sameTenant(item, transaction) &&
        item.namespace === transaction.namespace &&
        item.area === transaction.area &&
        item.stream === transaction.stream &&
        item.transactionId === transaction.transactionId
      ) as PlatformPersistenceTransaction<T> | undefined;
      if (existing) {
        if (!persistenceTransactionContentMatches(existing, transaction)) {
          throw new Error(`Conflicting platform transaction id for ${transaction.namespace}/${transaction.area}/${transaction.stream}/${transaction.transactionId}`);
        }
        return existing;
      }
      const saved: PlatformPersistenceTransaction<T> = {
        ...transaction,
        transactionSeq: transactions.length + 1
      };
      transactions.push(saved as PlatformPersistenceTransaction<unknown>);
      return saved;
    },
    listTransactions: async <T>(query: PlatformPersistenceTransactionQuery) => transactions
      .filter((transaction) =>
        transaction.namespace === query.namespace &&
        transaction.area === query.area &&
        transaction.stream === query.stream &&
        sameTenant(transaction, query) &&
        (!query.transactionId || transaction.transactionId === query.transactionId) &&
        (!query.subjectId || transaction.subjectId === query.subjectId) &&
        (transaction.transactionSeq ?? 0) > (query.afterSeq ?? 0)
      )
      .sort((left, right) => (left.transactionSeq ?? 0) - (right.transactionSeq ?? 0))
      .slice(0, query.limit ?? 100)
      .map((transaction) => transaction as PlatformPersistenceTransaction<T>),
    getProjectionCheckpoint: async <T>(key: PlatformPersistenceProjectionCheckpointKey) =>
      (checkpoints.get(checkpointKey(key)) as PlatformPersistenceProjectionCheckpoint<T> | undefined) ?? null,
    setProjectionCheckpoint: async <T>(checkpoint: PlatformPersistenceProjectionCheckpoint<T>) => {
      const key = checkpointKey(checkpoint);
      const existing = checkpoints.get(key);
      if (
        !existing ||
        existing.checkpointSeq < checkpoint.checkpointSeq ||
        (existing.checkpointSeq === checkpoint.checkpointSeq && existing.updatedAt <= checkpoint.updatedAt)
      ) {
        checkpoints.set(key, checkpoint);
      }
    },
    claimProjectionLease: async (claim: PlatformPersistenceProjectionLeaseClaim) => {
      const key = projectionLeaseKey(claim);
      if (completingProjectionBatches.has(key)) return null;
      const existing = projectionLeases.get(key);
      if (
        existing &&
        existing.leaseUntil > claim.claimedAt &&
        (existing.workerId !== claim.workerId || existing.leaseToken !== claim.leaseToken)
      ) {
        return null;
      }
      const lease: PlatformPersistenceProjectionLease = {
        ...claim,
        organizationId: claim.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
        spaceId: claim.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
        updatedAt: claim.claimedAt
      };
      projectionLeases.set(key, lease);
      return lease;
    },
    claimProjectionBatch: async <T = unknown, TCheckpointState = unknown>(
      claim: PlatformPersistenceProjectionBatchClaim
    ): Promise<PlatformPersistenceProjectionBatch<T, TCheckpointState> | null> => {
      const lease = await service.claimProjectionLease?.(claim);
      if (!lease) return null;
      const checkpoint = await service.getProjectionCheckpoint?.<TCheckpointState>(claim) ?? null;
      const batchTransactions = await service.listTransactions?.<T>({
        namespace: claim.namespace,
        area: claim.area,
        stream: claim.stream,
        organizationId: claim.organizationId,
        spaceId: claim.spaceId,
        afterSeq: checkpoint?.checkpointSeq ?? 0,
        limit: projectionBatchLimit(claim.limit)
      }) ?? [];
      return {
        lease,
        checkpoint,
        transactions: batchTransactions
      };
    },
    completeProjectionBatch: async <TCheckpointState = unknown>(
      completion: PlatformPersistenceProjectionBatchComplete<TCheckpointState>
    ): Promise<boolean> => {
      const key = projectionLeaseKey(completion);
      const lease = projectionLeases.get(key);
      if (!lease || lease.workerId !== completion.workerId || lease.leaseToken !== completion.leaseToken
        || completingProjectionBatches.has(key)) return false;
      completingProjectionBatches.add(key);
      try {
        if (completion.operations?.length) await service.writeBatch!(completion.operations);
        await service.setProjectionCheckpoint?.(completion.checkpoint);
        projectionLeases.delete(key);
        return true;
      } finally {
        completingProjectionBatches.delete(key);
      }
    },
    releaseProjectionLease: async (release: PlatformPersistenceProjectionLeaseRelease) => {
      const key = projectionLeaseKey(release);
      if (completingProjectionBatches.has(key)) return false;
      const existing = projectionLeases.get(key);
      if (!existing || existing.workerId !== release.workerId || existing.leaseToken !== release.leaseToken) return false;
      return projectionLeases.delete(key);
    },
    projectResources: {
      supportsOntologyResourceAccessPolicies: async () => true,
      getOntologyResourceAccessPolicies: async (namespace, projectId, targets, tenant = {}) => targets.length
        ? targets.flatMap((target) => {
            const policy = projectOntologyResourceAccess.get(projectResourceKey({
              namespace,
              projectId,
              resourceId: `ontology-access:${target.resourceKind}:${target.resourceId}`,
              ...tenant
            }));
            return policy ? [policy] : [];
          })
        : [...projectOntologyResourceAccess.entries()]
            .filter(([key]) => key.startsWith(projectResourceKeyPrefix({ namespace, projectId, ...tenant })))
            .map(([, policy]) => policy),
      getProject: async (namespace, projectId, tenant = {}) =>
        projects.get(projectKey({ namespace, id: projectId, ...tenant })) ?? null,
      listProjects: async (namespace, filters = {}, tenant = {}) => {
        const cursor = filters.cursor ? decodeProjectCursor(filters.cursor) : undefined;
        return Array.from(projects.entries())
          .filter(([key, project]) =>
            key.startsWith(projectKeyPrefix({ namespace, ...tenant })) &&
            (!filters.status || project.status === filters.status) &&
            (!cursor || projectIsAfterCursor(project, cursor))
          )
          .map(([, project]) => project)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.projectId.localeCompare(left.projectId))
          .slice(0, filters.limit ?? 100);
      },
      getResource: async (namespace, projectId, resourceId, tenant = {}) =>
        projectResources.get(projectResourceKey({ namespace, projectId, resourceId, ...tenant })) ?? null,
      listResources: async (namespace, projectId, filters = {}, tenant = {}) => {
        const cursor = filters.cursor ? decodeProjectResourceCursor(filters.cursor) : undefined;
        return Array.from(projectResources.entries())
          .filter(([key, resource]) =>
            key.startsWith(projectResourceKeyPrefix({ namespace, projectId, ...tenant })) &&
            !filters.excludedResources?.[resource.projectId]?.includes(resource.resourceId) &&
            (filters.status ? resource.status === filters.status : resource.status !== "archived" && resource.status !== "deleted") &&
            (!filters.resourceType || resource.resourceType === filters.resourceType) &&
            (!filters.placement || (resource.placement ?? "files") === filters.placement) &&
            (!filters.referenceKind || resource.reference?.kind === filters.referenceKind) &&
            (!cursor || projectResourceIsAfterCursor(resource, cursor))
          )
          .map(([, resource]) => resource)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.resourceId.localeCompare(left.resourceId))
          .slice(0, filters.limit ?? 100);
      },
      searchResources: async (namespace, filters = {}, tenant = {}) => {
        const projectIds = normalizedMemoryProjectResourceSearchProjectIds(filters);
        const rows = Array.from(projectResources.entries())
          .filter(([key, resource]) =>
            key.startsWith(projectResourceNamespaceKeyPrefix({ namespace, ...tenant })) &&
            !filters.excludedResources?.[resource.projectId]?.includes(resource.resourceId) &&
            (!filters.projectId || resource.projectId === filters.projectId) &&
            (!projectIds || projectIds.has(resource.projectId)) &&
            (filters.status ? resource.status === filters.status : resource.status !== "archived" && resource.status !== "deleted") &&
            (!filters.resourceType || resource.resourceType === filters.resourceType) &&
            (!filters.placement || (resource.placement ?? "files") === filters.placement) &&
            (!filters.referenceKind || resource.reference?.kind === filters.referenceKind) &&
            memoryProjectResourceMatchesQuery(resource, filters.query)
          )
          .map(([, resource]) => resource)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.resourceId.localeCompare(left.resourceId));
        const limitPerProject = filters.limitPerProject && filters.limitPerProject > 0
          ? Math.floor(filters.limitPerProject)
          : undefined;
        const limitedRows = limitPerProject ? limitMemoryProjectResourcesPerProject(rows, limitPerProject) : rows;
        return limitedRows.slice(0, filters.limit ?? 100);
      }
    },
  };
}

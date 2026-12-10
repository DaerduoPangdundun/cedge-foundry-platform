import { AsyncLocalStorage } from "node:async_hooks";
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

export function createMemoryProjectFilePersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
  const heldAdvisoryLocks = new AsyncLocalStorage<ReadonlySet<string>>();
  return {
    projectResourceFiles: {
      listRetainedBlobReferences: async (namespace, projectId, resourceId, options = {}) => {
        const collectionKey = projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...options });
        const files = [...(projectResourceFiles.get(collectionKey) ?? [])];
        for (const transaction of projectResourceFileTransactions.get(collectionKey) ?? []) {
          files.push(...(projectResourceFileTransactionViews.get(projectResourceFileTransactionViewKey(collectionKey, transaction.transactionId)) ?? []));
        }
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const refs = [...new Set(files.flatMap((file) => file.storage?.kind === "blob-ref" && file.storage.blobRef ? [file.storage.blobRef] : []))]
          .filter((ref) => !options.cursor || ref > options.cursor).sort();
        const blobRefs = refs.slice(0, limit);
        return { blobRefs, ...(refs.length > limit ? { nextCursor: blobRefs.at(-1) } : {}) };
      },
      listFiles: async (
        namespace,
        projectId,
        resourceId,
        options: PlatformProjectResourceFileListOptions = {}
      ): Promise<PlatformProjectResourceFileListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileCursor(options.cursor) : undefined;
        const collectionKey = projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...options });
        const viewKey = options.endTransactionId
          ? projectResourceFileTransactionViewKey(collectionKey, options.endTransactionId)
          : undefined;
        const branchNames = options.branchName
          ? projectResourceFileBranchResolutionChain(options.branchName, options.fallbackBranchNames ?? [])
          : [];
        const branch = branchNames
          .map((branchName) => (projectResourceFileBranches.get(collectionKey) ?? []).find((item) => item.branchName === branchName && item.transactionId))
          .find((item): item is PlatformProjectResourceFileBranchRecord => Boolean(item));
        const branchViewKey = branch?.transactionId
          ? projectResourceFileTransactionViewKey(collectionKey, branch.transactionId)
          : undefined;
        const rows = ((viewKey ? projectResourceFileTransactionViews.get(viewKey) : branchViewKey ? projectResourceFileTransactionViews.get(branchViewKey) : projectResourceFiles.get(collectionKey)) ?? [])
          .map(({ content: _content, storage: _storage, ...metadata }) => metadata)
          .sort(compareProjectResourceFileMetadata);
        const filtered = cursor
          ? rows.filter((file) => compareProjectResourceFileCursor(file, cursor) > 0)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const files = pageRows.slice(0, limit);
        const lastFile = files[files.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          files,
          total: files.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(branchNames[0] ? { branchName: branchNames[0] } : {}),
          ...(branchNames.length > 1 ? { fallbackBranchNames: branchNames.slice(1) } : {}),
          ...(branch?.branchName ? { resolvedBranchName: branch.branchName } : {}),
          ...(hasMore && lastFile ? { nextCursor: encodeProjectResourceFileCursor(lastFile) } : {})
        };
      },
      listTransactions: async (
        namespace,
        projectId,
        resourceId,
        options: PlatformProjectResourceFileTransactionListOptions = {}
      ): Promise<PlatformProjectResourceFileTransactionListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileTransactionCursor(options.cursor) : undefined;
        const rows = (projectResourceFileTransactions.get(projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...options })) ?? [])
          .slice()
          .sort(compareProjectResourceFileTransaction);
        const filtered = cursor
          ? rows.filter((transaction) => compareProjectResourceFileTransactionCursor(transaction, cursor) > 0)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const transactions = pageRows.slice(0, limit);
        const lastTransaction = transactions[transactions.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          transactions,
          total: transactions.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(hasMore && lastTransaction ? { nextCursor: encodeProjectResourceFileTransactionCursor(lastTransaction) } : {})
        };
      },
      listBranches: async (
        namespace,
        projectId,
        resourceId,
        options: PlatformProjectResourceFileBranchListOptions = {}
      ): Promise<PlatformProjectResourceFileBranchListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileBranchCursor(options.cursor) : undefined;
        const rows = (projectResourceFileBranches.get(projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...options })) ?? [])
          .slice()
          .sort(compareProjectResourceFileBranch);
        const filtered = cursor
          ? rows.filter((branch) => branch.branchName > cursor.branchName)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const branches = pageRows.slice(0, limit);
        const lastBranch = branches[branches.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          branches,
          total: branches.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(hasMore && lastBranch ? { nextCursor: encodeProjectResourceFileBranchCursor(lastBranch) } : {})
        };
      },
      createBranch: async (
        namespace,
        projectId,
        resourceId,
        options: PlatformProjectResourceFileBranchCreateOptions
      ): Promise<PlatformProjectResourceFileBranchRecord | null> => {
        const branchName = normalizeProjectResourceFileBranchName(options.branchName);
        const parentBranchName = options.parentBranchName ? normalizeProjectResourceFileBranchName(options.parentBranchName) : undefined;
        const key = projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...options });
        const transaction = options.transactionId
          ? (projectResourceFileTransactions.get(key) ?? []).find((item) => item.transactionId === options.transactionId && item.status === "committed")
          : undefined;
        if (options.transactionId && !transaction) return null;
        const parentBranch = !options.transactionId && parentBranchName
          ? (projectResourceFileBranches.get(key) ?? []).find((item) => item.branchName === parentBranchName && item.transactionId)
          : undefined;
        if (!options.transactionId && parentBranchName && !parentBranch) return null;
        return upsertMemoryProjectResourceFileBranch({ namespace, projectId, resourceId, ...options }, {
          branchName,
          ...(options.transactionId ? { transactionId: options.transactionId } : parentBranch?.transactionId ? { transactionId: parentBranch.transactionId } : {}),
          ...(transaction?.committedAt ? { transactionCommittedAt: transaction.committedAt } : parentBranch?.transactionCommittedAt ? { transactionCommittedAt: parentBranch.transactionCommittedAt } : {}),
          ...(parentBranchName ? { parentBranchName } : {}),
          createdAt: options.createdAt ?? new Date().toISOString(),
          createdBy: options.createdBy
        });
      },
      getFileMetadata: async (namespace, projectId, resourceId, fileId, tenant = {}): Promise<PlatformProjectResourceFileMetadata | null> => {
        const file = (projectResourceFiles.get(projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...tenant })) ?? [])
          .find((item) => item.fileId === fileId);
        if (!file) return null;
        const { content: _content, storage: _storage, ...metadata } = file;
        return metadata;
      },
      findFilesBySha256: async (namespace, projectId, sha256, tenant = {}): Promise<PlatformProjectResourceFileMetadata[]> => {
        const prefix = projectResourceFileCollectionKey({ namespace, projectId, resourceId: "", ...tenant });
        const matches: PlatformProjectResourceFileMetadata[] = [];
        for (const [key, files] of projectResourceFiles.entries()) {
          if (!key.startsWith(prefix)) continue;
          for (const file of files) {
            if (file.sha256 !== sha256) continue;
            const { content: _content, storage: _storage, ...metadata } = file;
            matches.push(metadata);
          }
        }
        return matches.sort((left, right) => left.createdAt.localeCompare(right.createdAt)
          || left.resourceId.localeCompare(right.resourceId)
          || left.fileId.localeCompare(right.fileId)).slice(0, 100);
      },
      getFileStorageReference: async (namespace, projectId, resourceId, fileId, tenant = {}): Promise<PlatformProjectResourceFileStorageManifest | null> => {
        const file = (projectResourceFiles.get(projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...tenant })) ?? [])
          .find((item) => item.fileId === fileId);
        const storage = file?.storage;
        if (!file || !storage) return null;
        const { content: _content, storage: _storage, ...metadata } = file;
        return { ...metadata, storage };
      },
      getFileStorageReferenceAtTransaction: async (namespace, projectId, resourceId, transactionId, fileId, tenant = {}): Promise<PlatformProjectResourceFileStorageManifest | null> => {
        const collectionKey = projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...tenant });
        const file = (projectResourceFileTransactionViews.get(projectResourceFileTransactionViewKey(collectionKey, transactionId)) ?? [])
          .find((item) => item.fileId === fileId);
        const storage = file?.storage;
        if (!file || !storage) return null;
        const { content: _content, storage: _storage, ...metadata } = file;
        return { ...metadata, storage };
      },
      readFile: async (namespace, projectId, resourceId, fileId, tenant = {}): Promise<PlatformProjectResourceFileBlob | null> => {
        const file = (projectResourceFiles.get(projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...tenant })) ?? [])
          .find((item) => item.fileId === fileId);
        return file ? { ...file, content: Buffer.from(file.content) } : null;
      },
      readFileAtTransaction: async (namespace, projectId, resourceId, transactionId, fileId, tenant = {}): Promise<PlatformProjectResourceFileBlob | null> => {
        const collectionKey = projectResourceFileCollectionKey({ namespace, projectId, resourceId, ...tenant });
        const file = (projectResourceFileTransactionViews.get(projectResourceFileTransactionViewKey(collectionKey, transactionId)) ?? [])
          .find((item) => item.fileId === fileId);
        return file ? { ...file, content: Buffer.from(file.content) } : null;
      }
    },
    withAdvisoryLock: async (key, task, options = {}) => {
      const held = heldAdvisoryLocks.getStore();
      if (held?.has(key)) return task();
      const timeoutMs = platformAdvisoryLockTimeoutMs(options);
      const startedAt = Date.now();
      advisoryLockMetrics.waitStarted();
      let permit: Awaited<ReturnType<PlatformPersistenceAdvisoryLockAdmission["enter"]>>;
      try {
        permit = await advisoryLockAdmission.enter(key, timeoutMs);
      } catch (error) {
        const waitedMs = Date.now() - startedAt;
        if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
          advisoryLockMetrics.lockTimedOut(waitedMs);
        } else if (error instanceof PlatformPersistenceAdvisoryLockOverloadError) {
          advisoryLockMetrics.lockRejected(waitedMs);
        } else {
          advisoryLockMetrics.lockFailed(waitedMs);
        }
        throw error;
      }
      const waitedMs = Date.now() - startedAt;
      advisoryLockMetrics.lockAcquired(waitedMs);
      try {
        return await heldAdvisoryLocks.run(new Set([...(held ?? []), key]), task);
      } finally {
        advisoryLockMetrics.lockReleased();
        permit.release();
      }
    }
  };
}

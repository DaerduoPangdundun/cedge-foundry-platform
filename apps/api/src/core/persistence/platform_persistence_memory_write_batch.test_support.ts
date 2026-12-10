import { experienceKey, projectResourceFileCollectionKey } from "./platform_persistence_memory_helpers_objects.test_support.js";
import {codeKey} from "./platform_persistence_memory_helpers_records.test_support.js";
import {assertPlatformExecutionBatchShape, assertPlatformPersistenceCommitGuard, type PlatformPersistenceWriteBatchOptions} from "./platform_execution_batch_commit.js";
import {commitMemoryExecutionProjectBatch} from "./platform_execution_project_memory_batch.test_support.js";
import { workshopPublishedStateSha256, workshopPublicationSha256 } from "../../platform/workshop_publication_identity.js";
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
import type { MemoryPlatformPersistenceContext } from "./platform_persistence_memory_state.test_support.js";
import {
  projectKey,
  projectResourceKey,
} from "./platform_persistence_memory_helpers_keys.test_support.js";
import { objectKey } from "./platform_persistence_memory_helpers_records.test_support.js";
import { applyMemoryWritePrimary } from "./platform_persistence_memory_write_primary.test_support.js";
import { applyMemoryWriteSecondary } from "./platform_persistence_memory_write_secondary.test_support.js";

export function createMemoryWriteBatchPersistence(
  context: MemoryPlatformPersistenceContext,
  service: Partial<PlatformPersistenceService>
): Pick<PlatformPersistenceService, "writeBatch"> {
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
    projectOntologyResourceAccess, status, rememberProjectResourceFileTransaction, appendFoundryConfigTransaction, ontologyDefinitionKey,
    replaceOntologyDefinitions, activateOntologyVersion, replaceOntologyHealthObservations, ontologyDefinitionUsageRows,
    completeMemoryMaterializationJob, upsertMemoryProjectResourceFileBranch,
  } = context;
  let codeMutationTail: Promise<void> = Promise.resolve();
  const writeBatch = async (operations: PlatformPersistenceWriteOperation[], options?: PlatformPersistenceWriteBatchOptions) => {
    const executionBatch = operations.some(op => op.kind === "execution.compare-and-set");
    if (executionBatch) {
      operations = structuredClone(operations);
      assertPlatformExecutionBatchShape(operations);
      await assertPlatformPersistenceCommitGuard(options);
      commitMemoryExecutionProjectBatch(context, service, operations);
      return;
    }
    await assertPlatformPersistenceCommitGuard(options);
    // A stale Code source rejects before files, snapshots, resources or events.
    const repositoryHeads = new Map(codeRepositories);
    for (const operation of operations) {
      if (operation.kind !== "code.repository.upsert") continue;
      const key = codeKey({namespace: operation.namespace, tenant: operation, id: operation.repository.repoId});
      const current = repositoryHeads.get(key);
      if (operation.expected && ("absent" in operation.expected ? current !== undefined
        : !isDeepStrictEqual(current, operation.expected.payload)))
        throw new PlatformPersistenceConflictError("Code repository changed before atomic mutation");
      repositoryHeads.set(key, operation.repository);
    }
    // Match the existing CAS preflight: a stale publication rejects before any batch side effect.
    const publicationDrafts = new Map(workshopDrafts);
    const publicationHeads = new Map(workshopPublishedApps);
    for (const operation of operations) {
      if (operation.kind !== "workshop-draft.upsert" && operation.kind !== "workshop-published-app.upsert") continue;
      const value = operation.kind === "workshop-draft.upsert" ? operation.draft : operation.app;
      const key = experienceKey({ namespace: operation.namespace, tenant: operation, id: value.draftId, projectId: value.projectId, resourceId: value.resourceId, resourceType: value.resourceType });
      if (operation.kind === "workshop-draft.upsert") { publicationDrafts.set(key, operation.draft); continue; }
      if (operation.expectedPublishedVersion !== undefined && (!Number.isSafeInteger(operation.expectedPublishedVersion) || operation.expectedPublishedVersion < 0 || (publicationHeads.get(key)?.version ?? 0) !== operation.expectedPublishedVersion)) throw new PlatformPersistenceConflictError();
      if (operation.expectedPublishedStateSha256 !== undefined && (publicationHeads.get(key) ? workshopPublishedStateSha256(publicationHeads.get(key)!) : null) !== operation.expectedPublishedStateSha256) throw new PlatformPersistenceConflictError();
      publicationHeads.set(key, operation.app);
      if (!operation.expectedDraft) continue;
      const draft = publicationDrafts.get(key);
      if (!draft || draft.version !== operation.expectedDraft.version || workshopPublicationSha256(draft.payload) !== operation.expectedDraft.payloadSha256) throw new PlatformPersistenceConflictError();
    }
    for (const operation of operations) {
      if (operation.kind !== "project.upsert" || operation.expectedUpdatedAt === undefined) continue;
      const current = projects.get(projectKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.project.projectId
      }));
      const expectationMet = operation.expectedUpdatedAt === null
        ? !current
        : current?.updatedAt === operation.expectedUpdatedAt;
      if (!expectationMet) {
        throw new PlatformPersistenceConflictError(`project ${operation.project.projectId} changed before atomic write`);
      }
    }
    for (const operation of operations) {
      if (operation.kind !== "project-resource.upsert" || operation.expectedUpdatedAt === undefined) continue;
      const current = projectResources.get(projectResourceKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        projectId: operation.resource.projectId,
        resourceId: operation.resource.resourceId
      }));
      const expectationMet = operation.expectedUpdatedAt === null
        ? !current
        : current?.updatedAt === operation.expectedUpdatedAt;
      if (!expectationMet) {
        throw new PlatformPersistenceConflictError(`project resource ${operation.resource.resourceId} changed before atomic write`);
      }
    }
    for (const operation of operations) {
      if (operation.kind !== "project-resource-files.append" && operation.kind !== "project-resource-files.replace") continue;
      const { expectedSourceTransactionId, expectedSourceTransactionCommittedAt } = operation;
      if (expectedSourceTransactionId === undefined && expectedSourceTransactionCommittedAt === undefined) continue;
      const scope = projectResourceFileCollectionKey(operation);
      const branch = projectResourceFileBranches.get(scope)?.find(item => item.branchName === DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME);
      const expectedAt = Date.parse(expectedSourceTransactionCommittedAt ?? "");
      if (!expectedSourceTransactionId || !Number.isFinite(expectedAt)
        || branch?.transactionId !== expectedSourceTransactionId
        || Date.parse(branch.transactionCommittedAt ?? "") !== expectedAt) {
        throw new PlatformPersistenceConflictError("The project-file source head changed before its guarded write; reload and review the source.");
      }
    }
    for (const operation of operations) {
      if (operation.kind !== "object-set-policy.upsert" || operation.expectedUpdatedAt === undefined) continue;
      const current = objectSetPolicies.get(objectKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.policy.policyId
      }));
      const expectationMet = operation.expectedUpdatedAt === null
        ? !current
        : current?.updatedAt === operation.expectedUpdatedAt;
      if (!expectationMet) {
        throw new PlatformPersistenceConflictError(
          `ObjectSet policy ${operation.policy.policyId} changed before atomic write`
        );
      }
    }
    for (const operation of operations) {
      if (operation.kind !== "project-ontology-resource-access.replace") continue;
      const current = projectOntologyResourceAccess.get(projectResourceKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        projectId: operation.projectId,
        resourceId: `ontology-access:${operation.policy.resourceKind}:${operation.policy.resourceId}`
      }));
      const expectationMet = operation.expectedRevision === null
        ? !current
        : current?.revision === operation.expectedRevision;
      if (!expectationMet) {
        throw new PlatformPersistenceConflictError(
          `ontology resource access policy ${operation.policy.resourceKind}/${operation.policy.resourceId} changed before atomic write`
        );
      }
    }
      for (const operation of operations) {
        if (await applyMemoryWritePrimary(context, service, operation)) continue;
        await applyMemoryWriteSecondary(context, service, operation);
      }
  };
  return {writeBatch: (operations, options) => {
    if (!operations.some(operation => ["code.repository.upsert", "code.file.upsert", "code.branch.upsert", "code.commit.upsert"].includes(operation.kind)))
      return writeBatch(operations, options);
    // Real Code mutations share their native transaction turn. Async authority
    // may run before it, but competing file/branch/commit batches cannot both
    // preflight the same head and then interleave their writes.
    const detached = structuredClone(operations);
    const result = codeMutationTail.then(() => writeBatch(detached, options));
    codeMutationTail = result.then(() => undefined, () => undefined);
    return result;
  }};
}

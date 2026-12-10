import {memorySecuredObjectRecord} from "./platform_persistence_memory_objects.test_support.js";
import { objectTypeCounts } from "../../platform/objects/index/platform_object_index_helpers.js";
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
import {
  compareMarketplaceCatalogProjectionEntries,
  marketplaceCatalogProjectionEntriesFromPublishedDraft,
  marketplaceCatalogProjectionStorageKey,
  marketplaceCatalogProjectionStorageKeyPrefix
} from "../../platform/marketplace_catalog_persistence.js";

export async function applyMemoryWritePrimary(
  context: MemoryPlatformPersistenceContext,
  service: Partial<PlatformPersistenceService>,
  operation: PlatformPersistenceWriteOperation
): Promise<boolean> {
  const {
    records, values, events, transactions,
    advisoryLockAdmission, advisoryLockMetrics, checkpoints, projectionLeases,
    foundryConfigDrafts, foundryConfigPublishedDrafts, marketplaceCatalogProjection, ontologyDefinitions, ontologyVersions,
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
  if ("expectedActiveOntologyVersionId" in operation && operation.expectedActiveOntologyVersionId) {
    const active = ontologyActiveVersions.get(memoryKey({ ...operation, id: "active" }));
    if (active?.versionId !== operation.expectedActiveOntologyVersionId) {
      throw new PlatformPersistenceConflictError("Active ontology version changed before Object Index publication");
    }
  }
  if (operation.kind === "record.upsert") {
    await service.upsertRecord?.(operation.record, operation.expected);
    if (operation.record.area === "memory" && operation.record.recordType === "long-turn-ingest-job") {
      memoryLongTurnIngestJobs.set(memoryKey({
        namespace: operation.record.namespace,
        organizationId: operation.record.organizationId,
        spaceId: operation.record.spaceId,
        id: operation.record.recordId
      }), {
        payload: operation.record.payload,
        status: String((operation.record.payload as { status?: unknown }).status ?? ""),
        createdAt: operation.record.createdAt,
        updatedAt: operation.record.updatedAt
      });
    }
  } else if (operation.kind === "value.set") {
    await service.setValue?.(operation.key, operation.payload);
  } else if (operation.kind === "aip-control.settings.upsert") {
    aipControlSettings.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: "__aip_control_settings__"
      }),
      operation.settings
    );
  } else if (operation.kind === "model-resource-registry.upsert") {
    modelResourceRegistries.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: "__model_resource_registry__"
      }),
      operation.registry
    );
  } else if (operation.kind === "platform-secret.upsert") {
    platformSecrets.set(
      secretKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        ref: operation.secret.ref
      }),
      operation.secret
    );
  } else if (operation.kind === "platform-secret.delete") {
    const key = secretKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      ref: operation.ref
    });
    if (!platformSecrets.delete(key)) throw new Error(`platform secret was not found: ${operation.ref}`);
  } else if (operation.kind === "event.append") {
    await service.appendEvent?.(operation.event);
  } else if (operation.kind === "transaction.append") {
    await service.appendTransaction?.(operation.transaction);
  } else if (operation.kind === "projection-checkpoint.set") {
    await service.setProjectionCheckpoint?.(operation.checkpoint);
  } else if (operation.kind === "foundry-config.draft.upsert") {
    const key = foundryConfigKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      id: operation.draft.draftId
    });
    const existing = foundryConfigDrafts.get(key);
    if (
      operation.expected &&
      (!existing ||
        (operation.expected.updatedAt && existing.updatedAt !== operation.expected.updatedAt) ||
        (operation.expected.status && existing.status !== operation.expected.status))
    ) {
      throw new PlatformPersistenceConflictError();
    }
    foundryConfigDrafts.set(key, operation.draft);
    appendFoundryConfigTransaction(operation, {
      transactionType: operation.expected ? "UPDATE" : "APPEND",
      subjectId: operation.draft.draftId,
      payload: {
        operationKind: operation.kind,
        draft: operation.draft
      },
      createdAt: operation.draft.updatedAt,
      createdBy: operation.draft.publishedBy ?? operation.draft.createdBy
    });
  } else if (operation.kind === "foundry-config.published-draft.upsert") {
    const projectionPrefix = marketplaceCatalogProjectionStorageKeyPrefix(operation.namespace, operation);
    for (const [key, entry] of marketplaceCatalogProjection.entries()) {
      if (key.startsWith(projectionPrefix) && entry.sourceRecordId === operation.recordId) {
        marketplaceCatalogProjection.delete(key);
      }
    }
    for (const entry of marketplaceCatalogProjectionEntriesFromPublishedDraft(operation.draft, operation.recordId)) {
      const key = marketplaceCatalogProjectionStorageKey(operation.namespace, entry, operation);
      const existing = marketplaceCatalogProjection.get(key);
      if (
        !existing
        || existing.sourceRecordId === entry.sourceRecordId
        || compareMarketplaceCatalogProjectionEntries(entry, existing) > 0
      ) {
        marketplaceCatalogProjection.set(key, entry);
      }
    }
    foundryConfigPublishedDrafts.set(
      foundryConfigKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.recordId
      }),
      operation.draft
    );
    appendFoundryConfigTransaction(operation, {
      transactionType: "SNAPSHOT",
      subjectId: operation.draft.draftId,
      payload: {
        operationKind: operation.kind,
        recordId: operation.recordId,
        draft: operation.draft,
        ...(operation.ontologyProjectionWritten ? { ontologyProjectionWritten: true } : {})
      },
      createdAt: operation.draft.publishedAt ?? operation.updatedAt,
      createdBy: operation.draft.publishedBy ?? operation.draft.createdBy
    });
  } else if (operation.kind === "foundry-config.workspace.set") {
    foundryConfigWorkspace.set(
      foundryConfigKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: "workspace"
      }),
      operation.latestPublished
    );
    appendFoundryConfigTransaction(operation, {
      transactionType: "UPDATE",
      subjectId: "workspace",
      payload: {
        operationKind: operation.kind,
        latestPublished: operation.latestPublished
      },
      createdAt: operation.updatedAt
    });
  } else if (operation.kind === "foundry-config.audit.append") {
    foundryConfigAuditEvents.push(operation);
    appendFoundryConfigTransaction(operation, {
      transactionType: "APPEND",
      subjectId: operation.draftId,
      payload: {
        operationKind: operation.kind,
        eventType: operation.eventType,
        payload: operation.payload
      },
      createdAt: operation.createdAt
    });
  } else if (operation.kind === "foundry-config.overlay-approval.upsert") {
    const key = foundryConfigKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      id: operation.approval.approvalId
    });
    if (operation.expectedStatus && foundryConfigApprovals.get(key)?.status !== operation.expectedStatus) {
      throw new PlatformPersistenceConflictError("Ontology overlay approval was already consumed or is no longer available");
    }
    foundryConfigApprovals.set(key, operation.approval);
    appendFoundryConfigTransaction(operation, {
      transactionType: operation.approval.status === "imported" ? "UPDATE" : "APPEND",
      subjectId: operation.approval.approvalId,
      payload: {
        operationKind: operation.kind,
        approval: operation.approval
      },
      createdAt: operation.approval.updatedAt,
      createdBy: operation.approval.importedBy ?? operation.approval.approvedBy
    });
  } else if (operation.kind === "ontology-definition.projections.replace") {
    replaceOntologyDefinitions(operation);
  } else if (operation.kind === "ontology-definition.projections.clear") {
    for (const [key, definition] of ontologyDefinitions.entries()) {
      if (definition.namespace === operation.namespace && definition.status === operation.status) {
        ontologyDefinitions.delete(key);
      }
    }
  } else if (operation.kind === "ontology-version.activate") {
    activateOntologyVersion(operation);
  } else if (operation.kind === "ontology-health.observations.replace") {
    replaceOntologyHealthObservations(operation);
  } else if (operation.kind === "code.build.upsert") {
    codeBuilds.set(
      codeKey({ namespace: operation.namespace, tenant: operation, id: operation.build.buildId }),
      operation.build
    );
  } else if (operation.kind === "code.proposal.upsert") {
    codeProposals.set(
      codeKey({ namespace: operation.namespace, tenant: operation, id: operation.proposal.proposalId }),
      operation.proposal
    );
  } else if (operation.kind === "code.repository.upsert") {
    const current = codeRepositories.get(codeKey({ namespace: operation.namespace, tenant: operation, id: operation.repository.repoId }));
    if (operation.expected && ("absent" in operation.expected
      ? current !== undefined
      : !isDeepStrictEqual(current, operation.expected.payload))) {
      throw Object.assign(new Error("Repository changed during the native mutation; reload before retrying"), {status: 409});
    }
    codeRepositories.set(
      codeKey({ namespace: operation.namespace, tenant: operation, id: operation.repository.repoId }),
      operation.repository
    );
  } else if (operation.kind === "code.branch.upsert") {
    codeBranches.set(
      codeScopedKey({ namespace: operation.namespace, repoId: operation.branch.repoId, tenant: operation, id: operation.branch.name }),
      operation.branch
    );
  } else if (operation.kind === "code.file.upsert") {
    codeFiles.set(
      codeFileKey({
        namespace: operation.namespace,
        repoId: operation.file.repoId,
        path: operation.file.path,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId
      }),
      operation.file
    );
  } else if (operation.kind === "code.commit.upsert") {
    codeCommits.set(
      codeScopedKey({ namespace: operation.namespace, repoId: operation.repoId, tenant: operation, id: operation.commit.hash }),
      { ...operation.commit, repoId: operation.repoId }
    );
  } else if (operation.kind === "data-connection.connector-agent.upsert") {
    connectorAgents.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.agent.agentId
      }),
      operation.agent
    );
  } else if (operation.kind === "project.upsert") {
    projects.set(
      projectKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.project.projectId
      }),
      operation.project
    );
  } else if (operation.kind === "project-ontology-resource-access.replace") {
    const key = projectResourceKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      projectId: operation.projectId,
      resourceId: `ontology-access:${operation.policy.resourceKind}:${operation.policy.resourceId}`
    });
    const existing = projectOntologyResourceAccess.get(key);
    projectOntologyResourceAccess.set(key, {
      policy: operation.policy,
      revision: (existing?.revision ?? 0) + 1,
      updatedAt: operation.updatedAt,
      updatedBy: operation.updatedBy
    });
  } else if (operation.kind === "project-resource.upsert") {
    projectResources.set(
      projectResourceKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        projectId: operation.resource.projectId,
        resourceId: operation.resource.resourceId
      }),
      operation.resource
    );
  } else if (operation.kind === "project-resource.delete") {
    const resourceKey = projectResourceKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      projectId: operation.projectId,
      resourceId: operation.resourceId
    });
    const fileKey = projectResourceFileCollectionKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      projectId: operation.projectId,
      resourceId: operation.resourceId
    });
    projectResources.delete(resourceKey);
    projectResourceFiles.delete(fileKey);
    projectResourceFileTransactions.delete(fileKey);
    projectResourceFileBranches.delete(fileKey);
    for (const transactionViewKey of [...projectResourceFileTransactionViews.keys()]) {
      if (transactionViewKey.startsWith(`${fileKey}\0`)) {
        projectResourceFileTransactionViews.delete(transactionViewKey);
      }
    }
  } else if (operation.kind === "object-set.upsert") {
    objectSets.set(
      objectKey({ namespace: operation.namespace, tenant: operation, id: operation.objectSet.objectSetId }),
      operation.objectSet
    );
    replaceMemoryObjectSetMembers(objectSetMembers, {
      namespace: operation.namespace,
      tenant: operation,
      collectionKind: "object_set",
      objectSetId: operation.objectSet.objectSetId,
      objectTypeId: operation.objectSet.objectTypeId,
      objectIds: operation.objectSet.objectIds
    });
  } else if (operation.kind === "saved-object-set.upsert") {
    savedObjectSets.set(
      objectKey({ namespace: operation.namespace, tenant: operation, id: operation.objectSet.objectSetId }),
      operation.objectSet
    );
    replaceMemoryObjectSetMembers(objectSetMembers, {
      namespace: operation.namespace,
      tenant: operation,
      collectionKind: "saved_object_set",
      objectSetId: operation.objectSet.objectSetId,
      objectTypeId: operation.objectSet.objectTypeId,
      objectIds: operation.objectSet.objectIds
    });
  } else if (operation.kind === "saved-object-set.delete") {
    const key = objectKey({ namespace: operation.namespace, tenant: operation, id: operation.objectSetId });
    const existing = savedObjectSets.get(key);
    if (!existing || existing.membershipVersion !== operation.expectedMembershipVersion
      || (operation.expectedRecord && !isDeepStrictEqual(existing, operation.expectedRecord))) {
      throw new PlatformPersistenceConflictError("Saved ObjectSet changed or no longer exists. Refresh before deleting.");
    }
    if (operation.expectedSourceRecords?.some(source => !isDeepStrictEqual(source, savedObjectSets.get(objectKey({
      namespace: operation.namespace, tenant: operation, id: source.objectSetId
    }))))) {
      throw new PlatformPersistenceConflictError("A source ObjectSet changed. Refresh before deleting.");
    }
    const latest = objectIndexSnapshots.get(objectKey({ namespace: operation.namespace, tenant: operation, id: "latest" }));
    const indexChanged = operation.expectedIndexSnapshotId !== undefined && operation.expectedIndexSnapshotId !== (latest?.snapshotId ?? null);
    const prefix = `${objectKeyPrefix(operation)}\0`;
    const dependent = Array.from(savedObjectSets.entries()).some(([candidateKey, saved]) =>
      candidateKey !== key && candidateKey.startsWith(prefix) && saved.derivation?.sourceObjectSetId === operation.objectSetId
    );
    if (indexChanged || dependent) {
      throw new PlatformPersistenceConflictError("The Object Index changed or another ObjectSet still uses this source. Refresh before deleting.");
    }
    savedObjectSets.delete(key);
    replaceMemoryObjectSetMembers(objectSetMembers, {
      namespace: operation.namespace,
      tenant: operation,
      collectionKind: "saved_object_set",
      objectSetId: operation.objectSetId,
      objectIds: []
    });
  } else if (operation.kind === "object-set-policy.upsert") {
    objectSetPolicies.set(
      objectKey({ namespace: operation.namespace, tenant: operation, id: operation.policy.policyId }),
      operation.policy
    );
  } else if (operation.kind === "object-set-members.replace-from-query") {
    const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
      operation.namespace,
      operation.query,
      indexedObjects,
      indexedLinks
    );
    const matchedRecords = Array.from(indexedObjects.entries())
      .filter(([key, record]) =>
        key.startsWith(objectKeyPrefix(operation)) &&
        (!operation.query.objectTypeId || (record.payload as PlatformObjectRecord).objectTypeId === operation.query.objectTypeId) &&
        (!operation.query.providerId || (record.payload as PlatformObjectRecord).source?.providerId === operation.query.providerId) &&
        matchesIndexedObjectQuery(record.payload as PlatformObjectRecord, operation.query.query) &&
        matchesIndexedObjectFilters(record.payload as PlatformObjectRecord, operation.query.filters) &&
        matchesFilterExpression(record.payload as PlatformObjectRecord, operation.query.filterExpression) &&
        matchesIndexedObjectScope(record.payload as PlatformObjectRecord, operation.query) &&
        Boolean(memorySecuredObjectRecord(record.payload as PlatformObjectRecord,operation.query.security))
      )
      .map(([, record]) => record)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const objectIds=matchedRecords.map(record=>(record.payload as PlatformObjectRecord).objectId);
    replaceMemoryObjectSetMembers(objectSetMembers, {
      namespace: operation.namespace,
      tenant: operation,
      collectionKind: operation.collectionKind,
      objectSetId: operation.objectSetId,
      objectTypeId: operation.query.objectTypeId,
      objectIds,
      objectTypeIds:matchedRecords.map(record=>(record.payload as PlatformObjectRecord).objectTypeId)
    });
    if (operation.collectionKind === "saved_object_set") {
      const key = objectKey({ namespace: operation.namespace, tenant: operation, id: operation.objectSetId });
      const saved = savedObjectSets.get(key);
      const latest = objectIndexSnapshots.get(objectKey({ namespace: operation.namespace, tenant: operation, id: "latest" }));
      if (saved && latest) {
        const {
          objectIdsCursor: _objectIdsCursor,
          nextObjectIdsCursor: _nextObjectIdsCursor,
          ...base
        } = saved;
        savedObjectSets.set(key, {
          ...base,
          total: objectIds.length,
          objectIdsTotal: objectIds.length,
          objectIdsTotalMode: "exact",
          objectIdsHasMore: objectIds.length > saved.objectIds.length,
          membershipVersion: platformObjectSetQueryMembershipVersion({
            snapshotId: latest.snapshotId,
            query: operation.query
          }),
          ...(saved.lineage ? { lineage: { ...saved.lineage, recordCount: objectIds.length } } : {})
        });
      }
    }
  } else if (operation.kind === "object-index.bind-ontology") {
    const latestKey = objectKey({ namespace: operation.namespace, tenant: operation, id: "latest" });
    const latest = objectIndexSnapshots.get(latestKey);
    if (!latest || latest.snapshotId !== operation.expectedLatestSnapshotId) {
      throw new Error(
        `object index ontology binding base changed: expected ${operation.expectedLatestSnapshotId}, got ${latest?.snapshotId ?? "none"}`
      );
    }
    if (latest.contentSignature !== operation.contentSignature) {
      throw new Error("object index ontology binding content signature changed");
    }
    const rebound = {
      ...latest,
      ontologyVersionId: operation.ontologyVersionId,
      ontologyBoundAt: operation.boundAt
    };
    objectIndexSnapshots.set(latestKey, rebound);
    objectIndexSnapshots.set(
      objectKey({ namespace: operation.namespace, tenant: operation, id: latest.snapshotId }),
      rebound
    );
  } else if (operation.kind === "object-index.append-historical-project") {
    appendMemoryHistoricalProjectObjectIndex(operation, {
      objectIndexSnapshots,
      objectIndexSnapshotHistory,
      objectIndexHistory
    });
  } else if (operation.kind === "object-index.replace" || operation.kind === "object-index.replace-project") {
    const replacement = operation.kind === "object-index.replace-project"
      ? memoryProjectObjectIndexReplacement(operation, {
          objectProviders,
          indexedObjects,
          indexedLinks,
          objectIndexSnapshots
        })
      : operation;
    const nextRecords = new Map(replacement.objects.map((record) => [objectRecordMapKey(record), record]));
    const nextLinks = new Map(replacement.links.map((link) => [objectLinkMapKey(link), link]));
    const snapshot = operation.kind === "object-index.replace" ? {
      ...replacement.snapshot,
      totalObjects: nextRecords.size,
      totalLinks: nextLinks.size,
      objectTypes: objectTypeCounts(nextRecords.values())
    } : replacement.snapshot;
    const historyPrefix = objectKeyPrefix(replacement);
    const snapshotHistoryKey = objectKey({
      namespace: replacement.namespace,
      tenant: replacement,
      id: "history"
    });
    objectIndexSnapshotHistory.set(snapshotHistoryKey, [
      snapshot,
      ...(objectIndexSnapshotHistory.get(snapshotHistoryKey) ?? [])
        .filter((prior) => prior.snapshotId !== snapshot.snapshotId)
    ]);
    const historyObjectIds = new Set([
      ...nextRecords.keys(),
      ...Array.from(objectIndexHistory.keys())
        .filter((key) => key.startsWith(historyPrefix))
        .map((key) => key.slice(historyPrefix.length + 1))
    ]);
    for (const objectKeyId of historyObjectIds) {
      const key = objectKey({ namespace: replacement.namespace, tenant: replacement, id: objectKeyId });
      const prior = objectIndexHistory.get(key) ?? [];
      objectIndexHistory.set(key, [
        {
          snapshot,
          record: nextRecords.get(objectKeyId) ?? null
        },
        ...prior.filter((entry) => entry.snapshot.snapshotId !== snapshot.snapshotId)
      ]);
    }
    clearObjectIndexMaps({
      namespace: replacement.namespace,
      tenant: replacement,
      objectProviders,
      indexedObjects,
      indexedLinks,
      objectIndexSnapshots
    });
    for (const provider of replacement.providers) {
      objectProviders.set(
        objectKey({ namespace: replacement.namespace, tenant: replacement, id: provider.id }),
        provider
      );
    }
    for (const [id, record] of nextRecords) {
      indexedObjects.set(
        objectKey({ namespace: replacement.namespace, tenant: replacement, id }),
        { payload: record, updatedAt: record.updatedAt ?? replacement.indexedAt }
      );
    }
    for (const [id, link] of nextLinks) {
      indexedLinks.set(
        objectKey({ namespace: replacement.namespace, tenant: replacement, id }),
        link
      );
    }
    objectIndexSnapshots.set(
      objectKey({ namespace: replacement.namespace, tenant: replacement, id: snapshot.snapshotId }),
      snapshot
    );
    objectIndexSnapshots.set(
      objectKey({ namespace: replacement.namespace, tenant: replacement, id: "latest" }),
      snapshot
    );
  } else if (operation.kind === "asset-graph.snapshot.write") {
    assetGraphSnapshots.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.snapshot.snapshotId
      }),
      operation.snapshot
    );
    assetGraphSnapshots.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: "latest"
      }),
      operation.snapshot
    );
  } else if (operation.kind === "agent-draft.upsert") {
    agentDrafts.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.draft.agentId,
        projectId: operation.draft.projectId,
        resourceId: operation.draft.resourceId,
        resourceType: operation.draft.resourceType
      }),
      operation.draft
    );
  } else if (operation.kind === "agent-draft.delete") {
    const key = experienceKey({
      namespace: operation.namespace,
      tenant: operation,
      id: operation.agentId,
      projectId: operation.projectId,
      resourceId: operation.resourceId,
      resourceType: operation.resourceType
    });
    const existing = agentDrafts.get(key);
    if (existing && operation.expectedVersion !== undefined && existing.version !== operation.expectedVersion) {
      throw new Error(`agent draft '${operation.agentId}' changed before deletion`);
    }
    if (existing) {
      agentDrafts.delete(key);
    }
    if (operation.cascadeLifecycle) {
      const owned = (value: unknown) => Boolean(value && typeof value === "object"
        && (value as { agentId?: string }).agentId === operation.agentId
        && (value as { projectId?: string }).projectId === operation.projectId
        && (value as { resourceId?: string }).resourceId === operation.resourceId);
      const jobIds = new Set<string>();
      for (const [mapKey, value] of agentJobs) {
        if (!owned(value)) continue;
        jobIds.add(value.jobId);
        agentJobs.delete(mapKey);
      }
      for (const store of [agentRuns, agentHarnessRuns, agentHarnessSuites, agentProviderUsageAlerts,
        agentRuntimeBudgetPolicies, agentRuntimeSessions, agentRuntimeSessionFiles]) {
        for (const [mapKey, value] of store) if (owned(value)) store.delete(mapKey);
      }
      for (const jobId of jobIds) agentContextCompactions.delete(memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: `context-compaction:${jobId}`
      }));
      for (const [mapKey, value] of toolResults) {
        if (value.projectId === operation.projectId && value.resourceId === operation.resourceId
          && value.resourceType === operation.resourceType) toolResults.delete(mapKey);
      }
    }
  } else if (operation.kind === "agent-run.upsert") {
    agentRuns.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.run.runId,
        projectId: operation.run.projectId,
        resourceId: operation.run.resourceId,
        resourceType: operation.run.resourceType
      }),
      operation.run
    );
  } else if (operation.kind === "agent-harness-run.upsert") {
    agentHarnessRuns.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.run.harnessRunId,
        projectId: operation.run.projectId,
        resourceId: operation.run.resourceId,
        resourceType: operation.run.resourceType
      }),
      operation.run
    );
  } else if (operation.kind === "agent-harness-suite.upsert") {
    agentHarnessSuites.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.suite.suiteId,
        projectId: operation.suite.projectId,
        resourceId: operation.suite.resourceId,
        resourceType: operation.suite.resourceType
      }),
      operation.suite
    );
  } else if (operation.kind === "agent-runtime-session-files.upsert") {
    for (const file of operation.files) {
      agentRuntimeSessionFiles.set(
        experienceKey({
          namespace: operation.namespace,
          tenant: operation,
          id: `${file.sessionId}\0${file.fileId}`,
          projectId: file.projectId,
          resourceId: file.resourceId,
          resourceType: file.resourceType
        }),
        file
      );
    }
  } else if (operation.kind === "agent-runtime-session.upsert") {
    agentRuntimeSessions.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.session.sessionId,
        projectId: operation.session.projectId,
        resourceId: operation.session.resourceId,
        resourceType: operation.session.resourceType
      }),
      operation.session
    );
  } else if (operation.kind === "agent-job.upsert") {
    agentJobs.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.job.jobId,
        projectId: operation.job.projectId,
        resourceId: operation.job.resourceId,
        resourceType: operation.job.resourceType
      }),
      operation.job
    );
  } else {
    return false;
  }
  return true;
}

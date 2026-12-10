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
import { mergeSourceMirrorCheckpointFromRun } from "./platform_source_mirror_checkpoint_state.js";

export async function applyMemoryWriteSecondary(
  context: MemoryPlatformPersistenceContext,
  service: Partial<PlatformPersistenceService>,
  operation: PlatformPersistenceWriteOperation
): Promise<boolean> {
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
    scenarioRuns, simulationScenarios, aipControlSettings, sqlStudioStates,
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
  if (operation.kind === "agent-provider-usage-alert.upsert") {
    agentProviderUsageAlerts.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.alert.alertId,
        projectId: operation.alert.projectId,
        resourceId: operation.alert.resourceId,
        resourceType: operation.alert.resourceType
      }),
      operation.alert
    );
  } else if (operation.kind === "agent-runtime-budget-policy.upsert") {
    agentRuntimeBudgetPolicies.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.policy.agentId,
        projectId: operation.policy.projectId,
        resourceId: operation.policy.resourceId,
        resourceType: operation.policy.resourceType
      }),
      operation.policy
    );
  } else if (operation.kind === "logic-draft.upsert") {
    const key = logicDraftKey({namespace: operation.namespace, organizationId: operation.organizationId, spaceId: operation.spaceId, draftId: operation.draft.draftId});
    const current = logicDrafts.get(key);
    if (operation.expectedDraft !== undefined && (operation.expectedDraft === null ? current !== undefined : !current || !isDeepStrictEqual(current, operation.expectedDraft)))
      throw new PlatformPersistenceConflictError("Logic draft changed before atomic write");
    logicDrafts.set(
      logicDraftKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        draftId: operation.draft.draftId
      }),
      structuredClone(operation.draft)
    );
  } else if (operation.kind === "logic-function-version.publish") {
    const key = logicFunctionVersionKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      functionId: operation.version.functionId,
      version: operation.version.version
    });
    const existing = logicFunctionVersions.get(key);
    if (existing && !isDeepStrictEqual(
      { ...existing, runtimeConfiguration: undefined },
      { ...operation.version, runtimeConfiguration: undefined }
    )) {
      throw new Error(`logic function version is immutable: ${operation.version.functionId}@${operation.version.version}`);
    }
    logicFunctionVersions.set(key, existing
      ? { ...operation.version, runtimeConfiguration: existing.runtimeConfiguration }
      : operation.version);
  } else if (operation.kind === "logic-function-version-configuration.upsert") {
    const key = logicFunctionVersionKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      functionId: operation.functionId,
      version: operation.version
    });
    const existing = logicFunctionVersions.get(key);
    if (!existing) {
      throw new Error(`logic function version not found: ${operation.functionId}@${operation.version}`);
    }
    logicFunctionVersions.set(key, {
      ...existing,
      runtimeConfiguration: operation.runtimeConfiguration
    });
  } else if (operation.kind === "logic-function-monitor.upsert") {
    logicFunctionMonitors.set(
      logicNamedKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.monitor.monitorId
      }),
      operation.monitor
    );
  } else if (operation.kind === "logic-function-monitoring-alert.upsert") {
    logicFunctionMonitoringAlerts.set(
      logicNamedKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.alert.alertId
      }),
      operation.alert
    );
    if (operation.event) {
      logicFunctionMonitoringAlertEvents.set(
        logicNamedKey({
          namespace: operation.namespace,
          organizationId: operation.organizationId,
          spaceId: operation.spaceId,
          id: operation.event.eventId
        }),
        operation.event
      );
    }
  } else if (operation.kind === "logic-function-alert-subscription.upsert") {
    logicFunctionAlertSubscriptions.set(
      logicNamedKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.subscription.subscriptionId
      }),
      operation.subscription
    );
  } else if (operation.kind === "logic-function-alert-notification.upsert") {
    logicFunctionAlertNotifications.set(
      logicNamedKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.notification.notificationId
      }),
      operation.notification
    );
  } else if (operation.kind === "logic-run.upsert") {
    logicRuns.set(
      logicRunKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        runId: operation.run.runId
      }),
      operation.run
    );
  } else if (operation.kind === "logic-eval-run.upsert") {
    logicEvalRuns.set(
      logicEvalRunKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        evalRunId: operation.evalRun.evalRunId
      }),
      operation.evalRun
    );
  } else if (operation.kind === "logic-eval-comparison.upsert") {
    logicEvalComparisons.set(
      logicEvalComparisonKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        comparisonId: operation.comparison.comparisonId
      }),
      operation.comparison
    );
  } else if (operation.kind === "workflow-lineage.settings.upsert") {
    workflowLineageSettings.set(
      workflowLineageKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        runtimeId: operation.settings.runtimeId
      }),
      operation.settings
    );
  } else if (operation.kind === "workflow-lineage.relationships.upsert") {
    workflowLineageSnapshots.set(
      workflowLineageKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        runtimeId: operation.snapshot.runtimeId
      }),
      operation.snapshot
    );
  } else if (operation.kind === "workflow-lineage.relationship-state.upsert") {
    workflowLineageRelationships.set(
      workflowLineageRelationshipKey({
        namespace: operation.namespace,
        organizationId: operation.state.organizationId,
        spaceId: operation.state.spaceId,
        runtimeId: operation.state.runtimeId,
        relationshipId: operation.state.relationshipId
      }),
      operation.state
    );
  } else if (operation.kind === "workflow-lineage.removed-edge-state.upsert") {
    workflowLineageRemovedEdges.set(
      workflowLineageRemovedEdgeKey({
        namespace: operation.namespace,
        organizationId: operation.state.organizationId,
        spaceId: operation.state.spaceId,
        runtimeId: operation.state.runtimeId,
        edgeId: operation.state.edgeId
      }),
      operation.state
    );
  } else if (operation.kind === "data-connection.operation.upsert") {
    dataConnectionOperations.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.operation.operationId
      }),
      operation.operation
    );
  } else if (operation.kind === "data-connection.sync-run.upsert") {
    dataConnectionSyncRuns.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.run.runId
      }),
      operation.run
    );
  } else if (operation.kind === "data-connection.sync-snapshot.upsert") {
    dataConnectionSyncSnapshots.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.snapshot.snapshotId
      }),
      operation.snapshot
    );
  } else if (operation.kind === "data-connection.sync-schedule.upsert") {
    dataConnectionSyncSchedules.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.schedule.scheduleId
      }),
      operation.schedule
    );
  } else if (operation.kind === "data-connection.sync-schedule.delete") {
    dataConnectionSyncSchedules.delete(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.scheduleId
      })
    );
  } else if (operation.kind === "data-connection.source-mirror.upsert") {
    dataConnectionSourceMirrors.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.mirror.mirrorId
      }),
      operation.mirror
    );
  } else if (operation.kind === "data-connection.source-mirror-run.upsert") {
    dataConnectionSourceMirrorRuns.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.run.runId
      }),
      operation.run
    );
  } else if (operation.kind === "data-connection.source-mirror-checkpoint.upsert") {
    const checkpointKey = dataConnectionAuditKey({ ...operation, id: operation.checkpoint.checkpointId });
    const current = dataConnectionSourceMirrorCheckpoints.get(checkpointKey);
    if (operation.expectedCheckpoint && !isDeepStrictEqual(current, operation.expectedCheckpoint)) {
      throw new PlatformPersistenceConflictError("Data Connection source mirror checkpoint changed before write");
    }
    const checkpoint = operation.checkpoint;
    dataConnectionSourceMirrorCheckpoints.set(checkpointKey, operation.fromRun && current
      ? mergeSourceMirrorCheckpointFromRun(current, checkpoint)
      : checkpoint);
    if (checkpoint.status === "ready" && checkpoint.lastSuccessfulRunId) {
      const tenantPrefix = dataConnectionAuditKeyPrefix(operation);
      for (const [key, review] of dataConnectionMirrorSchemaReviews.entries()) {
        if (!key.startsWith(tenantPrefix)) continue;
        if (review.status !== "pending" || review.runId === checkpoint.lastSuccessfulRunId) continue;
        if (review.mirrorId !== checkpoint.mirrorId || review.sourceId !== checkpoint.sourceId) continue;
        if ((review.projectId ?? null) !== (checkpoint.projectId ?? null)) continue;
        if ((review.resourceId ?? null) !== (checkpoint.resourceId ?? null)) continue;
        if ((review.resourceType ?? null) !== (checkpoint.resourceType ?? null)) continue;
        if ((review.targetDatasetId ?? null) !== (checkpoint.targetDatasetId ?? null)) continue;
        if ((review.targetObjectTypeId ?? null) !== (checkpoint.targetObjectTypeId ?? null)) continue;
        dataConnectionMirrorSchemaReviews.set(key, {
          ...review,
          status: "superseded",
          decidedAt: checkpoint.updatedAt,
          decidedBy: "source-mirror-checkpoint",
          decisionReason: "Superseded by a newer successful mirror checkpoint generation."
        });
      }
    }
  } else if (operation.kind === "data-connection.source-mirror-alert.upsert") {
    dataConnectionSourceMirrorAlerts.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.alert.alertId
      }),
      operation.alert
    );
    if (operation.event) {
      dataConnectionSourceMirrorAlertEvents.set(
        dataConnectionAuditKey({
          namespace: operation.namespace,
          organizationId: operation.organizationId,
          spaceId: operation.spaceId,
          id: operation.event.eventId
        }),
        operation.event
      );
    }
  } else if (operation.kind === "data-connection.source-mirror-alert-subscription.upsert") {
    dataConnectionSourceMirrorAlertSubscriptions.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.subscription.subscriptionId
      }),
      operation.subscription
    );
  } else if (operation.kind === "data-connection.source-mirror-alert-notification.upsert") {
    dataConnectionSourceMirrorAlertNotifications.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.notification.notificationId
      }),
      operation.notification
    );
  } else if (operation.kind === "data-connection.mirror-schema-snapshot.upsert") {
    dataConnectionMirrorSchemaSnapshots.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.snapshot.snapshotId
      }),
      operation.snapshot
    );
  } else if (operation.kind === "data-connection.mirror-schema-review.upsert") {
    dataConnectionMirrorSchemaReviews.set(
      dataConnectionAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.review.reviewId
      }),
      operation.review
    );
  } else if (operation.kind === "data-connection.writeback-proposal.upsert") {
    const key = dataConnectionAuditKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      id: operation.proposal.proposalId
    });
    const dispatch = dataConnectionWriteBackProposals.get(key)?.executionDispatch;
    const expectedId = operation.expectedExecutionDispatchId;
    const canWrite = expectedId === undefined
      ? dispatch == null
      : dispatch?.state === "dispatching" && dispatch.dispatchId === expectedId;
    if (!canWrite) throw new PlatformPersistenceConflictError("Data Connection writeback proposal execution dispatch changed before write");
    dataConnectionWriteBackProposals.set(key, operation.proposal);
  } else if (operation.kind === "governed-write.proposal.upsert") {
    writeProposals.set(memoryKey({
      namespace: operation.namespace,
      organizationId: operation.proposal.organizationId,
      spaceId: operation.proposal.spaceId,
      id: operation.proposal.proposalId
    }), operation.proposal);
    governedWriteEvents.push(operation.event);
  } else if (operation.kind === "governed-write.execution-outbox.upsert") {
    writeExecutionOutbox.set(memoryKey({
      namespace: operation.namespace,
      organizationId: operation.outbox.organizationId,
      spaceId: operation.outbox.spaceId,
      id: operation.outbox.outboxId
    }), operation.outbox);
    governedWriteEvents.push(operation.event);
  } else if (operation.kind === "tool-result.upsert") {
    toolResults.set(
      coreAuditKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.result.resultId
      }),
      operation.result
    );
  } else if (operation.kind === "memory-entry.upsert") {
    memoryEntries.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.entry.memoryId
      }),
      operation.entry
    );
  } else if (operation.kind === "memory-settings.upsert") {
    memorySettings.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: "__memory_settings__"
      }),
      operation.settings
    );
  } else if (operation.kind === "memory-proposal.upsert") {
    memoryProposals.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.proposal.proposalId
      }),
      operation.proposal
    );
  } else if (operation.kind === "memory-skill.upsert") {
    memorySkills.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.skill.name
      }),
      operation.skill
    );
  } else if (operation.kind === "materialization-job.upsert") {
    if (operation.enqueueIfNeeded && operation.job.status !== "queued") {
      throw new Error("Conditional materialization admission requires a queued job");
    }
    const key = materializationJobKey({
      namespace: operation.namespace,
      jobId: operation.job.jobId,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId
    });
    const prior = materializationJobs.get(key);
    if (!operation.enqueueIfNeeded || !prior || prior.status === "failed" || prior.status === "canceled") {
      materializationJobs.set(key, operation.job);
    }
  } else if (operation.kind === "materialization-job.complete") {
    if (!completeMemoryMaterializationJob(operation.namespace, operation.job, operation)) {
      throw new PlatformMaterializationJobLeaseLostError(operation.namespace, operation.job.jobId);
    }
  } else if (operation.kind === "materialization-job.cancel-queued") {
    const key = materializationJobKey({
      namespace: operation.namespace,
      jobId: operation.job.jobId,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId
    });
    if (materializationJobs.get(key)?.status !== "queued") {
      throw new PlatformMaterializationJobStateConflictError(operation.namespace, operation.job.jobId, "queued");
    }
    materializationJobs.set(key, operation.job);
  } else if (operation.kind === "scenario-run.upsert") {
    scenarioRuns.set(
      scenarioRunKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        runId: operation.run.runId
      }),
      operation.run
    );
  } else if (operation.kind === "simulation-scenario.upsert") {
    simulationScenarios.set(
      memoryKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        id: operation.scenario.scenarioId
      }),
      structuredClone(operation.scenario)
    );
  } else if (operation.kind === "simulation-scenario.delete") {
    const key = memoryKey({
      namespace: operation.namespace,
      organizationId: operation.organizationId,
      spaceId: operation.spaceId,
      id: operation.scenarioId
    });
    const scenario = simulationScenarios.get(key);
    if (
      scenario
      && scenario.projectId === operation.projectId
      && (operation.resourceId === undefined || scenario.resourceId === operation.resourceId)
      && (operation.resourceType === undefined || scenario.resourceType === operation.resourceType)
    ) {
      simulationScenarios.delete(key);
    }
  } else if (operation.kind === "sql-studio.workspace-state.upsert") {
    sqlStudioStates.set(
      sqlStudioKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        projectId: operation.state.projectId
      }),
      operation.state
    );
  } else if (operation.kind === "sql-studio.history.append") {
    sqlStudioHistory.set(
      `${sqlStudioKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        projectId: operation.projectId
      })}\0${operation.item.id}`,
      operation.item
    );
  } else if (operation.kind === "application-workbench.upsert") {
    const key = applicationWorkbenchKey({
        namespace: operation.namespace,
        organizationId: operation.organizationId,
        spaceId: operation.spaceId,
        applicationId: operation.record.applicationId
      });
    applicationWorkbenchApps.set(key, operation.record);
    applicationWorkbenchVersions.set(key, [
      ...(applicationWorkbenchVersions.get(key) ?? []),
      structuredClone(operation.record)
    ]);
  } else if (operation.kind === "model-studio.model.upsert") {
    modelStudioModels.set(
      modelStudioKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.model.modelId
      }),
      operation.model
    );
  } else if (operation.kind === "model-studio.training-job.upsert") {
    modelStudioTrainingJobs.set(
      modelStudioKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.trainingJob.jobId
      }),
      operation.trainingJob
    );
  } else if (operation.kind === "marketplace-installation.upsert") {
    marketplaceInstallations.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.installation.installationId,
        projectId: operation.installation.projectId
      }),
      operation.installation
    );
  } else if (operation.kind === "workshop-draft.delete") {
    workshopDrafts.delete(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.draftId,
        projectId: operation.projectId,
        resourceId: operation.resourceId,
        resourceType: "runtime-workshop"
      })
    );
  } else if (operation.kind === "workshop-draft.upsert") {
    workshopDrafts.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.draft.draftId,
        projectId: operation.draft.projectId,
        resourceId: operation.draft.resourceId,
        resourceType: operation.draft.resourceType
      }),
      operation.draft
    );
  } else if (operation.kind === "workshop-published-app.upsert") {
    if (operation.expectedPublishedVersion !== undefined || operation.expectedPublishedStateSha256 !== undefined) {
      const current = workshopPublishedApps.get(experienceKey({ namespace: operation.namespace, tenant: operation, id: operation.app.draftId, projectId: operation.app.projectId, resourceId: operation.app.resourceId, resourceType: operation.app.resourceType }));
      if (operation.expectedPublishedVersion !== undefined && (current?.version ?? 0) !== operation.expectedPublishedVersion) throw new PlatformPersistenceConflictError();
      if (operation.expectedPublishedStateSha256 !== undefined && (current ? workshopPublishedStateSha256(current) : null) !== operation.expectedPublishedStateSha256) throw new PlatformPersistenceConflictError();
    }
    if (operation.expectedDraft) {
      const draft = workshopDrafts.get(experienceKey({ namespace: operation.namespace, tenant: operation, id: operation.app.draftId, projectId: operation.app.projectId, resourceId: operation.app.resourceId, resourceType: operation.app.resourceType }));
      if (!draft || draft.version !== operation.expectedDraft.version || workshopPublicationSha256(draft.payload) !== operation.expectedDraft.payloadSha256) throw new PlatformPersistenceConflictError();
    }
    workshopPublishedApps.set(
      experienceKey({
        namespace: operation.namespace,
        tenant: operation,
        id: operation.app.draftId,
        projectId: operation.app.projectId,
        resourceId: operation.app.resourceId,
        resourceType: operation.app.resourceType
      }),
      operation.app
    );
  } else if (operation.kind === "control-panel-approval.upsert") {
    const key = experienceKey({
      namespace: operation.namespace,
      tenant: operation,
      id: operation.approval.approvalId
    });
    const existing = controlPanelApprovals.get(key);
    if (
      operation.expected &&
      (!existing ||
        (operation.expected.updatedAt && existing.updatedAt !== operation.expected.updatedAt) ||
        (operation.expected.status && existing.status !== operation.expected.status))
    ) {
      throw new PlatformPersistenceConflictError();
    }
    controlPanelApprovals.set(key, operation.approval);
  } else if (operation.kind === "project-resource-files.replace" || operation.kind === "project-resource-files.stage") {
    const key = projectResourceFileCollectionKey(operation);
    const files = operation.files.map((file: PlatformProjectResourceFileBlob) => ({
      ...file,
      content: Buffer.from(file.content)
    }));
    if (operation.kind === "project-resource-files.replace") projectResourceFiles.set(key, files);
    rememberProjectResourceFileTransaction(operation, "SNAPSHOT", files);
  } else if (operation.kind === "project-resource-files.append") {
    const key = projectResourceFileCollectionKey(operation);
    const existing = projectResourceFiles.get(key) ?? [];
    const next = new Map(existing.map((file) => [file.fileId, file]));
    for (const file of operation.files) {
      next.set(file.fileId, {
        ...file,
        content: Buffer.from(file.content)
      });
    }
    const files = [...next.values()];
    projectResourceFiles.set(key, files);
    rememberProjectResourceFileTransaction(operation, "APPEND", files);
  } else if (operation.kind === "project-resource-files.compact") {
    const key = projectResourceFileCollectionKey(operation);
    const files = projectResourceFiles.get(key) ?? [];
    rememberProjectResourceFileTransaction(operation, "SNAPSHOT", files);
    const latest = projectResourceFileTransactions.get(key)?.slice(-1) ?? [];
    projectResourceFileTransactions.set(key, latest);
  } else if (operation.kind === "project-resource-files.delete") {
    const key = projectResourceFileCollectionKey(operation);
    projectResourceFiles.delete(key);
    rememberProjectResourceFileTransaction(operation, "DELETE", []);
  } else {
    return false;
  }
  return true;
}

function applyMemoryMirroredDatasetRowEvents(
  context: MemoryPlatformPersistenceContext,
  scope: { namespace: string; organizationId?: string; spaceId?: string },
  rowEvents: Iterable<DataConnectionMirroredDatasetRowEventRecord>
): void {
  const {
    dataConnectionMirroredDatasetRows,
    dataConnectionMirroredDatasetRowTombstones,
    dataConnectionMirroredDatasetRowEvents
  } = context;
  for (const event of rowEvents) {
    const persistedEvent = event.operation === "delete"
      ? (({ searchText: _searchText, ...record }) => ({ ...record, payload: {} }))(event)
      : event;
    dataConnectionMirroredDatasetRowEvents.set(
      dataConnectionAuditKey({
        namespace: scope.namespace,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        id: persistedEvent.eventId
      }),
      persistedEvent
    );
    const rowKey = dataConnectionAuditKey({
      namespace: scope.namespace,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      id: `${persistedEvent.mirrorId}:${persistedEvent.rowId}`
    });
    const existing = dataConnectionMirroredDatasetRows.get(rowKey)
      ?? dataConnectionMirroredDatasetRowTombstones.get(rowKey);
    if (
      existing
      && (
        existing.updatedAt > (persistedEvent.deletedAt ?? persistedEvent.committedAt)
        || (
          existing.updatedAt === (persistedEvent.deletedAt ?? persistedEvent.committedAt)
          && existing.latestEventId >= persistedEvent.eventId
        )
      )
    ) {
      continue;
    }
    const next = dataConnectionMirroredDatasetRowFromEvent(persistedEvent, existing);
    if (persistedEvent.operation === "delete") {
      dataConnectionMirroredDatasetRows.delete(rowKey);
      dataConnectionMirroredDatasetRowTombstones.set(rowKey, {
        ...next,
        payload: {},
        active: false,
        updatedAt: persistedEvent.deletedAt ?? persistedEvent.committedAt,
        deletedAt: persistedEvent.deletedAt ?? persistedEvent.committedAt
      });
    } else {
      dataConnectionMirroredDatasetRowTombstones.delete(rowKey);
      dataConnectionMirroredDatasetRows.set(rowKey, next);
    }
  }
}

function memoryConflict(message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 409;
  return error;
}

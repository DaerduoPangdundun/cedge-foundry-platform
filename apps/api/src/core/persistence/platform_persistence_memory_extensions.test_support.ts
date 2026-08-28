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
import {
  marketplaceCatalogProjectionEntriesFromPublishedDraft,
  MARKETPLACE_CATALOG_PROJECTION_MAX_PAGE_SIZE,
  marketplaceCatalogProjectionReadyKey,
  marketplaceCatalogProjectionStorageKey,
  marketplaceCatalogProjectionStorageKeyPrefix,
  compareMarketplaceCatalogProjectionEntries,
  type MarketplaceCatalogProjectionEntry,
  type MarketplaceCatalogProjectionPersistence
} from "../../platform/marketplace_catalog_persistence.js";
import type {
  OntologyManagerStateKey,
  OntologyManagerStateWrite
} from "../../ontology/manager/ontology_manager_persistence.js";

export function createMemoryPersistenceExtensions(context: MemoryPlatformPersistenceContext) {
  const {
    records, values, events, transactions,
    advisoryLockAdmission, advisoryLockMetrics, checkpoints, projectionLeases,
    foundryConfigDrafts, foundryConfigPublishedDrafts, marketplaceCatalogProjection,
    marketplaceCatalogProjectionReady, ontologyDefinitions, ontologyVersions,
    ontologyActiveVersions, ontologyHealthObservations, ontologyManagerStates, foundryConfigWorkspace,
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
  const subscriptionPersistence: PlatformSubscriptionPersistence = {
    getSubscription: async (namespace, userId) => subscriptions.get(subscriptionKey(namespace, userId)) ?? null,
    upsertSubscription: async (namespace, record) => {
      subscriptions.set(subscriptionKey(namespace, record.userId), record);
    },
    upsertProviderSubscriptionIfNewer: async (namespace, record) => {
      const key = subscriptionKey(namespace, record.userId);
      const existing = subscriptions.get(key);
      if (existing?.source === "manual_override") return false;
      const existingTime = Date.parse(existing?.providerEventCreatedAt ?? "");
      const incomingTime = Date.parse(record.providerEventCreatedAt ?? "");
      const shouldApply = !existing || !Number.isFinite(existingTime) || (
        Number.isFinite(incomingTime) && (
          incomingTime > existingTime ||
          (incomingTime === existingTime && existing.status !== "canceled" && record.status === "canceled")
        )
      );
      if (!shouldApply) return false;
      subscriptions.set(key, record);
      return true;
    },
    upsertCheckoutIntent: async (namespace, record) => {
      subscriptionCheckoutIntents.set(subscriptionCheckoutIntentKey(namespace, record.referenceId), record);
    }
  };
  const appendResourceManagementEvent = (
    namespace: string,
    tenant: PlatformTenantScope,
    eventType: string,
    recordId: string,
    payload: Record<string, unknown>
  ): void => {
    events.push({
      namespace,
      ...tenant,
      area: "resource-management",
      eventType,
      recordId,
      payload
    });
  };
  const resourceManagementPersistence: PlatformResourceManagementPersistence = {
    listAipUsage: async (namespace, options = {}) => listMemoryResourceManagementRecords(
      resourceManagementAipUsage,
      namespace,
      options,
      (left, right) => right.recordedAt.localeCompare(left.recordedAt) || right.usageId.localeCompare(left.usageId)
    )
      .filter((record) =>
        (!options.modelId || record.modelId === options.modelId) &&
        (!options.projectId || record.projectId === options.projectId) &&
        (!options.resourceId || record.resourceId === options.resourceId) &&
        (!options.userId || record.userId === options.userId)
      )
      .slice(0, boundedResourceManagementLimit(options.limit)),
    upsertAipUsage: async (namespace, record, options) => {
      const tenant = options.tenant ?? {};
      resourceManagementAipUsage.set(resourceManagementKey({ namespace, id: record.usageId, tenant }), record);
      appendResourceManagementEvent(namespace, tenant, "resource-management.aip-usage.recorded", record.usageId, {
        actor: options.actor,
        projectId: record.projectId,
        resourceId: record.resourceId,
        modelId: record.modelId,
        requests: record.requestCount,
        totalTokens: record.totalTokens,
        rateLimitHits: record.rateLimitHits
      });
    },
    listUsageRecords: async (namespace, options = {}) => listMemoryResourceManagementRecords(
      resourceManagementUsage,
      namespace,
      options,
      (left, right) => right.recordedAt.localeCompare(left.recordedAt) || right.usageId.localeCompare(left.usageId)
    )
      .filter((record) =>
        (!options.metric || record.metric === options.metric) &&
        (!options.projectId || record.projectId === options.projectId) &&
        (!options.resourceId || record.resourceId === options.resourceId) &&
        (!options.usageAccountId || record.usageAccountId === options.usageAccountId)
      )
      .slice(0, boundedResourceManagementLimit(options.limit)),
    upsertUsageRecord: async (namespace, record, options) => {
      const tenant = options.tenant ?? {};
      resourceManagementUsage.set(resourceManagementKey({ namespace, id: record.usageId, tenant }), record);
      appendResourceManagementEvent(namespace, tenant, "resource-management.usage.recorded", record.usageId, {
        actor: options.actor,
        usageDate: record.usageDate,
        metric: record.metric,
        quantity: record.quantity,
        unit: record.unit,
        projectId: record.projectId,
        usageAccountId: record.usageAccountId,
        resourceId: record.resourceId,
        costUsd: record.costUsd
      });
    },
    listBudgets: async (namespace, tenant = {}) => listMemoryResourceManagementRecords(
      resourceManagementBudgets,
      namespace,
      tenant,
      (left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.budgetId.localeCompare(left.budgetId)
    ),
    upsertBudget: async (namespace, record, options) => {
      const tenant = options.tenant ?? {};
      resourceManagementBudgets.set(resourceManagementKey({ namespace, id: record.budgetId, tenant }), record);
      appendResourceManagementEvent(namespace, tenant, "resource-management.budget.upserted", record.budgetId, {
        actor: options.actor,
        budgetId: record.budgetId,
        scope: record.scope,
        frequency: record.frequency,
        amount: record.amount,
        currency: record.currency,
        currentSpend: record.currentSpend,
        status: record.status
      });
    },
    listAnomalyDetectors: async (namespace, tenant = {}) => listMemoryResourceManagementRecords(
      resourceManagementAnomalyDetectors,
      namespace,
      tenant,
      (left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.detectorId.localeCompare(left.detectorId)
    ),
    upsertAnomalyDetector: async (namespace, record, options) => {
      const tenant = options.tenant ?? {};
      resourceManagementAnomalyDetectors.set(resourceManagementKey({ namespace, id: record.detectorId, tenant }), record);
      appendResourceManagementEvent(namespace, tenant, "resource-management.anomaly-detector.upserted", record.detectorId, {
        actor: options.actor,
        detectorId: record.detectorId,
        scope: record.scope,
        strategy: record.strategy,
        status: record.status,
        subscriberCount: record.subscribers.length,
        recentAnomalyCount: record.recentAnomalyCount
      });
    },
    listResourceQueues: async (namespace, tenant = {}) => listMemoryResourceManagementRecords(
      resourceManagementResourceQueues,
      namespace,
      tenant,
      (left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.queueId.localeCompare(left.queueId)
    ),
    upsertResourceQueue: async (namespace, record, options) => {
      const tenant = options.tenant ?? {};
      resourceManagementResourceQueues.set(resourceManagementKey({ namespace, id: record.queueId, tenant }), record);
      appendResourceManagementEvent(namespace, tenant, "resource-management.resource-queue.upserted", record.queueId, {
        actor: options.actor,
        queueId: record.queueId,
        type: record.type,
        limit: record.limit,
        used: record.used,
        queued: record.queued,
        projectCount: record.projectIds.length
      });
    }
  };
  const marketplaceCatalog: MarketplaceCatalogProjectionPersistence = {
    listCurrentEntries: async (namespace, options = {}) => {
      const page = await marketplaceCatalog.listCurrentEntriesPage(namespace, options);
      if (page.nextCursor) {
        throw new Error(
          "Marketplace catalog projection has more rows than the unpaged read; use listCurrentEntriesPage"
        );
      }
      return page.entries;
    },
    listCurrentEntriesPage: async (namespace, options = {}) => {
      const prefix = marketplaceCatalogProjectionStorageKeyPrefix(namespace, options);
      const kinds = new Set(options.entryKinds ?? []);
      const current = new Map<string, MarketplaceCatalogProjectionEntry>();
      for (const [key, entry] of marketplaceCatalogProjection.entries()) {
        if (!key.startsWith(prefix) || (kinds.size > 0 && !kinds.has(entry.entryKind))) continue;
        current.set(key, entry);
      }
      const limit = Math.max(1, Math.min(
        Math.floor(options.limit ?? 500),
        MARKETPLACE_CATALOG_PROJECTION_MAX_PAGE_SIZE
      ));
      const sorted = [...current.values()]
        .sort((left, right) =>
          left.entryKind.localeCompare(right.entryKind) || left.entryId.localeCompare(right.entryId)
        );
      const afterCursor = options.cursor
        ? sorted.filter((entry) =>
            entry.entryKind > options.cursor!.entryKind
            || (entry.entryKind === options.cursor!.entryKind
              && entry.entryId > options.cursor!.entryId)
          )
        : sorted;
      const entries = afterCursor.slice(0, limit);
      const lastEntry = entries.at(-1);
      return {
        entries,
        ...(afterCursor.length > limit && lastEntry
          ? { nextCursor: { entryKind: lastEntry.entryKind, entryId: lastEntry.entryId } }
          : {})
      };
    },
    projectionReady: async (namespace, tenant = {}) =>
      marketplaceCatalogProjectionReady.get(marketplaceCatalogProjectionReadyKey(namespace, tenant)) === true,
    rebuild: async (options) => {
      const { namespace, records, ...tenant } = options;
      const prefix = marketplaceCatalogProjectionStorageKeyPrefix(namespace, tenant);
      for (const key of marketplaceCatalogProjection.keys()) {
        if (key.startsWith(prefix)) marketplaceCatalogProjection.delete(key);
      }
      for (const record of records) {
        for (const entry of marketplaceCatalogProjectionEntriesFromPublishedDraft(record)) {
          const key = marketplaceCatalogProjectionStorageKey(namespace, entry, tenant);
          const existing = marketplaceCatalogProjection.get(key);
          if (!existing || compareMarketplaceCatalogProjectionEntries(entry, existing) > 0) {
            marketplaceCatalogProjection.set(key, entry);
          }
        }
      }
      marketplaceCatalogProjectionReady.set(marketplaceCatalogProjectionReadyKey(namespace, tenant), true);
    }
  };
  return {
    subscriptions: subscriptionPersistence,
    resourceManagement: resourceManagementPersistence,
    marketplaceCatalog,
    ontologyManager: {
      getState: async <T>(key: OntologyManagerStateKey): Promise<T | null> => {
        const state = ontologyManagerStates.get(ontologyManagerStateKey(key));
        return state ? structuredClone(state.payload) as T : null;
      },
      upsertState: async <T>(state: OntologyManagerStateWrite<T>): Promise<void> => {
        ontologyManagerStates.set(ontologyManagerStateKey(state), structuredClone(state) as OntologyManagerStateWrite<unknown>);
      }
    }
  };
}

function ontologyManagerStateKey(key: OntologyManagerStateKey): string {
  return [
    key.namespace,
    key.organizationId ?? "",
    key.spaceId ?? "",
    key.recordType,
    key.recordId
  ].join("\u0000");
}

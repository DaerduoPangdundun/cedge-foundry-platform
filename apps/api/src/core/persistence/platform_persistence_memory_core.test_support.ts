import { isCompactProjectFileRowEvent } from "./platform_dataset_kernel_project_file_row_event_storage.js";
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
  comparePersistenceCursorTextDescending,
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

export function createMemoryCorePersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
  const pipelineReplaySweepStages = new Map<string, {
    resources: Map<string, {
      scanStatus: "completed" | "failed";
      statuses: PipelineEventReplayGovernanceStatusRecord[];
      alerts: PipelineEventReplayGovernanceAlertEvent[];
    }>;
  }>();
  const pipelineReplayResourceKey = (projectId: string, resourceId: string) => `${projectId}\u0000${resourceId}`;
  const pipelineReplayStatusKey = (status: PipelineEventReplayGovernanceStatusRecord) =>
    `${status.projectId}\u0000${status.resourceId}\u0000${status.outputId}`;
  return {
    status: () => status,
    pipelineEventReplayGovernance: {
      beginSweep: async (runId) => {
        pipelineReplaySweepStages.set(runId, { resources: new Map() });
      },
      loadStatuses: async (records) => {
        const requested = new Set(records.map(pipelineReplayStatusKey));
        return context.pipelineEventReplayGovernanceStatuses
          .filter((item) => requested.has(pipelineReplayStatusKey(item)))
          .map((item) => ({ ...item }));
      },
      stageResourceSweep: async (record) => {
        const stage = pipelineReplaySweepStages.get(record.runId);
        if (!stage) throw new Error(`Pipeline replay sweep is not staged: ${record.runId}`);
        stage.resources.set(pipelineReplayResourceKey(record.projectId, record.resourceId), {
          scanStatus: record.scanStatus,
          statuses: record.statuses.map((item) => ({ ...item })),
          alerts: record.alerts.map((item) => ({ ...item, blockers: [...item.blockers] }))
        });
      },
      completeSweep: async (run) => {
        const stage = pipelineReplaySweepStages.get(run.runId);
        if (!stage) throw new Error(`Pipeline replay sweep is not staged: ${run.runId}`);
        const retained = context.pipelineEventReplayGovernanceStatuses.filter((status) => {
          const resource = stage.resources.get(pipelineReplayResourceKey(status.projectId, status.resourceId));
          return resource?.scanStatus === "failed";
        });
        for (const resource of stage.resources.values()) {
          if (resource.scanStatus === "completed") retained.push(...resource.statuses.map((item) => ({ ...item })));
        }
        context.pipelineEventReplayGovernanceStatuses = retained;
        const alerts = [...stage.resources.values()].flatMap((resource) => resource.alerts);
        pipelineEventReplayGovernanceAlerts.unshift(...alerts.slice().reverse());
        pipelineEventReplayGovernanceAlerts.splice(1_000);
        pipelineEventReplayGovernanceRuns.unshift(run);
        pipelineEventReplayGovernanceRuns.splice(1_000);
        pipelineReplaySweepStages.delete(run.runId);
      },
      abortSweep: async (runId) => { pipelineReplaySweepStages.delete(runId); },
      listAlerts: async (limit = 50) => pipelineEventReplayGovernanceAlerts.slice(0, limit),
      listRuns: async (limit = 20) => pipelineEventReplayGovernanceRuns.slice(0, limit)
    },
    ready: async () => undefined,
    close: async () => undefined,
    ping: async () => ({
      ok: true,
      kind: "platform_persistence_health",
      generatedAt: new Date().toISOString(),
      status
    }),
    summary: async () => ({
      ok: true,
      generatedAt: new Date().toISOString(),
      status,
      totals: {
        records: records.size + foundryConfigDrafts.size + foundryConfigPublishedDrafts.size + foundryConfigApprovals.size,
        values: values.size + foundryConfigWorkspace.size,
        events: events.length + foundryConfigAuditEvents.length,
        schemaBaselineModules: 0,
        assetGraphSnapshots: Array.from(assetGraphSnapshots.keys()).filter((key) => !key.endsWith("\0latest")).length,
        assetGraphNodes: Array.from(assetGraphSnapshots.entries())
          .filter(([key]) => !key.endsWith("\0latest"))
          .reduce((total, [, snapshot]) => total + snapshot.nodes, 0),
        assetGraphEdges: Array.from(assetGraphSnapshots.entries())
          .filter(([key]) => !key.endsWith("\0latest"))
          .reduce((total, [, snapshot]) => total + snapshot.edges, 0),
        workflowLineageRelationshipRows: workflowLineageRelationships.size,
        workflowLineageRemovedEdgeRows: workflowLineageRemovedEdges.size,
        ontologyDefinitions: ontologyDefinitions.size,
        projectResources: projectResources.size,
        logicDrafts: logicDrafts.size + logicRuns.size + logicEvalRuns.size + logicEvalComparisons.size,
        projectResourceFiles: Array.from(projectResourceFiles.values()).reduce((total, files) => total + files.length, 0),
        projectResourceFileBytes: Array.from(projectResourceFiles.values())
          .flat()
          .reduce((total, file) => total + file.content.byteLength, 0)
      },
      records: [],
      values: [],
      events: [],
      assetGraphs: Array.from(assetGraphSnapshots.entries())
        .filter(([key]) => !key.endsWith("\0latest"))
        .map(([key, snapshot]) => ({
          namespace: key.split("\0")[2] ?? "",
          runtimeId: snapshot.runtimeId,
          snapshots: 1,
          nodes: snapshot.nodes,
          edges: snapshot.edges,
          latestSnapshotId: snapshot.snapshotId,
          latestPersistedAt: snapshot.persistedAt
        })),
      workflowLineage: [],
      ontologyDefinitions: ontologyDefinitionUsageRows(),
      projectResources: [],
      logicDrafts: [],
      projectResourceFiles: [],
      schemaBaseline: [],
      advisoryLocks: advisoryLockMetrics.snapshot(advisoryLockAdmission.queueCapacity),
      connectionPool: {
        scope: "process",
        max: 0,
        total: 0,
        idle: 0,
        waiting: 0,
        connectionTimeoutMs: 0,
        configurationSource: "default"
      }
    }),
    assetGraph: {
      prepareSnapshot: (_namespace, graph) => platformAssetGraphPersistedSnapshot(graph),
      writeSnapshot: async (namespace, graph) => {
        const snapshot = platformAssetGraphPersistedSnapshot(graph);
        assetGraphSnapshots.set(memoryKey({ namespace, id: snapshot.snapshotId }), snapshot);
        assetGraphSnapshots.set(memoryKey({ namespace, id: "latest" }), snapshot);
        return snapshot;
      },
      readLatestSnapshot: async (namespace) => assetGraphSnapshots.get(memoryKey({ namespace, id: "latest" })) ?? null
    },
    projectionHealth: async () => {
      const generatedAt = new Date().toISOString();
      const projections = new Map<string, PlatformPersistenceProjectionHealthRecordInput>();
      const streamHeads = new Map<string, { latestTransactionSeq: number; latestTransactionAt?: string }>();
      const ensureProjection = (input: {
        namespace: string;
        area: string;
        projectionId: string;
        stream: string;
        organizationId?: string;
        spaceId?: string;
      }): PlatformPersistenceProjectionHealthRecordInput => {
        const record: PlatformPersistenceProjectionHealthRecordInput = {
          namespace: input.namespace,
          area: input.area,
          projectionId: input.projectionId,
          stream: input.stream,
          organizationId: input.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
          spaceId: input.spaceId ?? DEFAULT_PLATFORM_SPACE_ID
        };
        const key = projectionIdentityKey(record);
        const existing = projections.get(key);
        if (existing) return existing;
        projections.set(key, record);
        return record;
      };

      for (const checkpoint of checkpoints.values()) {
        const record = ensureProjection(checkpoint);
        record.checkpointSeq = checkpoint.checkpointSeq;
        record.checkpointUpdatedAt = checkpoint.updatedAt;
        if (checkpoint.snapshotTransactionId) record.snapshotTransactionId = checkpoint.snapshotTransactionId;
        if (checkpoint.snapshotAt) record.snapshotAt = checkpoint.snapshotAt;
      }
      for (const lease of projectionLeases.values()) {
        const record = ensureProjection(lease);
        record.lease = {
          workerId: lease.workerId,
          claimedAt: lease.claimedAt,
          leaseUntil: lease.leaseUntil,
          updatedAt: lease.updatedAt
        };
      }
      for (const transaction of transactions) {
        const key = projectionStreamKey(transaction);
        const transactionSeq = transaction.transactionSeq ?? 0;
        const existing = streamHeads.get(key);
        if (!existing || existing.latestTransactionSeq < transactionSeq) {
          streamHeads.set(key, {
            latestTransactionSeq: transactionSeq,
            latestTransactionAt: transaction.createdAt
          });
        }
      }
      for (const projection of projections.values()) {
        const head = streamHeads.get(projectionStreamKey(projection));
        if (head) {
          projection.latestTransactionSeq = head.latestTransactionSeq;
          projection.latestTransactionAt = head.latestTransactionAt;
        }
      }

      return platformPersistenceProjectionHealth({
        generatedAt,
        status,
        projections: [...projections.values()]
      });
    },
    materializations: {
      getMaterializationJob: async (namespace, jobId, tenant = {}) =>
        materializationJobs.get(materializationJobKey({ namespace, jobId, ...tenant })) ?? null,
      listMaterializationJobs: async (namespace, filters = {}) => Array.from(materializationJobs.entries())
        .filter(([key, job]) =>
          key.startsWith(materializationJobKeyPrefix({ namespace, ...filters })) &&
          matchesMaterializationJobFilters(job, filters)
        )
        .map(([, job]) => job)
        .sort(compareMaterializationJobs)
        .slice(0, boundedMaterializationJobLimit(filters.limit)),
      upsertMaterializationJob: async (namespace, job, tenant = {}) => {
        materializationJobs.set(materializationJobKey({ namespace, jobId: job.jobId, ...tenant }), job);
      },
      enqueueMaintenanceJob: async (namespace, job, tenant = {}) => {
        if (job.status !== "queued") throw new Error("Maintenance admission requires a queued job");
        const prefix = materializationJobKeyPrefix({ namespace, ...tenant });
        for (const [key, existing] of materializationJobs) {
          if (key.startsWith(prefix) && existing.kind === job.kind && existing.materializationId === job.materializationId
            && (existing.status === "queued" || existing.status === "running")) return existing;
        }
        materializationJobs.set(materializationJobKey({ namespace, jobId: job.jobId, ...tenant }), job);
        return job;
      },
      completeMaterializationJob: async (namespace, job, tenant = {}) => {
        return completeMemoryMaterializationJob(namespace, job, tenant);
      },
      renewMaterializationJobLease: async (namespace, options, tenant = {}) => {
        const key = materializationJobKey({ namespace, jobId: options.jobId, ...tenant });
        const existing = materializationJobs.get(key);
        const now = options.now ?? new Date().toISOString();
        if (
          !existing ||
          existing.status !== "running" ||
          existing.workerId !== options.workerId ||
          existing.leaseToken !== options.leaseToken ||
          !existing.leaseUntil ||
          existing.leaseUntil <= now
        ) {
          return false;
        }
        materializationJobs.set(key, {
          ...existing,
          updatedAt: now,
          leaseUntil: new Date(Date.parse(now) + boundedMaterializationLeaseMs(options.leaseMs)).toISOString()
        });
        return true;
      },
      claimNextMaterializationJob: async (namespace, options) => {
        const now = options.now ?? new Date().toISOString();
        const leaseUntil = new Date(Date.parse(now) + boundedMaterializationLeaseMs(options.leaseMs)).toISOString();
        const candidates = Array.from(materializationJobs.entries())
          .filter(([key, job]) =>
            key.startsWith(materializationJobKeyPrefix({ namespace, ...options })) &&
            matchesMaterializationJobClaim(job, options, now)
          )
          .sort((left, right) => compareMaterializationJobs(left[1], right[1]));
        const candidate = candidates[0];
        if (!candidate) return null;
        const [key, job] = candidate;
        const claimed: PlatformMaterializationJobRecord = {
          ...job,
          status: "running",
          startedAt: job.startedAt ?? now,
          updatedAt: now,
          workerId: options.workerId,
          leaseToken: `memory-materialization-lease-${now}`,
          leaseUntil,
          progress: {
            ...job.progress,
            phase: "running",
            message: `running ${job.kind} materialization`
          }
        };
        materializationJobs.set(key, claimed);
        return claimed;
      }
    },
    aipControl: {
      getSettings: async (namespace, tenant = {}) =>
        aipControlSettings.get(memoryKey({ namespace, id: "__aip_control_settings__", ...tenant })) ?? null
    },
    notepadAiAudit: {
      getProposal: async (scope, proposalId) => {
        const key = { ...scope, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_PROPOSAL_RECORD_TYPE, recordId: proposalId };
        const record = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiProposalAuditRecord> | undefined;
        return record?.payload ?? null;
      },
      insertProposal: async (scope, payload) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_PROPOSAL_RECORD_TYPE, recordId: payload.proposal.proposalId };
        if (records.has(recordKey(key))) throw new Error(`Notepad AI audit record already exists: ${key.recordId}`);
        records.set(recordKey(key), { ...key, payload, createdAt: payload.recordedAt, updatedAt: payload.recordedAt });
        events.push({ ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, eventType: "notepad-ai.proposal-recorded", recordId: key.recordId, payload: { projectId: payload.proposal.projectId, documentId: payload.proposal.documentId } });
      },
      getApplicationPreparation: async (scope, applicationId) => {
        const key = { ...scope, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE, recordId: applicationId };
        const record = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiApplicationPreparationRecord> | undefined;
        return record?.payload ?? null;
      },
      getApplication: async (scope, applicationId) => {
        const key = { ...scope, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_APPLICATION_RECORD_TYPE, recordId: applicationId };
        const record = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiApplicationAuditRecord> | undefined;
        return record?.payload ?? null;
      },
      insertApplicationPreparation: async (scope, payload) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE, recordId: payload.applicationId };
        if (records.has(recordKey(key))) throw new Error(`Notepad AI audit record already exists: ${key.recordId}`);
        records.set(recordKey(key), { ...key, payload, createdAt: payload.recordedAt, updatedAt: payload.recordedAt });
        events.push({ ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, eventType: "notepad-ai.application-prepared", recordId: key.recordId, payload: { proposalId: payload.proposalId, projectId: payload.projectId, documentId: payload.documentId } });
      },
      insertApplication: async (scope, payload) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, recordType: NOTEPAD_AI_APPLICATION_RECORD_TYPE, recordId: payload.applicationId };
        if (records.has(recordKey(key))) throw new Error(`Notepad AI audit record already exists: ${key.recordId}`);
        records.set(recordKey(key), { ...key, payload, createdAt: payload.recordedAt, updatedAt: payload.recordedAt });
        events.push({ ...scope, ...tenant, area: NOTEPAD_AI_AUDIT_AREA, eventType: "notepad-ai.application-recorded", recordId: key.recordId, payload: { proposalId: payload.proposalId, projectId: payload.projectId, documentId: payload.documentId } });
      },
      listProposals: async (scope, projectId, documentId, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_AUDIT_AREA
          && record.recordType === NOTEPAD_AI_PROPOSAL_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiProposalAuditRecord)
        .filter((record) => record.proposal.projectId === projectId && record.proposal.documentId === documentId)
        .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
        .slice(0, limit),
      listApplicationPreparations: async (scope, projectId, documentId, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_AUDIT_AREA
          && record.recordType === NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiApplicationPreparationRecord)
        .filter((record) => record.projectId === projectId && record.documentId === documentId)
        .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
        .slice(0, limit),
      listApplications: async (scope, projectId, documentId, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_AUDIT_AREA
          && record.recordType === NOTEPAD_AI_APPLICATION_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiApplicationAuditRecord)
        .filter((record) => record.projectId === projectId && record.documentId === documentId)
        .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
        .slice(0, limit)
    },
    notepadAiJobs: {
      insertJob: async (scope, job) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: job.jobId };
        if (records.has(recordKey(key))) throw new Error(`Notepad AI job already exists: ${job.jobId}`);
        records.set(recordKey(key), { ...key, payload: job, createdAt: job.requestedAt, updatedAt: job.updatedAt });
      },
      getJob: async (scope, jobId) => {
        const key = { ...scope, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: jobId };
        return (records.get(recordKey(key))?.payload as NotepadAiJobRecord | undefined) ?? null;
      },
      getDocumentJobByProposalId: async (scope, projectId, documentId, proposalId) => {
        const jobs = Array.from(records.values()).filter(record => record.namespace === scope.namespace && record.area === NOTEPAD_AI_JOB_AREA && record.recordType === NOTEPAD_AI_JOB_RECORD_TYPE && sameTenant(record, scope))
          .map(record => record.payload as NotepadAiJobRecord).filter(job => job.projectId === projectId && job.documentId === documentId && job.proposalId === proposalId);
        if (jobs.length > 1) throw new Error("Notepad AI proposal has conflicting job ownership"); return jobs[0] ?? null;
      },
      listDocumentJobs: async (scope, projectId, documentId, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_JOB_AREA
          && record.recordType === NOTEPAD_AI_JOB_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiJobRecord)
        .filter((job) => job.projectId === projectId && job.documentId === documentId)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, limit),
      claimNextJob: async (scope, options) => {
        const now = options.now ?? new Date().toISOString();
        const candidate = Array.from(records.values())
          .filter((record) => record.area === NOTEPAD_AI_JOB_AREA
            && record.recordType === NOTEPAD_AI_JOB_RECORD_TYPE
            && sameTenant(record, scope))
          .map((record) => record.payload as NotepadAiJobRecord)
          .filter((job) => !job.cancellationRequestedAt
            && job.attempt < (job.maxAttempts ?? 1)
            && (!job.nextAttemptAt || job.nextAttemptAt <= now)
            && (job.status === "queued" || (job.status === "running" && Boolean(job.leaseUntil && job.leaseUntil <= now))))
          .sort((left, right) => left.requestedAt.localeCompare(right.requestedAt) || left.jobId.localeCompare(right.jobId))[0];
        if (!candidate) return null;
        const leaseUntil = new Date(Date.parse(now) + Math.max(5_000, Math.min(options.leaseMs, 600_000))).toISOString();
        const claimed = claimNotepadAiJob(candidate, options.workerId, `notepad-ai-lease-${randomUUID()}`, now, leaseUntil);
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: claimed.jobId };
        const stored = records.get(recordKey(key));
        records.set(recordKey(key), { ...key, payload: claimed, createdAt: stored?.createdAt ?? claimed.requestedAt, updatedAt: claimed.updatedAt });
        return claimed;
      },
      renewJobLease: async (scope, options) => {
        const now = options.now ?? new Date().toISOString();
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: options.jobId };
        const current = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiJobRecord> | undefined;
        if (!current || current.payload.status !== "running" || current.payload.cancellationRequestedAt
          || current.payload.workerId !== options.workerId || current.payload.leaseToken !== options.leaseToken
          || !current.payload.leaseUntil || current.payload.leaseUntil <= now) return null;
        const renewed = {
          ...current.payload,
          leaseUntil: new Date(Date.parse(now) + Math.max(5_000, Math.min(options.leaseMs, 600_000))).toISOString()
        };
        records.set(recordKey(key), { ...current, payload: renewed });
        return renewed;
      },
      interruptExpiredJob: async (scope, job, expected) => {
        assertNotepadAiExpiredInterruption(job, expected);
        const tenant = platformTenantScope(scope);
        const key = {...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: job.jobId};
        const current = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiJobRecord> | undefined;
        if (!current || current.payload.status !== "running" || current.payload.updatedAt !== expected.updatedAt || current.payload.leaseToken !== expected.leaseToken
          || !current.payload.leaseUntil || current.payload.leaseUntil > expected.expiredAt || current.payload.projectId !== job.projectId || current.payload.documentId !== job.documentId
          || current.payload.requestedBy !== job.requestedBy || JSON.stringify(current.payload.request) !== JSON.stringify(job.request)) return false;
        records.set(recordKey(key), {...key, payload: job, createdAt: current.createdAt, updatedAt: job.updatedAt}); return true;
      },
      updateJob: async (scope, job, expected) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: job.jobId };
        const current = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiJobRecord> | undefined;
        if (!current || current.payload.updatedAt !== expected.updatedAt
          || (expected.leaseToken && current.payload.leaseToken !== expected.leaseToken)
          || (expected.leaseToken && (!current.payload.leaseUntil || current.payload.leaseUntil <= job.updatedAt))) return false;
        records.set(recordKey(key), { ...key, payload: job, createdAt: current.createdAt, updatedAt: job.updatedAt });
        return true;
      },
      completeJobWithProposal: async (scope, job, expected, proposal, beforeCommit) => {
        await beforeCommit?.();
        const tenant = platformTenantScope(scope);
        const jobKey = {
          ...scope,
          ...tenant,
          area: NOTEPAD_AI_JOB_AREA,
          recordType: NOTEPAD_AI_JOB_RECORD_TYPE,
          recordId: job.jobId
        };
        const current = records.get(recordKey(jobKey)) as PlatformPersistenceRecord<NotepadAiJobRecord> | undefined;
        if (!current || current.payload.updatedAt !== expected.updatedAt
          || current.payload.leaseToken !== expected.leaseToken
          || current.payload.status !== "running" || current.payload.cancellationRequestedAt
          || !current.payload.leaseUntil || current.payload.leaseUntil <= job.updatedAt) return false;
        const proposalKey = {
          ...scope,
          ...tenant,
          area: NOTEPAD_AI_AUDIT_AREA,
          recordType: NOTEPAD_AI_PROPOSAL_RECORD_TYPE,
          recordId: proposal.proposal.proposalId
        };
        if (records.has(recordKey(proposalKey))) {
          throw new Error(`Notepad AI audit record already exists: ${proposal.proposal.proposalId}`);
        }
        records.set(recordKey(proposalKey), {
          ...proposalKey,
          payload: proposal,
          createdAt: proposal.recordedAt,
          updatedAt: proposal.recordedAt
        });
        records.set(recordKey(jobKey), {
          ...jobKey,
          payload: job,
          createdAt: current.createdAt,
          updatedAt: job.updatedAt
        });
        events.push({
          ...scope,
          ...tenant,
          area: NOTEPAD_AI_AUDIT_AREA,
          eventType: "notepad-ai.proposal-recorded",
          recordId: proposal.proposal.proposalId,
          payload: {
            projectId: proposal.proposal.projectId,
            documentId: proposal.proposal.documentId
          }
        });
        return true;
      },
      requestCancellation: async (scope, jobId, requestedNow) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_JOB_AREA, recordType: NOTEPAD_AI_JOB_RECORD_TYPE, recordId: jobId };
        const current = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiJobRecord> | undefined;
        if (!current) return null;
        if (["succeeded", "failed", "canceled"].includes(current.payload.status)) return current.payload;
        const now = requestedNow ?? new Date().toISOString();
        let canceled: NotepadAiJobRecord;
        if (current.payload.status === "queued") {
          const { nextAttemptAt: _nextAttemptAt, ...queued } = current.payload;
          canceled = { ...queued, status: "canceled", cancellationRequestedAt: now, finishedAt: now, updatedAt: now };
        } else {
          canceled = {
            ...current.payload,
            cancellationRequestedAt: current.payload.cancellationRequestedAt ?? now,
            updatedAt: now
          };
        }
        records.set(recordKey(key), { ...key, payload: canceled, createdAt: current.createdAt, updatedAt: now });
        return canceled;
      }
    },
    notepadAiSessions: {
      createSession: async (scope, session) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_RECORD_TYPE, recordId: session.sessionId };
        if (records.has(recordKey(key))) throw new Error(`Notepad AI session already exists: ${session.sessionId}`);
        records.set(recordKey(key), { ...key, payload: session, createdAt: session.createdAt, updatedAt: session.updatedAt });
      },
      getSession: async (scope, sessionId) => {
        const key = { ...scope, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_RECORD_TYPE, recordId: sessionId };
        return (records.get(recordKey(key))?.payload as NotepadAiSessionRecord | undefined) ?? null;
      },
      listDocumentSessions: async (scope, projectId, documentId, createdBy, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_SESSION_AREA
          && record.recordType === NOTEPAD_AI_SESSION_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiSessionRecord)
        .filter((session) => session.projectId === projectId
          && session.documentId === documentId
          && session.createdBy === createdBy)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, limit),
      appendMessage: async (scope, input) => {
        const tenant = platformTenantScope(scope);
        const sessionKey = { ...scope, ...tenant, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_RECORD_TYPE, recordId: input.sessionId };
        const stored = records.get(recordKey(sessionKey)) as PlatformPersistenceRecord<NotepadAiSessionRecord> | undefined;
        if (!stored) throw new Error(`Notepad AI session not found: ${input.sessionId}`);
        if (stored.payload.status !== "active") throw new Error(`Notepad AI session is archived: ${input.sessionId}`);
        if (stored.payload.projectId !== input.projectId || stored.payload.documentId !== input.documentId) {
          throw new Error("Notepad AI session message escaped its document scope");
        }
        const message: NotepadAiSessionMessageRecord = { ...input, sequence: stored.payload.nextSequence };
        const next: NotepadAiSessionRecord = { ...stored.payload, nextSequence: stored.payload.nextSequence + 1, updatedAt: input.createdAt };
        const messageKey = {
          ...scope, ...tenant, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_MESSAGE_RECORD_TYPE,
          recordId: `${input.sessionId}:${String(message.sequence).padStart(10, "0")}`
        };
        records.set(recordKey(messageKey), { ...messageKey, payload: message, createdAt: message.createdAt, updatedAt: message.createdAt });
        records.set(recordKey(sessionKey), { ...sessionKey, payload: next, createdAt: stored.createdAt, updatedAt: next.updatedAt });
        return { session: next, message };
      },
      listMessages: async (scope, sessionId, afterSequence, limit) => Array.from(records.values())
        .filter((record) => record.area === NOTEPAD_AI_SESSION_AREA
          && record.recordType === NOTEPAD_AI_SESSION_MESSAGE_RECORD_TYPE
          && sameTenant(record, scope))
        .map((record) => record.payload as NotepadAiSessionMessageRecord)
        .filter((message) => message.sessionId === sessionId && message.sequence > afterSequence)
        .sort((left, right) => left.sequence - right.sequence)
        .slice(0, limit),
      updateSummary: async (scope, sessionId, expectedUpdatedAt, summary) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_RECORD_TYPE, recordId: sessionId };
        const stored = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiSessionRecord> | undefined;
        if (!stored || stored.payload.updatedAt !== expectedUpdatedAt) return null;
        const next: NotepadAiSessionRecord = { ...stored.payload, summary, updatedAt: summary.updatedAt };
        records.set(recordKey(key), { ...key, payload: next, createdAt: stored.createdAt, updatedAt: next.updatedAt });
        return next;
      },
      archiveSession: async (scope, sessionId, actorId, archivedAt) => {
        const tenant = platformTenantScope(scope);
        const key = { ...scope, ...tenant, area: NOTEPAD_AI_SESSION_AREA, recordType: NOTEPAD_AI_SESSION_RECORD_TYPE, recordId: sessionId };
        const stored = records.get(recordKey(key)) as PlatformPersistenceRecord<NotepadAiSessionRecord> | undefined;
        if (!stored || stored.payload.createdBy !== actorId) return null;
        const next: NotepadAiSessionRecord = { ...stored.payload, status: "archived", updatedAt: archivedAt };
        records.set(recordKey(key), { ...key, payload: next, createdAt: stored.createdAt, updatedAt: next.updatedAt });
        return next;
      }
    },
    getRecord: async <T>(key: PlatformPersistenceRecordKey) => (records.get(recordKey(key)) as PlatformPersistenceRecord<T> | undefined) ?? null,
    listRecords: async <T>(query: PlatformPersistenceRecordQuery) => {
      const cursor = decodePersistenceRecordCursor(query.cursor);
      const matched = Array.from(records.values())
        .filter((record) =>
          record.namespace === query.namespace &&
          record.area === query.area &&
          record.recordType === query.recordType &&
          sameTenant(record, query) &&
          recordMatchesPayloadTextFilters(
            query.payloadTextFilters?.length && isCompactProjectFileRowEvent(record.payload)
              ? { ...record.payload, recordId: record.recordId }
              : record.payload,
            query.payloadTextFilters
          ) &&
          (!cursor || persistenceRecordAfterCursor(record, cursor))
        )
        .sort((left, right) =>
          comparePersistenceCursorTextDescending(left.updatedAt, right.updatedAt) ||
          comparePersistenceCursorTextDescending(left.recordId, right.recordId)
        );
      const offset = cursor ? 0 : query.offset ?? 0;
      return matched
        .slice(offset, offset + (query.limit ?? 100))
        .map((record) => record as PlatformPersistenceRecord<T>);
    },
    upsertRecord: async <T>(record: PlatformPersistenceRecord<T>, expected?: PlatformPersistenceRecordWriteExpectation) => {
      const existing = records.get(recordKey(record));
      if (
        expected &&
        (!existing ||
          (expected.updatedAt && existing.updatedAt !== expected.updatedAt) ||
          (expected.payloadStatus && !recordPayloadStatusEquals(existing.payload, expected.payloadStatus)))
      ) {
        throw new PlatformPersistenceConflictError();
      }
      records.set(recordKey(record), {
        ...record,
        createdAt: record.createdAt || new Date().toISOString(),
        updatedAt: record.updatedAt || new Date().toISOString()
      });
    },
    getValue: async <T>(key: PlatformPersistenceValueKey) => (values.get(valueKey(key))?.payload as T | undefined) ?? null,
    listValues: async <T>(query: PlatformPersistenceValueQuery) => {
      const cursor = decodePersistenceValueCursor(query.cursor);
      const matched = Array.from(values.values())
        .filter((value) =>
          value.namespace === query.namespace &&
          value.area === query.area &&
          sameTenant(value, query) &&
          (!query.keyPrefix || value.key.startsWith(query.keyPrefix)) &&
          (!cursor || persistenceValueAfterCursor(value, cursor))
        )
        .sort((left, right) =>
          comparePersistenceCursorTextDescending(left.updatedAt, right.updatedAt) ||
          comparePersistenceCursorTextDescending(left.key, right.key)
        );
      const offset = cursor ? 0 : query.offset ?? 0;
      return matched
        .slice(offset, offset + (query.limit ?? 100))
        .map((value) => value as PlatformPersistenceValueRecord<T>);
    },
    setValue: async <T>(key: PlatformPersistenceValueKey, payload: T) => {
      values.set(valueKey(key), {
        ...key,
        payload,
        updatedAt: new Date().toISOString()
      });
    },
    appendEvent: async (event: PlatformPersistenceEvent) => {
      context.eventSequence += 1;
      events.push({ ...event, eventId: String(context.eventSequence), createdAt: new Date().toISOString() });
    },
    listEvents: async (query: PlatformPersistenceEventQuery): Promise<PlatformPersistenceStoredEvent[]> => {
      const eventTypes = new Set(query.eventTypes ?? []);
      const cursor = decodePersistenceEventCursor(query.cursor);
      return events
        .map((event, index) => ({
          ...event,
          eventId: event.eventId ?? `legacy-${index + 1}`,
          createdAt: event.createdAt ?? new Date(index).toISOString()
        }))
        .filter((event) =>
          event.namespace === query.namespace &&
          event.area === query.area &&
          sameTenant(event, query) &&
          (!query.recordId || event.recordId === query.recordId) &&
          (!query.createdAtFrom || event.createdAt >= query.createdAtFrom) &&
          (!query.createdAtTo || event.createdAt <= query.createdAtTo) &&
          (!eventTypes.size || eventTypes.has(event.eventType)) &&
          (!cursor || persistenceEventAfterCursor(event, cursor)) &&
          recordMatchesPayloadTextFilters(event.payload, query.payloadTextFilters)
        )
        .sort((left, right) =>
          comparePersistenceCursorTextDescending(left.createdAt, right.createdAt) ||
          comparePersistenceCursorTextDescending(left.eventId, right.eventId)
        )
        .slice(0, Math.max(1, Math.min(query.limit ?? 100, 500)));
    },
  };
}
import {assertNotepadAiExpiredInterruption} from "../../notepad_ai/jobs/platform_notepad_ai_job_model.js";

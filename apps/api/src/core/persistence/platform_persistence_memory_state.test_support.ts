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
  DataConnectionSourceMirrorAlertEventRecord, DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord, DataConnectionSourceMirrorAlertSubscriptionRecord,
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
import type { SimulationScenario } from "#shared/simulation";
import type { OntologyManagerStateWrite } from "../../ontology/manager/ontology_manager_persistence.js";
import { ontologyDefinitionScopeIdentity } from "../../ontology/storage/platform_ontology_definition_persistence.js";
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
import type { PlatformProjectOntologyResourceAccessStoredPolicy } from "../../platform/projects/resources/platform_project_resource_persistence.js";

export function createMemoryPlatformPersistenceContext() {
  const records = new Map<string, PlatformPersistenceRecord<unknown>>();
  const values = new Map<string, PlatformPersistenceValueRecord<unknown>>();
  const events: Array<PlatformPersistenceEvent & { eventId?: string; createdAt?: string }> = [];
  let eventSequence = 0;
  const transactions: PlatformPersistenceTransaction<unknown>[] = [];
  const advisoryLockAdmission = new PlatformPersistenceAdvisoryLockAdmission();
  const advisoryLockMetrics = new PlatformPersistenceAdvisoryLockMetrics();
  const checkpoints = new Map<string, PlatformPersistenceProjectionCheckpoint<unknown>>();
  const projectionLeases = new Map<string, PlatformPersistenceProjectionLease>();
  const foundryConfigDrafts = new Map<string, FoundryConfigDraftRecord>();
  const foundryConfigPublishedDrafts = new Map<string, FoundryConfigDraftRecord>();
  const marketplaceCatalogProjection = new Map<string, import("../../platform/marketplace_catalog_persistence.js").MarketplaceCatalogProjectionEntry>();
  const marketplaceCatalogProjectionReady = new Map<string, boolean>();
  const ontologyDefinitions = new Map<string, PlatformOntologyDefinitionProjection>();
  const ontologyVersions = new Map<string, PlatformOntologyVersionRecord>();
  const ontologyActiveVersions = new Map<string, OntologyActiveVersion>();
  const ontologyHealthObservations = new Map<string, OntologyHealthObservation>();
  const ontologyManagerStates = new Map<string, OntologyManagerStateWrite<unknown>>();
  const foundryConfigWorkspace = new Map<string, Record<string, unknown>>();
  const foundryConfigAuditEvents: Array<{
    namespace: string;
    organizationId?: string;
    spaceId?: string;
    eventType: string;
    draftId?: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }> = [];
  const foundryConfigApprovals = new Map<string, FoundryConfigOntologyOverlayApprovalRecord>();
  const codeBuilds = new Map<string, FoundryCodeBuildRecord>();
  const codeProposals = new Map<string, FoundryCodeProposalRecord>();
  const codeRepositories = new Map<string, CodeRepository>();
  const codeFiles = new Map<string, PostgresCodeFileRecord>();
  const codeBranches = new Map<string, PostgresCodeBranchRecord>();
  const codeCommits = new Map<string, CodeCommit & { repoId: string }>();
  const projects = new Map<string, PlatformProjectRecord>();
  const projectResources = new Map<string, PlatformProjectResourceRecord>();
  const projectOntologyResourceAccess = new Map<string, PlatformProjectOntologyResourceAccessStoredPolicy>();
  const agentDrafts = new Map<string, PlatformAgentDraftRecord>();
  const agentRuns = new Map<string, PlatformAgentRunRecord>();
  const agentHarnessRuns = new Map<string, PlatformAgentHarnessRunRecord>();
  const agentHarnessSuites = new Map<string, PlatformAgentHarnessSuiteRecord>();
  const agentJobs = new Map<string, PlatformAgentJobRecord>();
  const agentContextCompactions = new Map<string, PlatformAgentJobContextCompaction>();
  const agentJobSchedulerFairnessStates = new Map<string, { recentProjectIds: string[]; updatedAt: string }>();
  const agentProviderUsageStates = new Map<string, PlatformAgentProviderUsageState>();
  const agentProviderUsageAlerts = new Map<string, PlatformAgentProviderUsageAlertRecord>();
  const agentRuntimeBudgetPolicies = new Map<string, PlatformAgentRuntimeBudgetPolicyRecord>();
  const agentRuntimeSessions = new Map<string, PlatformAgentSessionRecord>();
  const agentRuntimeSessionFiles = new Map<string, PlatformAgentRuntimeSessionFileRecord>();
  const objectSets = new Map<string, PlatformObjectSetIndexRecord>();
  const savedObjectSets = new Map<string, PlatformSavedObjectSetRecord>();
  const objectSetMembers = new Map<string, { collectionKind: PlatformObjectSetMemberCollectionKind; objectSetId: string; objectTypeId?: string; objectId: string; ordinal: number }>();
  const objectSetPolicies = new Map<string, PlatformObjectSetPolicyDescriptor>();
  const objectProviders = new Map<string, PlatformObjectProviderRegistryResponse["providers"][number]>();
  const indexedObjects = new Map<string, { payload: unknown; updatedAt: string }>();
  const indexedLinks = new Map<string, PlatformObjectLinkRecord>();
  const objectIndexSnapshots = new Map<string, PlatformObjectIndexSnapshot>();
  const objectIndexSnapshotHistory = new Map<string, PlatformObjectIndexSnapshot[]>();
  const objectIndexHistory = new Map<string, PlatformObjectIndexHistoryEntry[]>();
  const assetGraphSnapshots = new Map<string, PlatformAssetGraphPersistedSnapshot>();
  const logicDrafts = new Map<string, LogicDraftRecord>();
  const logicFunctionVersions = new Map<string, LogicFunctionVersionRecord>();
  const logicFunctionMonitors = new Map<string, LogicFunctionMonitorRecord>();
  const logicFunctionMonitoringAlerts = new Map<string, LogicFunctionMonitoringAlertRecord>();
  const logicFunctionMonitoringAlertEvents = new Map<string, LogicFunctionMonitoringAlertEvent>();
  const logicFunctionAlertSubscriptions = new Map<string, LogicFunctionAlertSubscriptionRecord>();
  const logicFunctionAlertNotifications = new Map<string, LogicFunctionAlertNotificationRecord>();
  const logicRuns = new Map<string, LogicFunctionRunRecord>();
  const logicEvalRuns = new Map<string, LogicEvalRunRecord>();
  const logicEvalComparisons = new Map<string, LogicEvalRunComparisonRecord>();
  const workflowLineageSettings = new Map<string, PlatformWorkflowLineageSettingsRecord>();
  const workflowLineageSnapshots = new Map<string, PlatformWorkflowLineageRelationshipsSnapshot>();
  const workflowLineageRelationships = new Map<string, PlatformWorkflowLineageRelationshipState>();
  const workflowLineageRemovedEdges = new Map<string, PlatformWorkflowLineageRemovedEdgeState>();
  const connectorAgents = new Map<string, DataConnectionConnectorAgentRecord>();
  const dataConnectionOperations = new Map<string, DataConnectionOperationRecord>();
  const dataConnectionSourceAccesses = new Map<string, DataConnectionSourceAccessRecord>();
  const dataConnectionSyncRuns = new Map<string, DataConnectionSyncRunRecord>();
  const dataConnectionSyncSnapshots = new Map<string, DataConnectionSyncSnapshot>();
  const dataConnectionSyncSchedules = new Map<string, DataConnectionSyncScheduleRecord>();
  const dataConnectionSourceMirrors = new Map<string, DataConnectionSourceMirrorRecord>();
  const dataConnectionSourceMirrorRuns = new Map<string, DataConnectionSourceMirrorRunRecord>();
  const dataConnectionSourceMirrorCheckpoints = new Map<string, DataConnectionSourceMirrorCheckpointRecord>();
  const dataConnectionSourceMirrorAlerts = new Map<string, DataConnectionSourceMirrorAlertRecord>();
  const dataConnectionSourceMirrorAlertEvents = new Map<string, DataConnectionSourceMirrorAlertEventRecord>();
  const dataConnectionSourceMirrorAlertSubscriptions = new Map<string, DataConnectionSourceMirrorAlertSubscriptionRecord>();
  const dataConnectionSourceMirrorAlertNotifications = new Map<string, DataConnectionSourceMirrorAlertNotificationRecord>();
  const dataConnectionMirrorSchemaSnapshots = new Map<string, DataConnectionMirrorSchemaSnapshotRecord>();
  const dataConnectionMirrorSchemaReviews = new Map<string, DataConnectionMirrorSchemaReviewRecord>();
  const dataConnectionMirroredDatasetRows = new Map<string, DataConnectionMirroredDatasetRowRecord>();
  const dataConnectionMirroredDatasetRowTombstones = new Map<string, DataConnectionMirroredDatasetRowRecord>();
  const dataConnectionMirroredDatasetRowEvents = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
  const dataConnectionWriteBackProposals = new Map<string, DataConnectionWriteBackProposalRecord>();
  const toolResults = new Map<string, PersistedToolResultRecord>();
  const memorySettings = new Map<string, PlatformMemorySettingsRecord>();
  const memoryEntries = new Map<string, PlatformMemoryEntry>();
  const memoryProposals = new Map<string, PlatformMemoryProposalRecord>();
  const memorySkills = new Map<string, PlatformMemorySkillRecord>();
  const memoryLongTurnIngestJobs = new Map<string, { payload: unknown; status: string; createdAt: string; updatedAt: string }>();
  const scenarioRuns = new Map<string, AiScenarioRunRecord>();
  const simulationScenarios = new Map<string, SimulationScenario>();
  const aipControlSettings = new Map<string, StoredAipControlSettings>();
  const sqlStudioStates = new Map<string, SqlStudioWorkspaceStateRecord>();
  const sqlStudioHistory = new Map<string, SqlStudioHistoryItem>();
  const applicationWorkbenchApps = new Map<string, PlatformApplicationWorkbenchRecord>();
  const applicationWorkbenchVersions = new Map<string, PlatformApplicationWorkbenchRecord[]>();
  const modelStudioModels = new Map<string, ModelStudioModelRecord>();
  const modelStudioTrainingJobs = new Map<string, ModelStudioTrainingJobRecord>();
  const modelResourceRegistries = new Map<string, StoredModelResourceRegistry>();
  const platformSecrets = new Map<string, StoredPlatformSecretEnvelope>();
  const marketplaceInstallations = new Map<string, MarketplaceInstallation>();
  const workshopDrafts = new Map<string, WorkshopDraftRecord>();
  const workshopPublishedApps = new Map<string, WorkshopPublishedAppRecord>();
  const controlPanelApprovals = new Map<string, ControlPanelApprovalRecord>();
  const projectResourceFiles = new Map<string, PlatformProjectResourceFileBlob[]>();
  const projectResourceFileTransactions = new Map<string, PlatformProjectResourceFileTransactionRecord[]>();
  const projectResourceFileTransactionViews = new Map<string, PlatformProjectResourceFileBlob[]>();
  const projectResourceFileBranches = new Map<string, PlatformProjectResourceFileBranchRecord[]>();
  const writeProposals = new Map<string, WriteProposalRecord>();
  const writeExecutionOutbox = new Map<string, WriteExecutionOutboxRecord>();
  const resourceManagementAipUsage = new Map<string, ResourceManagementAipUsageRecord>();
  const resourceManagementUsage = new Map<string, ResourceManagementUsageRecord>();
  const resourceManagementBudgets = new Map<string, ResourceManagementBudgetRecord>();
  const resourceManagementAnomalyDetectors = new Map<string, ResourceManagementAnomalyDetectorRecord>();
  const resourceManagementResourceQueues = new Map<string, ResourceManagementResourceQueueRecord>();
  const governedWriteEvents: PlatformGovernedWriteAuditEvent[] = [];
  const materializationJobs = new Map<string, PlatformMaterializationJobRecord>();
  let pipelineEventReplayGovernanceStatuses: PipelineEventReplayGovernanceStatusRecord[] = [];
  const pipelineEventReplayGovernanceAlerts: PipelineEventReplayGovernanceAlertEvent[] = [];
  const pipelineEventReplayGovernanceRuns: PipelineEventReplayGovernanceSchedulerRunEvidence[] = [];
  const status: PlatformPersistenceStatus = {
    enabled: true,
    backend: "memory",
    state: "ready",
    database: "memory-test"
  };
  function upsertMemoryProjectResourceFileBranch(
    operation: {
      namespace: string;
      organizationId?: string;
      spaceId?: string;
      projectId: string;
      resourceId: string;
    },
    input: {
      branchName: string;
      transactionId?: string;
      transactionCommittedAt?: string;
      parentBranchName?: string;
      createdAt: string;
      createdBy: string;
    }
  ): PlatformProjectResourceFileBranchRecord {
    const key = projectResourceFileCollectionKey(operation);
    const existingBranches = projectResourceFileBranches.get(key) ?? [];
    const existing = existingBranches.find((branch) => branch.branchName === input.branchName);
    const branch: PlatformProjectResourceFileBranchRecord = {
      projectId: operation.projectId,
      resourceId: operation.resourceId,
      branchName: input.branchName,
      ...(input.transactionId ? { transactionId: input.transactionId } : {}),
      ...(input.transactionCommittedAt ? { transactionCommittedAt: input.transactionCommittedAt } : {}),
      ...(existing?.parentBranchName || input.parentBranchName ? { parentBranchName: existing?.parentBranchName ?? input.parentBranchName } : {}),
      createdAt: existing?.createdAt ?? input.createdAt,
      createdBy: existing?.createdBy ?? input.createdBy,
      updatedAt: input.createdAt,
      updatedBy: input.createdBy
    };
    projectResourceFileBranches.set(key, [
      ...existingBranches.filter((item) => item.branchName !== input.branchName),
      branch
    ]);
    return branch;
  }
  const rememberProjectResourceFileTransaction = (
    operation: {
      committedAt?: string;
      compactedBy?: string;
      deletedBy?: string;
      files?: PlatformProjectResourceFileBlob[];
      namespace: string;
      projectId: string;
      resourceId: string;
      transactionId?: string;
      branchName?: string;
    },
    transactionType: PlatformProjectResourceFileTransactionType,
    resolvedFiles: PlatformProjectResourceFileBlob[]
  ): void => {
    const key = projectResourceFileCollectionKey(operation);
    const transactionId = operation.transactionId ?? `memory-project-file-${transactionType.toLowerCase()}-${randomUUID()}`;
    const committedAt = operation.committedAt ?? new Date().toISOString();
    const createdBy = operation.files?.[0]?.createdBy ?? operation.compactedBy ?? operation.deletedBy ?? "system";
    const transaction: PlatformProjectResourceFileTransactionRecord = {
      projectId: operation.projectId,
      resourceId: operation.resourceId,
      transactionId,
      transactionType,
      status: "committed",
      committedAt,
      createdAt: committedAt,
      createdBy,
      fileCount: transactionType === "DELETE" ? 0 : operation.files?.length ?? resolvedFiles.length
    };
    projectResourceFileTransactions.set(key, [
      ...(projectResourceFileTransactions.get(key) ?? []).filter((item) => item.transactionId !== transactionId),
      transaction
    ]);
    projectResourceFileTransactionViews.set(
      projectResourceFileTransactionViewKey(key, transactionId),
      resolvedFiles.map((file) => ({ ...file, content: Buffer.from(file.content) }))
    );
    upsertMemoryProjectResourceFileBranch(operation, {
      branchName: operation.branchName ?? DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME,
      transactionId,
      transactionCommittedAt: committedAt,
      createdAt: committedAt,
      createdBy
    });
  };
  const appendFoundryConfigTransaction = (
    operation: { namespace: string; organizationId?: string; spaceId?: string },
    input: {
      transactionType: PlatformPersistenceTransactionType;
      subjectId?: string;
      payload: Record<string, unknown>;
      createdAt: string;
      createdBy?: string;
    }
  ): void => {
    const transaction: PlatformPersistenceTransaction<Record<string, unknown>> = {
      namespace: operation.namespace,
      area: "foundry-config",
      stream: "foundry-config",
      transactionId: `memory-foundry-config-${transactions.length + 1}`,
      transactionType: input.transactionType,
      ...(input.subjectId ? { subjectId: input.subjectId } : {}),
      payload: input.payload,
      createdAt: input.createdAt,
      ...(input.createdBy ? { createdBy: input.createdBy } : {}),
      ...(operation.organizationId ? { organizationId: operation.organizationId } : {}),
      ...(operation.spaceId ? { spaceId: operation.spaceId } : {}),
      transactionSeq: transactions.length + 1
    };
    transactions.push(transaction);
  };

  const ontologyDefinitionKey = (
    definition: PlatformOntologyDefinitionProjection
  ): string => {
    const tenant = platformTenantScope(definition);
    return JSON.stringify([
      tenant.organizationId, tenant.spaceId, definition.namespace, definition.status,
      definition.draftId, definition.publishedVersion, definition.definitionType, definition.definitionId,
      ...ontologyDefinitionScopeIdentity(definition)
    ]);
  };

  const replaceOntologyDefinitions = (operation: PlatformOntologyDefinitionReplaceOperation): void => {
    const tenant = platformTenantScope(operation);
    for (const [key, definition] of ontologyDefinitions.entries()) {
      if (
        platformTenantScope(definition).organizationId === tenant.organizationId &&
        platformTenantScope(definition).spaceId === tenant.spaceId &&
        definition.namespace === operation.namespace &&
        definition.status === operation.status &&
        definition.draftId === operation.draftId &&
        definition.publishedVersion === operation.publishedVersion
      ) {
        ontologyDefinitions.delete(key);
      }
    }
    for (const definition of operation.definitions) {
      const [projectId, resourceId, resourceType] = ontologyDefinitionScopeIdentity(definition);
      const projection: PlatformOntologyDefinitionProjection = {
        organizationId: tenant.organizationId,
        spaceId: tenant.spaceId,
        namespace: operation.namespace,
        status: operation.status,
        definitionType: definition.definitionType,
        definitionId: definition.definitionId,
        draftId: operation.draftId,
        sourceKind: operation.sourceKind,
        title: operation.title,
        publishedVersion: operation.publishedVersion,
        publishedAt: operation.publishedAt,
        updatedAt: operation.updatedAt,
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(definition.resourceName ? { resourceName: definition.resourceName } : {}),
        ...(definition.projectBinding ? { projectBinding: definition.projectBinding } : {}),
        payload: definition.payload
      };
      ontologyDefinitions.set(ontologyDefinitionKey(projection), projection);
    }
  };

  const activateOntologyVersion = (operation: PlatformOntologyVersionActivateOperation): void => {
    const activeKey = memoryKey({ ...operation, id: "active" });
    const current = ontologyActiveVersions.get(activeKey);
    if ((current?.versionId ?? undefined) !== (operation.version.parentVersionId ?? undefined)) {
      throw new Error(`ontology active version changed: expected ${operation.version.parentVersionId ?? "none"}, received ${current?.versionId ?? "none"}`);
    }
    const versionKey = memoryKey({ ...operation, id: operation.version.versionId });
    const existing = ontologyVersions.get(versionKey);
    if (existing && JSON.stringify(existing) !== JSON.stringify(operation.version)) {
      throw new Error(`immutable ontology version collision: ${operation.version.versionId}`);
    }
    ontologyVersions.set(versionKey, structuredClone(operation.version));
    ontologyActiveVersions.set(activeKey, structuredClone(operation.activation));
  };

  const replaceOntologyHealthObservations = (operation: PlatformOntologyHealthObservationsReplaceOperation): void => {
    const prefix = `${memoryKeyPrefix(operation)}\0`;
    const activeIssueIds = new Set(operation.observations.map((observation) => observation.issueId));
    const resolution = operation.resolution;
    const evaluatedAt = Date.parse(operation.evaluatedAt);
    for (const [key, observation] of ontologyHealthObservations.entries()) {
      if (!key.startsWith(prefix) || activeIssueIds.has(observation.issueId)) continue;
      if (Date.parse(observation.lastObservedAt) > evaluatedAt) continue;
      if (resolution && (!resolution.codes.includes(observation.code) || !resolution.resourceKinds.includes(observation.resourceKind))) continue;
      if (resolution?.resources && !resolution.resources.some((target) =>
        target.resourceKind === observation.resourceKind && target.resourceId === observation.resourceId
        && isDeepStrictEqual(target.resourceScope, observation.resourceScope)
        && !target.exceptCodes?.includes(observation.code))) continue;
      if (observation.status === "open" || observation.status === "acknowledged") {
        ontologyHealthObservations.set(key, {
          ...observation,
          status: "resolved",
          resolvedAt: operation.evaluatedAt
        });
      }
    }
    for (const incoming of operation.observations) {
      const key = memoryKey({ ...operation, id: incoming.issueId });
      const existing = ontologyHealthObservations.get(key);
      if (existing && Math.max(Date.parse(existing.lastObservedAt), Date.parse(existing.resolvedAt ?? existing.lastObservedAt))
        > Date.parse(incoming.lastObservedAt)) continue;
      ontologyHealthObservations.set(key, {
        ...incoming,
        ...(operation.activeVersionId ? { ontologyVersionId: operation.activeVersionId } : {}),
        firstObservedAt: existing?.firstObservedAt ?? incoming.firstObservedAt,
        occurrenceCount: (existing?.occurrenceCount ?? 0) + 1,
        status: existing?.status === "waived"
          ? "waived"
          : existing?.status === "acknowledged"
            ? "acknowledged"
            : "open",
        ...(incoming.owner ?? existing?.owner ? { owner: incoming.owner ?? existing?.owner } : {}),
        ...(incoming.remediation ?? existing?.remediation ? { remediation: incoming.remediation ?? existing?.remediation } : {})
      });
    }
  };

  const ontologyDefinitionUsageRows = () => {
    const rows = new Map<string, {
      namespace: string;
      status: string;
      definitionType: string;
      definitions: number;
      latestPublishedAt?: string;
    }>();
    for (const definition of ontologyDefinitions.values()) {
      const key = [definition.namespace, definition.status, definition.definitionType].join("::");
      const row = rows.get(key) ?? {
        namespace: definition.namespace,
        status: definition.status,
        definitionType: definition.definitionType,
        definitions: 0
      };
      row.definitions += 1;
      if (!row.latestPublishedAt || definition.publishedAt > row.latestPublishedAt) {
        row.latestPublishedAt = definition.publishedAt;
      }
      rows.set(key, row);
    }
    return [...rows.values()].sort((left, right) =>
      left.namespace.localeCompare(right.namespace) ||
      left.status.localeCompare(right.status) ||
      left.definitionType.localeCompare(right.definitionType)
    );
  };

  const completeMemoryMaterializationJob = (
    namespace: string,
    job: PlatformMaterializationJobRecord,
    tenant: PlatformTenantScope = {}
  ): boolean => {
    const key = materializationJobKey({ namespace, jobId: job.jobId, ...tenant });
    const existing = materializationJobs.get(key);
    if (
      !existing ||
      existing.status !== "running" ||
      existing.workerId !== job.workerId ||
      existing.leaseToken !== job.leaseToken ||
      !existing.leaseUntil ||
      existing.leaseUntil <= job.updatedAt
    ) {
      return false;
    }
    materializationJobs.set(key, job);
    return true;
  };
  return {
    records, values, events, eventSequence,
    transactions, advisoryLockAdmission, advisoryLockMetrics, checkpoints,
    projectionLeases, foundryConfigDrafts, foundryConfigPublishedDrafts, marketplaceCatalogProjection,
    marketplaceCatalogProjectionReady, ontologyDefinitions,
    ontologyVersions, ontologyActiveVersions, ontologyHealthObservations, ontologyManagerStates,
    foundryConfigWorkspace, foundryConfigAuditEvents, foundryConfigApprovals, codeBuilds,
    codeProposals, codeRepositories, codeFiles, codeBranches,
    codeCommits, projects, projectResources, projectOntologyResourceAccess, agentDrafts,
    agentRuns, agentHarnessRuns, agentHarnessSuites, agentJobs,
    agentContextCompactions, agentJobSchedulerFairnessStates, agentProviderUsageStates, agentProviderUsageAlerts,
    agentRuntimeBudgetPolicies, agentRuntimeSessions, agentRuntimeSessionFiles, objectSets,
    savedObjectSets, objectSetMembers, objectSetPolicies, objectProviders,
    indexedObjects, indexedLinks, objectIndexSnapshots, objectIndexSnapshotHistory,
    objectIndexHistory, assetGraphSnapshots, logicDrafts, logicFunctionVersions,
    logicFunctionMonitors, logicFunctionMonitoringAlerts, logicFunctionMonitoringAlertEvents, logicFunctionAlertSubscriptions,
    logicFunctionAlertNotifications, logicRuns, logicEvalRuns, logicEvalComparisons,
    workflowLineageSettings, workflowLineageSnapshots, workflowLineageRelationships, workflowLineageRemovedEdges,
    connectorAgents, dataConnectionOperations, dataConnectionSourceAccesses, dataConnectionSyncRuns,
    dataConnectionSyncSnapshots, dataConnectionSyncSchedules, dataConnectionSourceMirrors, dataConnectionSourceMirrorRuns,
    dataConnectionSourceMirrorCheckpoints, dataConnectionSourceMirrorAlerts, dataConnectionSourceMirrorAlertEvents,
    dataConnectionSourceMirrorAlertSubscriptions, dataConnectionSourceMirrorAlertNotifications,
    dataConnectionMirrorSchemaSnapshots, dataConnectionMirrorSchemaReviews, dataConnectionMirroredDatasetRows,
    dataConnectionMirroredDatasetRowTombstones, dataConnectionMirroredDatasetRowEvents,
    dataConnectionWriteBackProposals, toolResults,
    memorySettings, memoryEntries, memoryProposals, memorySkills,
    memoryLongTurnIngestJobs, scenarioRuns, simulationScenarios, aipControlSettings,
    sqlStudioStates, sqlStudioHistory, applicationWorkbenchApps, applicationWorkbenchVersions,
    modelStudioModels, modelStudioTrainingJobs, modelResourceRegistries, platformSecrets,
    marketplaceInstallations, workshopDrafts, workshopPublishedApps, controlPanelApprovals,
    projectResourceFiles, projectResourceFileTransactions, projectResourceFileTransactionViews, projectResourceFileBranches,
    writeProposals, writeExecutionOutbox,
    resourceManagementAipUsage, resourceManagementUsage, resourceManagementBudgets, resourceManagementAnomalyDetectors,
    resourceManagementResourceQueues, governedWriteEvents, materializationJobs, pipelineEventReplayGovernanceStatuses,
    pipelineEventReplayGovernanceAlerts, pipelineEventReplayGovernanceRuns, status, rememberProjectResourceFileTransaction,
    appendFoundryConfigTransaction, ontologyDefinitionKey, replaceOntologyDefinitions, activateOntologyVersion,
    replaceOntologyHealthObservations, ontologyDefinitionUsageRows, completeMemoryMaterializationJob, upsertMemoryProjectResourceFileBranch,
  };
}

export type MemoryPlatformPersistenceContext = ReturnType<typeof createMemoryPlatformPersistenceContext>;

import {platformObjectSpatialPointProjectionRows,platformObjectSpatialShapeProjectionRows} from "../../platform/objects/spatial/platform_object_spatial_projection.js";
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
  platformObjectSetQueryMembershipVersion,
  decodePlatformObjectIndexHistoryCursor,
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
  memoryKey,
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
  validIsoDate,
  tenantOrganizationId, tenantSpaceId,
} from "./platform_persistence_memory_helpers_objects.test_support.js";
import type { MemoryPlatformPersistenceContext } from "./platform_persistence_memory_state.test_support.js";
import { aggregatePlatformObjectRecords } from "../../platform/objects/query/platform_object_query.js";
import { authorizePlatformObjectRecord } from "../../platform/objects/access/platform_object_security.js";
import { bindObjectRecordEvidence, releaseObjectRecordEvidence } from "../../platform/objects/evidence/platform_object_record_evidence.js";
import { ONTOLOGY_OBJECT_INDEX_REBUILD_JOB_ID_PREFIX, type PlatformObjectIndexSecurityPlan } from "../../platform/objects/index/platform_object_index_persistence.js";
import { assertObjectIndexPageSnapshot, objectIndexPageRequest } from "../../platform/objects/index/platform_object_index_pagination.js";
import { assertSavedObjectSetMembershipVersion, objectSetMemberPageRequest } from "../../platform/objects/index/platform_object_set_member_pagination.js";
import { collectSavedObjectSetSourceChain } from "../../platform/objects/sets/platform_object_set_derivation_chain.js";
import { memoryMembershipMatcher } from "./platform_persistence_memory_membership.test_support.js";
import { createMemoryWriteProposalsPersistence } from "./platform_persistence_memory_write_proposals.test_support.js";

export function createMemoryObjectsPersistence(context: MemoryPlatformPersistenceContext): Partial<PlatformPersistenceService> {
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
    projectResourceFileTransactions, projectResourceFileTransactionViews, projectResourceFileBranches,
    resourceManagementAipUsage,
    resourceManagementUsage, resourceManagementBudgets, resourceManagementAnomalyDetectors, resourceManagementResourceQueues,
    materializationJobs, pipelineEventReplayGovernanceAlerts, pipelineEventReplayGovernanceRuns,
    status, rememberProjectResourceFileTransaction, appendFoundryConfigTransaction, ontologyDefinitionKey,
    replaceOntologyDefinitions, activateOntologyVersion, replaceOntologyHealthObservations, ontologyDefinitionUsageRows,
    completeMemoryMaterializationJob, upsertMemoryProjectResourceFileBranch,
  } = context;
  const membershipMatcher = (namespace: string, options: PlatformObjectIndexObjectListOptions) => {
    if (!options.savedSetMembershipExpression && !options.savedSetMembership) return () => true;
    const authorized = Array.from(indexedObjects.entries()).flatMap(([key, value]) => {
      const row = value.payload as PlatformObjectRecord;
      return key.startsWith(objectKeyPrefix({ namespace, ...options }))
        && matchesIndexedObjectScope(row, { projectId: options.projectId, scope: options.scope })
        && memorySecuredObjectRecord(row, options.security) ? [row] : [];
    });
    return memoryMembershipMatcher(authorized, options,
      id => savedObjectSets.get(objectKey({ namespace, tenant: options, id })),
      (row, query) => matchesIndexedObjectScope(row, query)
        && matchesIndexedObjectFilters(row, query.filters)
        && memoryIndexedObjectExpressionMatcher(namespace, query, indexedObjects, indexedLinks)(row, query.filterExpression));
  };
  const countObjectTypes = (namespace: string, options: PlatformObjectIndexObjectListOptions) => {
    const { expectedSnapshotId } = objectIndexPageRequest(options);
    const snapshot = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }));
    assertObjectIndexPageSnapshot(expectedSnapshotId, snapshot?.snapshotId);
    const matchesMembership = membershipMatcher(namespace, options);
    const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
      namespace, options, indexedObjects, indexedLinks
    );
    const counts = new Map<string, number>();
    for (const [key, record] of indexedObjects.entries()) {
      const payload = record.payload as PlatformObjectRecord;
      if (!key.startsWith(objectKeyPrefix({ namespace, ...options }))) continue;
      if (options.objectTypeId && payload.objectTypeId !== options.objectTypeId) continue;
      if (options.providerId && payload.source?.providerId !== options.providerId) continue;
      if (!matchesIndexedObjectQuery(payload, options.query)) continue;
      if (!matchesIndexedObjectFilters(payload, options.filters)) continue;
      if (!matchesFilterExpression(payload, options.filterExpression)) continue;
      if (!matchesIndexedObjectScope(payload, options)) continue;
      if (!matchesMembership(payload)) continue;
      const secured = memorySecuredObjectRecord(payload, options.security);
      if (!secured) continue;
      counts.set(secured.objectTypeId, (counts.get(secured.objectTypeId) ?? 0) + 1);
    }
    return { total: Array.from(counts.values()).reduce((sum, count) => sum + count, 0), objectTypes: Object.fromEntries(counts) };
  };
  return {
    objectIndex: {
      readActiveOntologyCounts: async (namespace, options) => {
        const active = ontologyActiveVersions.get(memoryKey({ namespace, ...options, id: "active" }));
        const snapshot = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }));
        const indexed = active && snapshot?.ontologyVersionId === active.versionId;
        const versionAccepted = options.expectedActiveOntologyVersionId === undefined
          || options.expectedActiveOntologyVersionId === active?.versionId;
        const job = active && !indexed ? materializationJobs.get(materializationJobKey({
          namespace, ...options, jobId: `${ONTOLOGY_OBJECT_INDEX_REBUILD_JOB_ID_PREFIX}${active.versionId}`,
        })) : undefined;
        return {
          ...(active ? { activeOntologyVersionId: active.versionId } : {}),
          ...(snapshot ? { snapshot } : {}),
          ...(indexed && versionAccepted ? { objectTypes: countObjectTypes(namespace, options).objectTypes } : {}),
          rebuildPending: job?.status === "queued" || job?.status === "running",
        };
      },
      getObjectSetTileCoverage:async(namespace,objectSetId,bindingIds,tenant,security)=>{
        if(!objectSets.has(objectKey({namespace,tenant,id:objectSetId})))return null;
        const members=Array.from(objectSetMembers.entries()).filter(([key,member])=>key.startsWith(objectSetMemberKeyPrefix({namespace,tenant,collectionKind:"object_set",objectSetId}))&&member.collectionKind==="object_set"&&member.objectSetId===objectSetId).map(([,member])=>member);
        const records=members.flatMap(member=>{const stored=indexedObjects.get(objectKey({namespace,tenant,id:`${member.objectTypeId}:${member.objectId}`}));return stored&&memorySecuredObjectRecord(stored.payload as PlatformObjectRecord,security)?[stored.payload as PlatformObjectRecord]:[];});
        // Same native geometry producer used by PostgreSQL index publication;
        // this port derives actual stored membership/current secured rows.
        const selected=new Set(bindingIds),features=[...platformObjectSpatialPointProjectionRows(records),...platformObjectSpatialShapeProjectionRows(records)].filter(row=>selected.has(row.bindingId)),spatialObjects=new Set(features.map(row=>row.objectKey)).size;
        return {objectSetMembers:members.length,indexedObjects:records.length,spatialObjects,spatialFeatures:features.length,state:members.length===0||spatialObjects===members.length?"available":spatialObjects===0?"unavailable":"partial"};
      },
      getObject: async (namespace, objectTypeId, objectId, tenant) => {
        const record = indexedObjects.get(objectKey({ namespace, tenant, id: `${objectTypeId}:${objectId}` }));
        return record
          ? memorySecuredObjectRecord(record.payload as PlatformObjectRecord, tenant.security)
          : null;
      },
      getObjects: async (namespace, refs, tenant) => {
        if (!refs.length) return [];
        const snapshotId = objectIndexSnapshots.get(objectKey({ namespace, tenant, id: "latest" }))?.snapshotId;
        assertObjectIndexPageSnapshot(tenant.expectedSnapshotId, snapshotId);
        return refs.map((ref) => indexedObjects.get(objectKey({ namespace, tenant, id: `${ref.objectTypeId}:${ref.objectId}` })))
          .filter((record): record is { payload: PlatformObjectRecord; updatedAt: string } => Boolean(record))
          .flatMap((record) => {
            const secured = memorySecuredObjectRecord(record.payload, tenant.security);
            return secured ? [secured] : [];
          });
      },
      queryObjects: async (namespace, options) => {
        const { cursor, expectedSnapshotId } = objectIndexPageRequest(options);
        const snapshotId = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }))?.snapshotId;
        assertObjectIndexPageSnapshot(expectedSnapshotId, snapshotId);
        const matchesMembership = membershipMatcher(namespace, options);
        const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
          namespace,
          options,
          indexedObjects,
          indexedLinks
        );
        const matched = Array.from(indexedObjects.entries())
          .filter(([key, record]) =>
            key.startsWith(objectKeyPrefix({ namespace, ...options })) &&
            (!options.objectTypeId || (record.payload as PlatformObjectRecord).objectTypeId === options.objectTypeId) &&
            (!options.providerId || (record.payload as PlatformObjectRecord).source?.providerId === options.providerId) &&
            matchesIndexedObjectQuery(record.payload as PlatformObjectRecord, options.query) &&
            matchesIndexedObjectFilters(record.payload as PlatformObjectRecord, options.filters) &&
            matchesFilterExpression(record.payload as PlatformObjectRecord, options.filterExpression) &&
            matchesIndexedObjectScope(record.payload as PlatformObjectRecord, options) &&
            matchesMembership(record.payload as PlatformObjectRecord) &&
            Boolean(memorySecuredObjectRecord(record.payload as PlatformObjectRecord, options.security))
          )
          .map(([, record]) => ({
            payload: memorySecuredObjectRecord(record.payload as PlatformObjectRecord, options.security)!,
            updatedAt: record.updatedAt
          }))
          .sort(compareIndexedObjectRecords);
        const cursorPage = cursor
          ? matched.filter((record) => compareIndexedObjectRecordToCursor(record, cursor) > 0)
          : matched;
        const limit = options.limit ?? 1000;
        const page = cursorPage.slice(0, limit + 1);
        const limited = page.slice(0, limit);
        const hasMore = page.length > limit;
        const last = limited[limited.length - 1];
        return {
          ...(snapshotId ? { snapshotId } : {}),
          total: options.savedSetMembershipExpression || options.savedSetMembership ? matched.length : hasMore ? limited.length + 1 : limited.length,
          totalMode: options.savedSetMembershipExpression || options.savedSetMembership ? "exact" : "lower_bound",
          hasMore,
          ...(last && hasMore && snapshotId ? {
            nextCursor: encodePlatformObjectIndexCursor({
              updatedAt: last.updatedAt,
              objectId: last.payload.objectId,
              objectTypeId: last.payload.objectTypeId,
              snapshotId,
            })
          } : {}),
          records: limited.map((record) => record.payload as PlatformObjectRecord)
        };
      },
      countObjectsByType: async (namespace, options) => countObjectTypes(namespace, options),
      aggregateObjects: async (namespace, options) => {
        const matchesMembership = membershipMatcher(namespace, options);
        const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
          namespace,
          options,
          indexedObjects,
          indexedLinks
        );
        const eligible: PlatformObjectRecord[] = [];
        for (const [key, record] of indexedObjects.entries()) {
          const payload = record.payload as PlatformObjectRecord;
          if (!key.startsWith(objectKeyPrefix({ namespace, ...options }))) continue;
          if (payload.objectTypeId !== options.objectTypeId) continue;
          if (options.providerId && payload.source?.providerId !== options.providerId) continue;
          if (!matchesIndexedObjectQuery(payload, options.query)) continue;
          if (!matchesIndexedObjectFilters(payload, options.filters)) continue;
          if (!matchesFilterExpression(payload, options.filterExpression)) continue;
          if (!matchesIndexedObjectScope(payload, options)) continue;
          if (!matchesMembership(payload)) continue;
          const secured = memorySecuredObjectRecord(payload, options.security);
          if (secured) eligible.push(secured);
        }
        const response = aggregatePlatformObjectRecords(eligible, {
          objectTypeId: options.objectTypeId,
          ...(options.projectId ? { projectId: options.projectId } : {}),
          ...(options.resourceId ? { resourceId: options.resourceId } : {}),
          ...(options.scope ? { scope: options.scope } : {}),
          ...(options.groupBy ? { groupBy: options.groupBy } : {}),
          ...(options.segmentBy ? { segmentBy: options.segmentBy } : {}),
          metric: options.metric,
          limit: options.limit
        });
        return {
          totalObjects: response.totalObjects,
          ...("value" in response ? { value: response.value } : {}),
          buckets: response.buckets
        };
      },
      queryObjectIds: async (namespace, options) => {
        const { cursor, expectedSnapshotId } = objectIndexPageRequest(options);
        const snapshotId = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }))?.snapshotId;
        assertObjectIndexPageSnapshot(expectedSnapshotId, snapshotId);
        const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
          namespace,
          options,
          indexedObjects,
          indexedLinks
        );
        const matched = Array.from(indexedObjects.entries())
          .filter(([key, record]) =>
            key.startsWith(objectKeyPrefix({ namespace, ...options })) &&
            (!options.objectTypeId || (record.payload as PlatformObjectRecord).objectTypeId === options.objectTypeId) &&
            (!options.providerId || (record.payload as PlatformObjectRecord).source?.providerId === options.providerId) &&
            matchesIndexedObjectQuery(record.payload as PlatformObjectRecord, options.query) &&
            matchesIndexedObjectFilters(record.payload as PlatformObjectRecord, options.filters) &&
            matchesFilterExpression(record.payload as PlatformObjectRecord, options.filterExpression) &&
            matchesIndexedObjectScope(record.payload as PlatformObjectRecord, options) &&
            Boolean(memorySecuredObjectRecord(record.payload as PlatformObjectRecord, options.security))
          )
          .map(([, record]) => ({
            payload: record.payload as PlatformObjectRecord,
            updatedAt: record.updatedAt
          }))
          .sort(compareIndexedObjectRecords);
        const page = cursor
          ? matched.filter((record) => compareIndexedObjectRecordToCursor(record, cursor) > 0)
          : matched;
        const limit = options.limit ?? 1000;
        const probe = page.slice(0, limit + 1);
        const limited = probe.slice(0, limit);
        const hasMore = probe.length > limit;
        const last = limited[limited.length - 1];
        return {
          ...(snapshotId ? { snapshotId } : {}),
          total: limited.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          hasMore,
          objectIds: limited.map((record) => (record.payload as PlatformObjectRecord).objectId),
          ...(last && hasMore && snapshotId ? {
            nextCursor: encodePlatformObjectIndexCursor({
              updatedAt: last.updatedAt,
              objectId: last.payload.objectId,
              objectTypeId: last.payload.objectTypeId,
              snapshotId,
            })
          } : {})
        };
      },
      listObjects: async (namespace, options) => {
        const matchesFilterExpression = memoryIndexedObjectExpressionMatcher(
          namespace,
          options,
          indexedObjects,
          indexedLinks
        );
        const matched = Array.from(indexedObjects.entries())
          .filter(([key, record]) =>
            key.startsWith(objectKeyPrefix({ namespace, ...options })) &&
            (!options.objectTypeId || (record.payload as PlatformObjectRecord).objectTypeId === options.objectTypeId) &&
            (!options.providerId || (record.payload as PlatformObjectRecord).source?.providerId === options.providerId) &&
            matchesIndexedObjectQuery(record.payload as PlatformObjectRecord, options.query) &&
            matchesIndexedObjectFilters(record.payload as PlatformObjectRecord, options.filters) &&
            matchesFilterExpression(record.payload as PlatformObjectRecord, options.filterExpression) &&
            matchesIndexedObjectScope(record.payload as PlatformObjectRecord, options) &&
            Boolean(memorySecuredObjectRecord(record.payload as PlatformObjectRecord, options.security))
          )
          .map(([, record]) => ({
            ...record,
            payload: memorySecuredObjectRecord(record.payload as PlatformObjectRecord, options.security)!
          }))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
        return matched.slice(0, options.limit ?? 1000).map((record) => record.payload as PlatformObjectRecord);
      },
      listLinks: async (namespace, options) => {
        if (!options) throw new Error("Object Index link reads require explicit server-owned security plans.");
        assertObjectIndexPageSnapshot(options.expectedSnapshotId,
          objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }))?.snapshotId);
        return Array.from(indexedLinks.entries())
        .filter(([key, link]) =>
          key.startsWith(objectKeyPrefix({ namespace, ...options })) &&
          (!options.sourceObjectTypeId || link.sourceObjectTypeId === options.sourceObjectTypeId) &&
          (!options.sourceObjectId || link.sourceObjectId === options.sourceObjectId) &&
          (!options.sourceObjectIds?.length || options.sourceObjectIds.includes(link.sourceObjectId)) &&
          (!options.targetObjectTypeId || link.targetObjectTypeId === options.targetObjectTypeId) &&
          (!options.targetObjectId || link.targetObjectId === options.targetObjectId) &&
          (!options.linkTypeId || link.linkTypeId === options.linkTypeId)
          && (!options.linkTypeIds?.length || options.linkTypeIds.includes(link.linkTypeId))
        )
        .map(([, link]) => link)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, options.limit ?? 100);
      },
      listObjectSetMembers: async (namespace, collectionKind, objectSetId, limit = 100, tenant = {}) => Array.from(objectSetMembers.entries())
        .filter(([key, member]) =>
          key.startsWith(objectSetMemberKeyPrefix({ namespace, collectionKind, objectSetId, tenant })) &&
          member.collectionKind === collectionKind &&
          member.objectSetId === objectSetId
        )
        .map(([, member]) => member)
        .sort((left, right) => left.ordinal - right.ordinal)
        .slice(0, limit),
      hasObjectSetMember: async (namespace, collectionKind, objectSetId, objectTypeId, objectId, tenant = {}) =>
        Array.from(objectSetMembers.entries()).some(([key, member]) =>
          key.startsWith(objectSetMemberKeyPrefix({ namespace, collectionKind, objectSetId, tenant })) &&
          member.collectionKind === collectionKind &&
          member.objectSetId === objectSetId &&
          member.objectTypeId === objectTypeId &&
          member.objectId === objectId
        ),
      queryObjectSetMembers: async (namespace, collectionKind, objectSetId, options = {}) => {
        const { cursor, scopeKey, expectedMembershipVersion } = objectSetMemberPageRequest(namespace, collectionKind, objectSetId, options);
        const membershipVersion = scopeKey ? savedObjectSets.get(objectKey({ namespace, tenant: options, id: objectSetId }))?.membershipVersion : undefined;
        assertSavedObjectSetMembershipVersion(expectedMembershipVersion, membershipVersion);
        const limit = options.limit ?? 100;
        const matched = Array.from(objectSetMembers.entries())
          .filter(([key, member]) =>
            (!scopeKey || membershipVersion !== undefined) &&
            key.startsWith(objectSetMemberKeyPrefix({ namespace, collectionKind, objectSetId, tenant: options })) &&
            member.collectionKind === collectionKind &&
            member.objectSetId === objectSetId &&
            (!options.objectTypeId || member.objectTypeId === options.objectTypeId) &&
            (!cursor || member.ordinal > cursor.ordinal)
          )
          .map(([, member]) => member)
          .sort((left, right) => left.ordinal - right.ordinal);
        const page = matched.slice(0, limit + 1);
        const limited = page.slice(0, limit);
        const hasMore = page.length > limit;
        const last = limited[limited.length - 1];
        return {
          total: limited.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          hasMore,
          limit,
          ...(options.cursor ? { cursor: options.cursor } : {}),
          members: limited,
          ...(last && hasMore ? { nextCursor: encodePlatformObjectSetMemberCursor({ ordinal: last.ordinal, scopeKey, membershipVersion }) } : {})
        };
      },
      queryObjectSetHistoryWindow: async (namespace, collectionKind, objectSetId, options) => {
        const startedAt = Date.now();
        const { cursor, scopeKey, expectedMembershipVersion } = objectSetMemberPageRequest(namespace, collectionKind, objectSetId, options);
        const membershipVersion = scopeKey ? savedObjectSets.get(objectKey({ namespace, tenant: options, id: objectSetId }))?.membershipVersion : undefined;
        assertSavedObjectSetMembershipVersion(expectedMembershipVersion, membershipVersion);
        const latest = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }));
        const snapshots = objectIndexSnapshotHistory.get(objectKey({ namespace, tenant: options, id: "history" })) ?? [];
        const snapshot = latest ? snapshots
          .filter((candidate) => candidate.indexedAt <= options.at)
          .filter((candidate) =>
            candidate.indexedAt < latest.indexedAt ||
            (candidate.indexedAt === latest.indexedAt && candidate.snapshotId <= latest.snapshotId)
          )
          .sort((left, right) =>
            right.indexedAt.localeCompare(left.indexedAt) || right.snapshotId.localeCompare(left.snapshotId)
          )[0] ?? null : null;
        if (scopeKey) assertObjectIndexPageSnapshot(cursor?.snapshotId, snapshot?.snapshotId);
        const limit = Math.max(1, Math.min(options.limit ?? 100, 100));
        const coverageMembers = Array.from(objectSetMembers.entries())
          .filter(([key, member]) =>
            (!scopeKey || membershipVersion !== undefined) &&
            key.startsWith(objectSetMemberKeyPrefix({ namespace, collectionKind, objectSetId, tenant: options })) &&
            member.collectionKind === collectionKind &&
            member.objectSetId === objectSetId &&
            (!options.objectTypeId || member.objectTypeId === options.objectTypeId)
          )
          .map(([, member]) => member);
        const coverageRecords = snapshot ? coverageMembers.map((member) => {
          if (!member.objectTypeId) return null;
          const record = (objectIndexHistory.get(objectKey({
            namespace,
            tenant: options,
            id: `${member.objectTypeId}:${member.objectId}`
          })) ?? []).find((candidate) => candidate.snapshot.snapshotId === snapshot.snapshotId)?.record ?? null;
          return record ? memorySecuredObjectRecord(record, options.security) : null;
        }) : [];
        const historyCoverage = platformObjectSetHistoryCoverageSummary({
          membershipMembers: coverageMembers.length,
          snapshotObjects: coverageRecords.filter(Boolean).length,
          spatiallyEligibleObjects: coverageRecords.filter((record) => record && spatialPosition(
            record.properties[options.spatialWindow.longitudePropertyId],
            record.properties[options.spatialWindow.latitudePropertyId]
          )).length
        });
        if (!snapshot) {
          const targetFeatures = Math.max(1, Math.min(options.spatialWindow.targetFeatures ?? limit, 10_000));
          return {
            snapshot: null,
            page: { total: 0, totalMode: "lower_bound", hasMore: false, limit, members: [] },
            records: [],
            spatialDensity: { matchedObjects: 0, targetFeatures, aggregationRequired: false, mode: "detail" },
            historyCoverage,
            spatialExecution: { engine: "memory", elapsedMs: Date.now() - startedAt }
          };
        }
        const matches = Array.from(objectSetMembers.entries())
          .filter(([key, member]) =>
            (!scopeKey || membershipVersion !== undefined) &&
            key.startsWith(objectSetMemberKeyPrefix({ namespace, collectionKind, objectSetId, tenant: options })) &&
            member.collectionKind === collectionKind &&
            member.objectSetId === objectSetId &&
            (!options.objectTypeId || member.objectTypeId === options.objectTypeId) &&
            (!cursor || member.ordinal > cursor.ordinal)
          )
          .map(([, member]) => {
            if (!member.objectTypeId) return null;
            const entry = (objectIndexHistory.get(objectKey({
              namespace,
              tenant: options,
              id: `${member.objectTypeId}:${member.objectId}`
            })) ?? []).find((candidate) => candidate.snapshot.snapshotId === snapshot.snapshotId);
            const record = entry?.record
              ? memorySecuredObjectRecord(entry.record, options.security)
              : null;
            if (!record) return null;
            const position = spatialPosition(
              record.properties[options.spatialWindow.longitudePropertyId],
              record.properties[options.spatialWindow.latitudePropertyId]
            );
            return position && spatialPositionInBounds(position, options.spatialWindow.bounds)
              ? { member, record, position }
              : null;
          })
          .filter((value): value is { member: PlatformObjectSetMemberRecord; record: PlatformObjectRecord; position: SpatialPosition } => Boolean(value))
          .sort((left, right) => left.member.ordinal - right.member.ordinal);
        const page = matches.slice(0, limit + 1);
        const limited = page.slice(0, limit);
        const hasMore = page.length > limit;
        const last = hasMore ? limited.at(-1) : undefined;
        const targetFeatures = Math.max(1, Math.min(options.spatialWindow.targetFeatures ?? limit, 10_000));
        if (matches.length > targetFeatures) {
          const columns = Math.max(1, Math.floor(Math.sqrt(targetFeatures)));
          const rows = Math.max(1, Math.floor(targetFeatures / columns));
          const { west, south, east, north } = options.spatialWindow.bounds;
          const longitudeSpan = east >= west ? east - west : east + 360 - west;
          const latitudeSpan = north - south;
          const cells = new Map<string, typeof matches>();
          for (const match of matches) {
            const longitudeOffset = east >= west
              ? match.position[0] - west
              : match.position[0] >= west
                ? match.position[0] - west
                : match.position[0] + 360 - west;
            const column = Math.max(0, Math.min(columns - 1, Math.floor((longitudeSpan ? longitudeOffset / longitudeSpan : 0) * columns)));
            const row = Math.max(0, Math.min(rows - 1, Math.floor((latitudeSpan ? (match.position[1] - south) / latitudeSpan : 0) * rows)));
            const key = `${column}:${row}`;
            const entries = cells.get(key) ?? [];
            entries.push(match);
            cells.set(key, entries);
          }
          const representatives = Array.from(cells.entries())
            .map(([key, entries]) => ({ key, entries, representative: entries[0]! }))
            .sort((left, right) => left.representative.member.ordinal - right.representative.member.ordinal);
          return {
            snapshot,
            spatialDensity: {
              matchedObjects: matches.length,
              targetFeatures,
              aggregationRequired: true,
              mode: "grid_representatives",
              returnedFeatures: representatives.length,
              grid: { columns, rows }
            },
            spatialClusters: representatives.map(({ key, entries, representative }) => {
              const [column, row] = key.split(":").map(Number);
              return {
                ...(representative.member.objectTypeId ? { objectTypeId: representative.member.objectTypeId } : {}),
                objectId: representative.member.objectId,
                count: entries.length,
                cell: { column: column!, row: row!, columns, rows }
              };
            }),
            historyCoverage,
            spatialExecution: { engine: "memory", elapsedMs: Date.now() - startedAt },
            page: {
              total: representatives.length,
              totalMode: "exact",
              hasMore: false,
              limit: targetFeatures,
              ...(options.cursor ? { cursor: options.cursor } : {}),
              members: representatives.map(({ representative }) => representative.member)
            },
            records: representatives.map(({ representative }) => representative.record)
          };
        }
        return {
          snapshot,
          spatialDensity: {
            matchedObjects: matches.length,
            targetFeatures,
            aggregationRequired: matches.length > targetFeatures,
            mode: "detail"
          },
          historyCoverage,
          spatialExecution: { engine: "memory", elapsedMs: Date.now() - startedAt },
          page: {
            total: limited.length + (hasMore ? 1 : 0),
            totalMode: "lower_bound",
            hasMore,
            limit,
            ...(options.cursor ? { cursor: options.cursor } : {}),
            ...(last ? {
              nextCursor: encodePlatformObjectSetMemberCursor({
                ordinal: last.member.ordinal, scopeKey, membershipVersion, ...(scopeKey ? { snapshotId: snapshot.snapshotId } : {})
              })
            } : {}),
            members: limited.map((entry) => entry.member)
          },
          records: limited.map((entry) => entry.record)
        };
      },
      getObjectSet: async (namespace, objectSetId, tenant = {}) =>
        objectSets.get(objectKey({ namespace, tenant, id: objectSetId })) ?? null,
      getSavedObjectSet: async (namespace, objectSetId, tenant = {}) =>
        savedObjectSets.get(objectKey({ namespace, tenant, id: objectSetId })) ?? null,
      getSavedObjectSetSourceChain: async (namespace, sourceId, tenant) =>
        collectSavedObjectSetSourceChain(sourceId, id => savedObjectSets.get(objectKey({ namespace, tenant, id }))),
      listSavedObjectSets: async (namespace, limit = 100, tenant = {}) => Array.from(savedObjectSets.entries())
        .filter(([key]) => key.startsWith(objectKeyPrefix({ namespace, ...tenant })))
        .map(([, objectSet]) => objectSet)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.objectSetId.localeCompare(left.objectSetId))
        .slice(0, limit),
      listSavedObjectSetsPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const objectSets = Array.from(savedObjectSets.entries())
          .filter(([key]) => key.startsWith(objectKeyPrefix({ namespace, ...options })))
          .map(([, objectSet]) => objectSet)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.objectSetId.localeCompare(left.objectSetId))
          .filter((objectSet) =>
            !options.cursor ||
            objectSet.updatedAt < options.cursor.updatedAt ||
            (objectSet.updatedAt === options.cursor.updatedAt && objectSet.objectSetId < options.cursor.objectSetId)
          );
        const pageObjectSets = objectSets.slice(0, limit);
        const last = objectSets.length > limit ? pageObjectSets.at(-1) : undefined;
        return {
          objectSets: pageObjectSets,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, objectSetId: last.objectSetId } } : {})
        };
      },
      getObjectSetPolicy: async (namespace, policyId, tenant = {}) =>
        objectSetPolicies.get(objectKey({ namespace, tenant, id: policyId })) ?? null,
      listObjectSetPolicies: async (namespace, limit = 500, tenant = {}) => Array.from(objectSetPolicies.entries())
        .filter(([key]) => key.startsWith(objectKeyPrefix({ namespace, ...tenant })))
        .map(([, policy]) => policy)
        .sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "") || right.policyId.localeCompare(left.policyId))
        .slice(0, limit),
      listObjectSetPoliciesPage: async (namespace, options = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
        const policies = Array.from(objectSetPolicies.entries())
          .filter(([key]) => key.startsWith(objectKeyPrefix({ namespace, ...options })))
          .map(([, policy]) => policy)
          .sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "") || right.policyId.localeCompare(left.policyId))
          .filter((policy) =>
            !options.cursor ||
            (policy.updatedAt ?? "") < options.cursor.updatedAt ||
            ((policy.updatedAt ?? "") === options.cursor.updatedAt && policy.policyId < options.cursor.policyId)
          );
        const pagePolicies = policies.slice(0, limit);
        const last = policies.length > limit ? pagePolicies.at(-1) : undefined;
        return {
          policies: pagePolicies,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt ?? "", policyId: last.policyId } } : {})
        };
      },
      getLatestSnapshot: async (namespace, tenant = {}) =>
        objectIndexSnapshots.get(objectKey({ namespace, tenant, id: "latest" })) ?? null,
      getSnapshot: async (namespace, snapshotId, tenant = {}) =>
        objectIndexSnapshotHistory.get(objectKey({ namespace, tenant, id: "history" }))
          ?.find((snapshot) => snapshot.snapshotId === snapshotId) ?? null,
      listObjectHistory: async (namespace, objectTypeId, objectId, options) => {
        const cursor = decodePlatformObjectIndexHistoryCursor(options.cursor);
        const limit = Math.max(1, Math.min(Number.isFinite(options.limit ?? NaN) ? Math.floor(options.limit as number) : 20, 100));
        const entries = [...(objectIndexHistory.get(objectKey({
          namespace,
          tenant: options,
          id: `${objectTypeId}:${objectId}`
        })) ?? [])]
          .filter((entry) => !options.from || entry.snapshot.indexedAt >= options.from)
          .filter((entry) => !options.to || entry.snapshot.indexedAt <= options.to)
          .filter((entry) => !cursor || (
            entry.snapshot.indexedAt < cursor.indexedAt ||
            (entry.snapshot.indexedAt === cursor.indexedAt && entry.snapshot.snapshotId < cursor.snapshotId)
          ))
          .sort((left, right) =>
            right.snapshot.indexedAt.localeCompare(left.snapshot.indexedAt) ||
            right.snapshot.snapshotId.localeCompare(left.snapshot.snapshotId)
          );
        const page = entries.slice(0, limit + 1);
        const limited = page.slice(0, limit);
        const hasMore = page.length > limit;
        const last = hasMore ? limited.at(-1) : undefined;
        return {
          entries: limited.map((entry) => ({
            ...entry,
            record: entry.record
              ? memorySecuredObjectRecord(entry.record, options.security)
              : null
          })),
          hasMore,
          ...(last ? {
            nextCursor: encodePlatformObjectIndexHistoryCursor({
              indexedAt: last.snapshot.indexedAt,
              snapshotId: last.snapshot.snapshotId
            })
          } : {})
        };
      },
      readObjectFrame: async (namespace, refs, at, options) => {
        const latest = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }));
        if (!latest) return { snapshot: null, records: [] };
        const snapshots = objectIndexSnapshotHistory.get(objectKey({ namespace, tenant: options, id: "history" })) ?? [];
        const snapshot = snapshots
          .filter((candidate) => candidate.indexedAt <= at)
          .filter((candidate) =>
            candidate.indexedAt < latest.indexedAt ||
            (candidate.indexedAt === latest.indexedAt && candidate.snapshotId <= latest.snapshotId)
          )
          .sort((left, right) =>
            right.indexedAt.localeCompare(left.indexedAt) ||
            right.snapshotId.localeCompare(left.snapshotId)
          )[0] ?? null;
        if (!snapshot) return { snapshot: null, records: [] };
        const records = refs.flatMap((ref) => {
          const entry = (objectIndexHistory.get(objectKey({
            namespace,
            tenant: options,
            id: `${ref.objectTypeId}:${ref.objectId}`
          })) ?? []).find((candidate) => candidate.snapshot.snapshotId === snapshot.snapshotId);
          const secured = entry?.record
            ? memorySecuredObjectRecord(entry.record, options.security)
            : null;
          return secured ? [secured] : [];
        });
        return { snapshot, records };
      },
      compactSnapshots: async (namespace, options = {}) => {
        const latestSnapshotId = objectIndexSnapshots.get(objectKey({ namespace, tenant: options, id: "latest" }))?.snapshotId;
        return {
          ...(latestSnapshotId ? { latestSnapshotId } : {}),
          retainedSnapshots: Math.max(1, Math.min(Number.isFinite(options.retainSnapshots ?? NaN) ? Math.floor(options.retainSnapshots as number) : 1, 100)),
          staleSnapshotIds: [],
          stalePrimitiveTransactionIds: [],
          snapshotRowsDeleted: 0,
          objectRowsDeleted: 0,
          linkRowsDeleted: 0,
          providerRowsDeleted: 0,
          primitiveRowsDeleted: 0,
          referenceRowsWritten: 0,
          storageSegmentsRetained: 0
        };
      },
      listProviders: async (namespace, tenant = {}) => Array.from(objectProviders.entries())
        .filter(([key]) => key.startsWith(objectKeyPrefix({ namespace, ...tenant })))
        .map(([, provider]) => provider)
        .sort((left, right) => left.id.localeCompare(right.id))
    },
    writeProposals: createMemoryWriteProposalsPersistence(context),
  };
}

export function memorySecuredObjectRecord(
  record: PlatformObjectRecord,
  security: PlatformObjectIndexSecurityPlan | undefined
): PlatformObjectRecord | null {
  if (!security) throw new Error("Object Index read requires an explicit server-owned security plan.");
  if (security.kind === "object_security_disabled") return record;
  const objectType = security.objectTypes.find((candidate) => candidate.id === record.objectTypeId);
  if (!objectType) return null;
  const evidence = security.recordEvidence;
  const access = { principal: security.principal, datasourceAccess: security.datasourceAccess,
    ...(evidence ? { organizationId: evidence.organizationId, spaceId: evidence.spaceId, projectId: evidence.projectId } : {}) };
  const scoped = evidence ? bindObjectRecordEvidence(access, evidence) : access;
  // Like PostgreSQL RLS, persistence filters rows; the Object service projects
  // cells once. Returning an already-redacted row would invalidate full-source
  // attestation when the service checks the original materialized properties.
  try { return authorizePlatformObjectRecord(record, objectType, scoped).decision.ok ? record : null; }
  finally { if (evidence) releaseObjectRecordEvidence(scoped); }
}

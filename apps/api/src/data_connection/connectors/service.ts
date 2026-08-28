import type {
  DataConnectionOperationRequest,
  DataConnectionOperationCursor,
  DataConnectionOperationRecord,
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionConnectorHealthEvidence,
  DataConnectionRegistryResponse,
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentHeartbeatResponse,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorAgentRegistrationResponse,
  DataConnectionConnectorAgentsResponse,
  DataConnectionGovernedDatasetQueryResponse,
  DataConnectionMirroredDatasetRowEventsResponse,
  DataConnectionMirroredDatasetRowsResponse,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewResponse,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionMirrorSchemaSnapshotsResponse,
  DataConnectionSourceMirrorCheckpointsResponse,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertReconcileResponse,
  DataConnectionSourceMirrorAlertSubscriptionResponse,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunResponse,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourceMirrorsResponse,
  DataConnectionSourceHealthRecordsResponse,
  DataConnectionSourceAccessResponse,
  DataConnectionSourceAccessesResponse,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceInstancesResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorCheckpointControlResponse,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleDeleteResponse,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse,
  DataConnectionSyncSnapshotCursor,
  DataConnectionSyncSnapshotsResponse,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalDrainResponse,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalRecord,
  DataConnectionWriteBackProposalResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse,
  DataConnectionWriteBackProposalsResponse
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  createPlatformBlobStore,
  type PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitService
} from "../../core/limits/platform_rate_limit.js";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { sourceHealthRecordsResponse } from "../sync/health.js";
import { sourceInstancesResponse } from "../sync/lineage.js";
import {
  deleteDataConnectionSourceCredential,
  listDataConnectionSourceCredentials,
  rotateDataConnectionSourceCredential
} from "../credentials/source_credentials.js";
import {
  executeDataConnectionOperationForRegistry,
  listDataConnectionOperations
} from "../operations/operations.js";
import { createDataConnectionOperationStore } from "../storage/operation_store.js";
import { createDataConnectionSourceAccessStore } from "../storage/source_access_store.js";
import type {
  DataConnectionOperationListScope,
  DataConnectionProjectScope,
  DataConnectionSyncScheduleListScope,
  DataConnectionSyncSnapshotListScope,
  DataConnectionSyncRunListScope
} from "../scope/project_scope.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  dataConnectionBranchResolutionOrder,
  requireDataConnectionTenantScope
} from "../scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../scope/scope.js";
import {
  listDataConnectionSyncRuns,
  listDataConnectionSyncSnapshots,
  planDataConnectionSyncsForRegistry,
  runDataConnectionSyncsForRegistry
} from "../sync/runs.js";
import {
  deleteDataConnectionSourceSyncSchedules,
  deleteDataConnectionSyncSchedule,
  drainDataConnectionSyncSchedules,
  findDataConnectionSyncScheduleForCheckpoint,
  loadDataConnectionSyncScheduleDrainCandidates,
  listDataConnectionSyncSchedules,
  upsertDataConnectionSyncSchedule
} from "../sync/schedules.js";
import {
  controlDataConnectionSourceMirrorCheckpoint,
  drainDataConnectionSourceMirrorCheckpoints
} from "../sync/source_mirror_worker.js";
import { dataConnectionSyncRequestWithAuthoritativeCheckpoint } from "../sync/authoritative_checkpoint.js";
import {
  listDataConnectionSourceMirrorAlerts,
  reconcileDataConnectionSourceMirrorAlert,
  reconcileDataConnectionSourceMirrorAlertSubscriptions,
  upsertDataConnectionSourceMirrorAlertSubscription
} from "../sync/source_mirror_alerts.js";
import type {
  DataConnectionExecutionOptions,
  DataConnectionGovernedDatasetQueryScope,
  DataConnectionMirroredDatasetRowEventScope,
  DataConnectionMirroredDatasetRowScope,
  DataConnectionMirrorSchemaReviewScope,
  DataConnectionMirrorSchemaSnapshotScope,
  DataConnectionSourceMirrorCheckpointScope,
  DataConnectionSourceMirrorAlertScope,
  DataConnectionSourceMirrorGovernanceScope,
  DataConnectionSourceMirrorHealthScope,
  DataConnectionSourceMirrorRunScope,
  DataConnectionSourceMirrorScope,
  DataConnectionService
} from "../service_contract.js";
import {
  loadVisibleDataConnectionSourcePreview,
  loadVisibleDataConnectionSourceSchema
} from "../sync/source_snapshot_use_cases.js";
import {
  syncPreviewFromSyncArtifacts
} from "../sync/sync_artifact_snapshots.js";
import {
  executeApprovedDataConnectionWriteBackProposal,
  executeDataConnectionWriteBackForRegistry
} from "../writeback/writeback.js";
import {
  createDataConnectionSyncRunStore,
  type DataConnectionSyncRunStore
} from "../storage/sync_run_store.js";
import { createDataConnectionSyncScheduleStore } from "../storage/sync_schedule_store.js";
import {
  createDataConnectionSourceMirrorStore,
  dataConnectionMirrorSchemaSnapshotsResponse,
  dataConnectionSourceMirrorGovernance,
  dataConnectionSourceMirrorCheckpointsResponse,
  dataConnectionSourceMirrorHealth,
  dataConnectionSourceMirrorRunsResponse,
  dataConnectionSourceMirrorsResponse
} from "../storage/source_mirror_store.js";
import {
  createDataConnectionMirrorSchemaReviewStore,
  dataConnectionMirrorSchemaReviewsResponse
} from "../storage/mirror_schema_review_store.js";
import {
  createDataConnectionMirrorDatasetStore,
  dataConnectionGovernedDatasetQueryResponse,
  dataConnectionMirroredDatasetRowEventsResponse,
  dataConnectionMirroredDatasetRowsResponse
} from "../storage/mirror_dataset_store.js";
import { createDataConnectionWriteBackProposalStore } from "../writeback/writeback_proposal_store.js";
import type { DataConnectionMirroredDatasetRowPage } from "../storage/data_connection_mirror_dataset_persistence.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  createDataConnectionConnectorArtifactStore,
  type DataConnectionConnectorArtifactStore
} from "./connector_artifact_store.js";
import { discoverDataConnectionSourcesFromConnectors } from "./discovery.js";
import {
  createInMemoryConnectorAgentRegistry,
  type ConnectorAgentRegistryService
} from "../agents/connector_agent_registry.js";
import {
  connectorAgentDispatchEgressPolicyFromEnvironment,
  type ConnectorAgentDispatchEgressPolicy
} from "../agents/connector_agent_dispatch_egress.js";
import { createPersistentConnectorAgentRegistryStore } from "../storage/connector_agent_registry_store.js";
import { createLegacyAgentWorkerDispatchAdapters } from "./connector_agent_dispatch.js";
import { configuredSourceRuntimeAdapters } from "./configured_source_runtime.js";
import {
  registryHasWriteBackSource,
  writeBackSourceId,
  type DataConnectionWriteBackSourceLookup
} from "../writeback/writeback_source_resolution.js";
import {
  createLatestConnectorHealthEvidenceAccumulator,
  projectConnectorHealthEvidence
} from "./connector_health_evidence_projection.js";
import {
  createDataConnectionConnectorRegistryMaterializer,
  mapDataConnectionRegistryProjectLookups,
  type DataConnectionConnectorRegistryMaterializerOptions
} from "./registry_materialization_service.js";
import {
  dataConnectionObjectPreviewSnapshotFromConnectors,
  dataConnectionObjectSchemaSnapshotFromConnectors,
  dataConnectionSourcePreviewSnapshotFromConnectors,
  dataConnectionSourceSchemaSnapshotFromConnectors
} from "./snapshots.js";
import {
  boundedWriteBackProposalDrainLimit,
  boundedWriteBackProposalLimit,
  latestAttemptTimestamp,
  proposalExecutionHasRevisionConflict,
  proposalFieldConflictCount,
  writeBackProposalAuditTrail
} from "./writeback_proposal_audit.js";

export interface DataConnectionConnectorServiceOptions extends DataConnectionConnectorRegistryMaterializerOptions {
  persistence?: PlatformPersistenceService;
  rateLimits?: PlatformRateLimitService;
  connectorAgentRegistry?: ConnectorAgentRegistryService;
  connectorServiceFetch?: typeof fetch;
  connectorAgentClaimTokenHash?: string;
  connectorAgentDispatchEgressPolicy?: ConnectorAgentDispatchEgressPolicy;
  blobStore?: PlatformBlobStore;
  connectorArtifactStore?: DataConnectionConnectorArtifactStore;
}

function mergeRegistryRecords<T>(key: (record: T) => string, ...groups: T[][]): T[] {
  const records = new Map<string, T>();
  for (const group of groups) {
    for (const record of group) records.set(key(record), record);
  }
  return Array.from(records.values());
}

const CONNECTOR_HEALTH_EVIDENCE_CACHE_MAX_ENTRIES = 500;
const SYNC_PREVIEW_SNAPSHOT_PAGE_SIZE = 100;

async function syncPreviewFromSnapshotPages(options: {
  syncRunStore: DataConnectionSyncRunStore;
  registry: DataConnectionRegistryResponse;
  syncId: string;
  request: DataConnectionSourcePreviewRequest;
  filters: DataConnectionProjectScope;
  branchName: string;
}): Promise<DataConnectionSourcePreviewResponse | null> {
  let cursor: DataConnectionSyncSnapshotCursor | undefined;
  const seenSnapshotCursors = new Set<string>();

  do {
    const page = await options.syncRunStore.listSnapshotsPage({
      ...options.filters,
      branchName: options.branchName,
      syncId: options.syncId,
      limit: SYNC_PREVIEW_SNAPSHOT_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    const preview = syncPreviewFromSyncArtifacts(
      options.registry,
      options.syncId,
      page.snapshots,
      options.request
    );
    if (preview) return preview;
    if (!page.nextCursor) return null;

    const cursorKey = `${page.nextCursor.finishedAt}:${page.nextCursor.snapshotId}`;
    if (seenSnapshotCursors.has(cursorKey)) {
      throw new Error(`Data Connection sync ${options.syncId} preview snapshot pagination cursor did not advance.`);
    }
    seenSnapshotCursors.add(cursorKey);
    cursor = page.nextCursor;
  } while (cursor);

  return null;
}

export function createDataConnectionServiceFromConnectors(
  options: DataConnectionConnectorServiceOptions
): DataConnectionService {
  const storage = options.storage ?? {};
  const blobStore = options.blobStore ?? createPlatformBlobStore(options.appRoot, storage);
  const connectorArtifactStore = options.connectorArtifactStore
    ?? createDataConnectionConnectorArtifactStore(blobStore);
  const syncRunStore = createDataConnectionSyncRunStore({
    appRoot: options.appRoot,
    storage,
    persistence: options.persistence
  });
  const syncScheduleStore = createDataConnectionSyncScheduleStore({
    storage,
    persistence: options.persistence
  });
  const sourceMirrorStore = createDataConnectionSourceMirrorStore({
    storage,
    persistence: options.persistence
  });
  const mirrorSchemaReviewStore = createDataConnectionMirrorSchemaReviewStore({
    storage,
    persistence: options.persistence
  });
  const mirrorDatasetStore = createDataConnectionMirrorDatasetStore({
    storage,
    persistence: options.persistence
  });
  const operationStore = createDataConnectionOperationStore({
    appRoot: options.appRoot,
    storage,
    persistence: options.persistence
  });
  const webhookRateLimits = options.rateLimits ?? createInMemoryPlatformRateLimitService();
  const sourceAccessStore = options.persistence
    ? createDataConnectionSourceAccessStore({ persistence: options.persistence, storage })
    : undefined;
  const writeBackProposalStore = createDataConnectionWriteBackProposalStore({
    storage,
    persistence: options.persistence
  });
  const sourceCredentialStore = options.persistence?.secrets
    ? createPlatformSecretStore(options.appRoot, storage, options.persistence)
    : undefined;
  const connectorAgentDispatchEgressPolicy = options.connectorAgentDispatchEgressPolicy
    ?? connectorAgentDispatchEgressPolicyFromEnvironment();
  const connectorAgentRegistry = options.connectorAgentRegistry ?? createInMemoryConnectorAgentRegistry({
    store: options.persistence
      ? createPersistentConnectorAgentRegistryStore({ storage, persistence: options.persistence })
      : undefined,
    claimTokenHash: options.connectorAgentClaimTokenHash
      ?? process.env.DATA_CONNECTION_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256
      ?? process.env.PLATFORM_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256,
    dispatchEgressPolicy: connectorAgentDispatchEgressPolicy
  });
  const adapters = createLegacyAgentWorkerDispatchAdapters(
    options.adapters,
    connectorAgentRegistry,
    options.connectorServiceFetch,
    connectorAgentDispatchEgressPolicy
  );
  const registryMaterializer = createDataConnectionConnectorRegistryMaterializer({
    ...options,
    adapters,
    syncSchedulerEnabled: Boolean(options.persistence),
    credentialVaultEnabled: Boolean(sourceCredentialStore)
  });
  const connectorHealthEvidenceCacheTtlMs = Math.max(0, Math.floor(options.registryCacheTtlMs ?? 30_000));
  const connectorHealthEvidenceCache = new Map<string, {
    expiresAt: number;
    promise: Promise<DataConnectionConnectorHealthEvidence[]>;
  }>();
  const connectorHealthEvidence = (filters: DataConnectionProjectScope = {}) => {
    if (!options.persistence?.dataConnectionAudit) {
      return Promise.resolve([]);
    }
    const key = JSON.stringify(filters);
    const currentNow = (options.now ?? Date.now)();
    const current = connectorHealthEvidenceCache.get(key);
    if (current && current.expiresAt > currentNow) return current.promise;
    if (current) connectorHealthEvidenceCache.delete(key);
    const promise = (async () => {
      const evidence = createLatestConnectorHealthEvidenceAccumulator();
      const seenCursors = new Set<string>();
      let cursor: DataConnectionOperationCursor | undefined;
      do {
        const page = await operationStore.listPage({
          ...filters,
          operationType: "test_source",
          limit: 200,
          ...(cursor ? { cursor } : {})
        });
        evidence.add(page.operations);
        if (page.nextCursor) {
          const cursorKey = `${page.nextCursor.finishedAt}\u0000${page.nextCursor.operationId}`;
          if (seenCursors.has(cursorKey)) {
            throw new Error("connector health evidence pagination cursor did not advance");
          }
          seenCursors.add(cursorKey);
        }
        cursor = page.nextCursor;
      } while (cursor);
      return evidence.values();
    })();
    while (connectorHealthEvidenceCache.size >= CONNECTOR_HEALTH_EVIDENCE_CACHE_MAX_ENTRIES) {
      const oldestKey = connectorHealthEvidenceCache.keys().next().value;
      if (oldestKey === undefined) break;
      connectorHealthEvidenceCache.delete(oldestKey);
    }
    const entry = {
      expiresAt: currentNow + connectorHealthEvidenceCacheTtlMs,
      promise
    };
    connectorHealthEvidenceCache.set(key, entry);
    void promise.catch(() => {
      if (connectorHealthEvidenceCache.get(key) === entry) connectorHealthEvidenceCache.delete(key);
    });
    return promise;
  };
  const registryWithConnectorHealth = async (
    registryResponse: Awaited<ReturnType<typeof registryMaterializer.loadFullRegistry>>,
    filters: DataConnectionProjectScope = {}
  ) => projectConnectorHealthEvidence(registryResponse, await connectorHealthEvidence(filters));
  const registry = async (filters: DataConnectionProjectScope = {}) =>
    registryWithConnectorHealth(await registryMaterializer.loadScopedRegistry(filters), filters);
  const runtimeAdaptersForSources = async (
    sourceIds: Array<string | undefined>,
    filters: DataConnectionProjectScope = {},
    scopedRegistry?: DataConnectionRegistryResponse
  ) => {
    const requestedSourceIds = Array.from(new Set(sourceIds.filter((sourceId): sourceId is string => Boolean(sourceId))));
    if (!requestedSourceIds.length) return adapters;
    const currentRegistry = scopedRegistry ?? await registry(filters);
    const configuredAdapters = await configuredSourceRuntimeAdapters({
      sourceIds: requestedSourceIds,
      scope: filters,
      registry: currentRegistry,
      persistence: options.persistence,
      storage: options.storage,
      secrets: sourceCredentialStore,
      connectorServiceFetch: options.connectorServiceFetch
    });
    const resolvedAdapters = requestedSourceIds.flatMap((sourceId) => {
      const configured = configuredAdapters.find((adapter) => adapter.sourceIds?.includes(sourceId));
      if (configured) return [configured];
      const source = currentRegistry.sources.find((candidate) => candidate.id === sourceId);
      if (!source) return [];
      const owned = adapters.find((adapter) => adapter.sourceIds?.includes(sourceId));
      if (owned) return [owned];
      const typed = adapters.find((adapter) => adapter.manifest.sourceTypeId === source.kind);
      if (!typed) return [];
      const isConfiguredSource = source.projectBindings?.some((binding) => binding.origin === "configured_source") ?? false;
      return isConfiguredSource
        ? [{ ...typed, sourceIds: Array.from(new Set([...(typed.sourceIds ?? []), sourceId])) }]
        : [typed];
    });
    const uniqueAdapters = Array.from(resolvedAdapters.reduce((byManifest, adapter) => {
      const key = `${adapter.manifest.id}\u0000${adapter.manifest.sourceTypeId}`;
      const existing = byManifest.get(key);
      if (!existing) {
        byManifest.set(key, adapter);
      } else if (adapter.sourceIds?.length) {
        byManifest.set(key, {
          ...existing,
          sourceIds: Array.from(new Set([...(existing.sourceIds ?? []), ...adapter.sourceIds]))
        });
      }
      return byManifest;
    }, new Map<string, DataConnectionConnectorAdapter>()).values());
    return uniqueAdapters.length ? uniqueAdapters : adapters;
  };
  const runtimeAdaptersForSource = (
    sourceId: string | undefined,
    filters: DataConnectionProjectScope = {},
    scopedRegistry?: DataConnectionRegistryResponse
  ) => runtimeAdaptersForSources([sourceId], filters, scopedRegistry);
  const writeBackRegistry = async (request: DataConnectionWriteBackSourceLookup) => {
    const scoped = await registry(request);
    if (registryHasWriteBackSource(scoped, request)) return scoped;
    if (!request.projectId && !request.resourceId && !request.resourceType) return scoped;
    const full = await registryWithConnectorHealth(await registryMaterializer.loadFullRegistry(), request);
    return registryHasWriteBackSource(full, request) ? full : scoped;
  };
  const registryForSyncIds = async (syncIds: string[], scope: DataConnectionProjectScope = {}) => {
    const fullRegistry = await registryWithConnectorHealth(await registryMaterializer.loadFullRegistry(), scope);
    const requestedSyncIds = new Set(syncIds.map((syncId) => String(syncId ?? "").trim()).filter(Boolean));
    if (!scope.projectId || !requestedSyncIds.size) return fullRegistry;
    const scopedRegistry = await registry(scope);
    const hasProjectScopedMatch = scopedRegistry.syncs.some((sync) =>
      requestedSyncIds.has(sync.id)
      || Boolean(sync.connectorSyncId && requestedSyncIds.has(sync.connectorSyncId))
    );
    return hasProjectScopedMatch ? scopedRegistry : fullRegistry;
  };
  const registryForSchedules = async (
    schedules: DataConnectionSyncScheduleRecord[],
    scope: DataConnectionProjectScope = {}
  ) => {
    const syncIds = schedules.map((schedule) => schedule.syncId);
    const base = await registryForSyncIds(syncIds, scope);
    const availableSyncIds = new Set(base.syncs.map((sync) => sync.id));
    const missingSyncIds = syncIds.filter((syncId) => !availableSyncIds.has(syncId));
    if (!missingSyncIds.length || scope.projectId) return base;

    const projectIds = Array.from(new Set(schedules
      .filter((schedule) => missingSyncIds.includes(schedule.syncId))
      .map((schedule) => schedule.projectId)
      .filter((projectId): projectId is string => Boolean(projectId))));
    const scopedRegistries = await mapDataConnectionRegistryProjectLookups(
      projectIds,
      async (projectId) => registry({ ...scope, projectId })
    );
    return {
      ...base,
      sources: mergeRegistryRecords((item) => item.id, base.sources, ...scopedRegistries.map((item) => item.sources)),
      sourceInstances: mergeRegistryRecords(
        (item) => item.instanceId,
        base.sourceInstances,
        ...scopedRegistries.map((item) => item.sourceInstances)
      ),
      syncs: mergeRegistryRecords((item) => item.id, base.syncs, ...scopedRegistries.map((item) => item.syncs))
    };
  };
  const syncRegistry = async (request: DataConnectionSyncRunRequest) => {
    return registryForSyncIds(request.syncIds ?? [], request);
  };
  const runSyncRequest = async (
    request: DataConnectionSyncRunRequest,
    executionOptions: DataConnectionExecutionOptions = {}
  ): Promise<DataConnectionSyncRunResponse> => {
    const mirrorTenant = dataConnectionMirrorProjectionTenant(request);
    const currentRegistry = await syncRegistry(request);
    const normalizedRequest = dataConnectionSyncRequestForRegistry(request, currentRegistry);
    const resolvedRequest = await dataConnectionSyncRequestWithAuthoritativeCheckpoint(
      normalizedRequest,
      currentRegistry,
      sourceMirrorStore
    );
    const runtimeSourceIds = resolvedRequest.syncIds
      ?.map((syncId) => currentRegistry.syncs.find((sync) => sync.id === syncId)?.sourceId)
      ?? [];
    return runDataConnectionSyncsForRegistry(
      syncRunStore,
      currentRegistry,
      resolvedRequest,
      {
        adapters: await runtimeAdaptersForSources(runtimeSourceIds, resolvedRequest, currentRegistry),
        signal: executionOptions.signal,
        budget: syncExecutionBudget(currentRegistry, resolvedRequest, executionOptions.budget),
        connectorArtifacts: connectorArtifactStore,
        operationalPolicy: executionOptions.operationalPolicy,
        mirrorProjection: options.persistence
          ? {
              storage,
              persistence: options.persistence,
              ...mirrorTenant
            }
          : undefined
      }
    );
  };
  const planSyncRequest = async (
    request: DataConnectionSyncRunRequest,
    executionOptions: DataConnectionExecutionOptions = {}
  ) => {
    const currentRegistry = await syncRegistry(request);
    const resolvedRequest = dataConnectionSyncRequestForRegistry(request, currentRegistry);
    const runtimeSourceIds = resolvedRequest.syncIds
      ?.map((syncId) => currentRegistry.syncs.find((sync) => sync.id === syncId)?.sourceId)
      ?? [];
    return planDataConnectionSyncsForRegistry(
      currentRegistry,
      resolvedRequest,
      {
        adapters: await runtimeAdaptersForSources(runtimeSourceIds, resolvedRequest, currentRegistry),
        signal: executionOptions.signal,
        budget: executionOptions.budget
      }
    );
  };
  const executeWriteBackProposal = async (
    proposalId: string,
    request: DataConnectionWriteBackProposalExecutionRequest,
    filters: DataConnectionProjectScope = {}
  ): Promise<DataConnectionWriteBackProposalExecutionResponse | null> => {
    const proposal = await writeBackProposalStore.get(proposalId, filters);
    if (!proposal) return null;
    if (proposal.status !== "approved" && proposal.status !== "execution_failed") {
      const error = new Error(`Data Connection writeback proposal ${proposalId} must be approved or retryable before execution.`);
      (error as { status?: number }).status = 409;
      throw error;
    }
    const currentRegistry = await writeBackRegistry(proposal);
    return executeApprovedDataConnectionWriteBackProposal(
      operationStore,
      writeBackProposalStore,
      currentRegistry,
      proposal,
      request,
      {
        adapters: await runtimeAdaptersForSource(
          writeBackSourceId(currentRegistry, proposal),
          proposal,
          currentRegistry
        )
      }
    );
  };

  return {
    registry,
    ...(sourceAccessStore
      ? {
          listSourceAccesses: async (
            limit: number,
            filters: DataConnectionProjectScope = {}
          ): Promise<DataConnectionSourceAccessesResponse> => sourceAccessStore.list(limit, filters),
          recordSourceAccess: async (
            sourceId: string,
            filters: DataConnectionProjectScope = {}
          ): Promise<DataConnectionSourceAccessResponse | null> => {
            const visible = (await registry(filters)).sources.some((source) => source.id === sourceId);
            return visible ? sourceAccessStore.record(sourceId, filters) : null;
          }
        }
      : {}),
    discoverSources: async (request = {}) =>
      discoverDataConnectionSourcesFromConnectors(
        await runtimeAdaptersForSource(request.sourceId, request),
        request
      ),
    listSourceInstances: async (filters: DataConnectionProjectScope = {}): Promise<DataConnectionSourceInstancesResponse> =>
      sourceInstancesResponse(await registry(filters)),
    listSourceHealthRecords: async (limit, filters: DataConnectionProjectScope = {}): Promise<DataConnectionSourceHealthRecordsResponse> =>
      sourceHealthRecordsResponse(await registry(filters), limit),
    ...(sourceCredentialStore
      ? {
          listSourceCredentials: async (filters: DataConnectionProjectScope = {}) =>
            listDataConnectionSourceCredentials(sourceCredentialStore, await registry(filters), filters),
          rotateSourceCredential: async (request, filters: DataConnectionProjectScope = {}) =>
            rotateDataConnectionSourceCredential(
              sourceCredentialStore,
              await registry(filters),
              { ...request, ...filters },
              filters
            ),
          deleteSourceCredential: async (sourceId, filters: DataConnectionProjectScope = {}) =>
            deleteDataConnectionSourceCredential(sourceCredentialStore, sourceId, filters)
        }
      : {}),
    sourceSchema: async (sourceId: string, filters: DataConnectionProjectScope = {}): Promise<DataConnectionSourceSchemaResponse | null> => {
      const scopedRegistry = await registry(filters);
      return loadVisibleDataConnectionSourceSchema({
        registry: scopedRegistry,
        sourceId,
        scope: filters,
        loadSnapshot: async (id) => dataConnectionSourceSchemaSnapshotFromConnectors(
          await runtimeAdaptersForSource(id, filters, scopedRegistry),
          id
        )
      });
    },
    sourcePreview: async (
      sourceId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourcePreviewResponse | null> => {
      const scopedRegistry = await registry(filters);
      return loadVisibleDataConnectionSourcePreview({
        registry: scopedRegistry,
        sourceId,
        request,
        scope: filters,
        loadSnapshot: async (id, snapshotRequest) =>
          dataConnectionSourcePreviewSnapshotFromConnectors(
            await runtimeAdaptersForSource(id, filters, scopedRegistry),
            id,
            snapshotRequest
          )
      });
    },
    syncPreview: async (
      syncId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourcePreviewResponse | null> => {
      const scopedRegistry = await registry(filters);
      const [currentBranch] = dataConnectionBranchResolutionOrder(filters);
      for (const branchName of dataConnectionBranchResolutionOrder(filters)) {
        const preview = await syncPreviewFromSnapshotPages({
          syncRunStore,
          registry: scopedRegistry,
          syncId,
          request,
          filters,
          branchName
        });
        if (!preview) continue;
        return {
          ...preview,
          provenance: {
            ...preview.provenance,
            diagnostics: [
              ...(preview.provenance.diagnostics ?? []),
              branchName === currentBranch
                ? `Resolved sync ${syncId} on pipeline branch ${branchName}.`
                : `Resolved sync ${syncId} on fallback branch ${branchName} for pipeline branch ${currentBranch}.`
            ]
          }
        };
      }
      return null;
    },
    connectorObjectSchema: async (
      objectRef: string,
      sourceTypeId: string,
      filters: DataConnectionProjectScope = {},
      sourceId?: string
    ): Promise<DataConnectionSourceSchemaResponse | null> =>
      dataConnectionObjectSchemaSnapshotFromConnectors(
        await runtimeAdaptersForSource(sourceId, filters),
        objectRef,
        sourceTypeId
            ),
    connectorObjectPreview: async (
      objectRef: string,
      sourceTypeId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {},
      sourceId?: string
    ): Promise<DataConnectionSourcePreviewResponse | null> =>
      dataConnectionObjectPreviewSnapshotFromConnectors(
        await runtimeAdaptersForSource(sourceId, filters),
        objectRef,
        request,
        sourceTypeId
      ),
    listRuns: async (limit, filters: DataConnectionSyncRunListScope = {}): Promise<DataConnectionSyncRunsResponse> =>
      listDataConnectionSyncRuns(syncRunStore, limit, filters),
    listSourceMirrors: async (
      limit,
      filters: DataConnectionSourceMirrorScope = {}
    ): Promise<DataConnectionSourceMirrorsResponse> => {
      const page = await sourceMirrorStore.listMirrorsPage({
        ...filters,
        limit,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      page.mirrors = authorizedDataConnectionRecords(page.mirrors, filters);
      return dataConnectionSourceMirrorsResponse(page.mirrors, {
        limit,
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
      });
    },
    sourceMirrorHealth: async (
      filters: DataConnectionSourceMirrorHealthScope = {}
    ): Promise<DataConnectionSourceMirrorHealthResponse> =>
      dataConnectionSourceMirrorHealth(
        options.storage ?? {},
        options.persistence,
        filters
      ),
    sourceMirrorAlerts: async (
      filters: DataConnectionSourceMirrorAlertScope
    ): Promise<DataConnectionSourceMirrorAlertsResponse> =>
      listDataConnectionSourceMirrorAlerts(
        sourceMirrorStore,
        options.persistence,
        options.storage ?? {},
        filters,
        requiredDataConnectionAlertActor(filters.actor)
      ),
    upsertSourceMirrorAlertSubscription: async (
      request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
      filters: DataConnectionSourceMirrorAlertScope
    ): Promise<DataConnectionSourceMirrorAlertSubscriptionResponse> => {
      const subscription = await upsertDataConnectionSourceMirrorAlertSubscription(
        options.persistence,
        options.storage ?? {},
        request,
        filters,
        requiredDataConnectionAlertActor(filters.actor)
      );
      await reconcileDataConnectionSourceMirrorAlert(
        sourceMirrorStore,
        options.persistence,
        options.storage ?? {},
        filters
      );
      return {
        ok: true,
        kind: "data_connection_source_mirror_alert_subscription",
        generatedAt: new Date().toISOString(),
        subscription
      };
    },
    reconcileSourceMirrorAlert: async (
      filters: DataConnectionSourceMirrorAlertScope
    ): Promise<DataConnectionSourceMirrorAlertReconcileResponse> =>
      reconcileDataConnectionSourceMirrorAlert(
        sourceMirrorStore,
        options.persistence,
        options.storage ?? {},
        filters
      ),
    reconcileSourceMirrorAlertSubscriptions: async (
      filters: DataConnectionProjectScope = {}
    ) => reconcileDataConnectionSourceMirrorAlertSubscriptions(
      sourceMirrorStore,
      options.persistence,
      options.storage ?? {},
      filters
    ),
    sourceMirrorGovernance: async (
      filters: DataConnectionSourceMirrorGovernanceScope = {}
    ): Promise<DataConnectionSourceMirrorGovernanceResponse> =>
      dataConnectionSourceMirrorGovernance(
        options.storage ?? {},
        options.persistence,
        filters
      ),
    listSourceMirrorRuns: async (
      limit,
      filters: DataConnectionSourceMirrorRunScope = {}
    ): Promise<DataConnectionSourceMirrorRunsResponse> => {
      const boundedLimit = Math.max(1, Math.min(500, Math.floor(Number.isFinite(limit) ? limit : 30)));
      const { cursor, ...scope } = filters;
      const [page, summary] = await Promise.all([
        sourceMirrorStore.listRunsPage({
          ...scope,
          limit: boundedLimit,
          ...(cursor ? { cursor } : {})
        }),
        sourceMirrorStore.summarizeRuns(scope)
      ]);
      page.runs = authorizedDataConnectionRecords(page.runs, filters);
      return dataConnectionSourceMirrorRunsResponse(page.runs, {
        limit: boundedLimit,
        nextCursor: page.nextCursor ?? null
      }, summary);
    },
    listSourceMirrorCheckpoints: async (
      limit,
      filters: DataConnectionSourceMirrorCheckpointScope = {}
    ): Promise<DataConnectionSourceMirrorCheckpointsResponse> => {
      const page = await sourceMirrorStore.listCheckpointsPage({
        ...filters,
        limit,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      page.checkpoints = authorizedDataConnectionRecords(page.checkpoints, filters);
      return dataConnectionSourceMirrorCheckpointsResponse(page.checkpoints, {
        limit,
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
      });
    },
    drainSourceMirrorCheckpoints: async (
      request: DataConnectionSourceMirrorCheckpointDrainRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourceMirrorCheckpointDrainResponse> => {
      const drain = await drainDataConnectionSourceMirrorCheckpoints(
        sourceMirrorStore,
        await registryMaterializer.loadFullRegistry(),
        {
          ...request,
          ...(filters.actor && !request.requestedBy ? { requestedBy: filters.actor } : {})
        },
        filters,
        (runRequest, executionOptions) => runSyncRequest({
          ...runRequest,
          ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
          ...(filters.spaceId ? { spaceId: filters.spaceId } : {})
        }, executionOptions),
        (checkpoint, syncId) => findDataConnectionSyncScheduleForCheckpoint(
          syncScheduleStore,
          checkpoint,
          syncId,
          filters
        ),
        options.persistence?.withAdvisoryLock
          ? (key, task) => options.persistence!.withAdvisoryLock!(key, task)
          : undefined
      );
      if (!request.dryRun) {
        const alertScopes = new Map<string, DataConnectionSourceMirrorAlertScope>();
        for (const checkpoint of drain.checkpoints) {
          const projectId = checkpoint.projectId ?? filters.projectId;
          if (!projectId) continue;
          const scope: DataConnectionSourceMirrorAlertScope = {
            ...filters,
            projectId,
            sourceId: checkpoint.sourceId,
            ...(checkpoint.resourceId ? { resourceId: checkpoint.resourceId } : {}),
            ...(checkpoint.resourceType ? { resourceType: checkpoint.resourceType } : {})
          };
          alertScopes.set(
            `${projectId}\0${checkpoint.sourceId}\0${checkpoint.resourceId ?? ""}\0${checkpoint.resourceType ?? ""}`,
            scope
          );
        }
        for (const scope of alertScopes.values()) {
          await reconcileDataConnectionSourceMirrorAlert(
            sourceMirrorStore,
            options.persistence,
            options.storage ?? {},
            scope
          );
        }
      }
      return drain;
    },
    controlSourceMirrorCheckpoint: async (
      checkpointId: string,
      request: DataConnectionSourceMirrorCheckpointControlRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourceMirrorCheckpointControlResponse | null> =>
      controlDataConnectionSourceMirrorCheckpoint(sourceMirrorStore, checkpointId, {
        ...request,
        ...(filters.actor && !request.requestedBy ? { requestedBy: filters.actor } : {})
      }, filters),
    recordSourceMirrorRun: async (
      request: DataConnectionSourceMirrorRunRecord,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourceMirrorRunResponse> =>
      sourceMirrorStore.writeRun(trustedSourceMirrorRun(request, filters), filters),
    listMirrorSchemaReviews: async (
      limit,
      filters: DataConnectionMirrorSchemaReviewScope = {}
    ): Promise<DataConnectionMirrorSchemaReviewsResponse> => {
      const boundedLimit = Math.max(1, Math.min(500, Math.floor(Number.isFinite(limit) ? limit : 30)));
      const { cursor, ...scope } = filters;
      const [page, summary] = await Promise.all([
        mirrorSchemaReviewStore.listReviewsPage({
          ...scope,
          limit: boundedLimit,
          ...(cursor ? { cursor } : {})
        }),
        mirrorSchemaReviewStore.summarizeReviews(scope)
      ]);
      const authorizedPage = authorizedDataConnectionRecords(page.reviews, filters);
      page.reviews = authorizedPage;
      return dataConnectionMirrorSchemaReviewsResponse(page.reviews, {
        limit: boundedLimit,
        nextCursor: page.nextCursor ?? null
      }, summary);
    },
    listMirrorSchemaSnapshots: async (
      limit,
      filters: DataConnectionMirrorSchemaSnapshotScope = {}
    ): Promise<DataConnectionMirrorSchemaSnapshotsResponse> => {
      const page = await sourceMirrorStore.listSchemaSnapshotsPage({
        ...filters,
        limit,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      page.snapshots = authorizedDataConnectionRecords(page.snapshots, filters);
      return dataConnectionMirrorSchemaSnapshotsResponse(page.snapshots, {
        limit,
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
      });
    },
    decideMirrorSchemaReview: async (
      reviewId: string,
      request: DataConnectionMirrorSchemaReviewDecisionRequest,
      filters: DataConnectionMirrorSchemaReviewScope = {}
    ): Promise<DataConnectionMirrorSchemaReviewResponse | null> => {
      const existing = await mirrorSchemaReviewStore.getReview(reviewId, filters);
      if (!existing || !dataConnectionSourceAccessAllowed(existing.security, filters)) return null;
      return mirrorSchemaReviewStore.decideReview(reviewId, trustedMirrorSchemaReviewDecision(request, filters), filters);
    },
    listMirroredDatasetRows: async (
      limit,
      filters: DataConnectionMirroredDatasetRowScope = {}
    ): Promise<DataConnectionMirroredDatasetRowsResponse> => {
      const page = await mirrorDatasetStore.listRowsPage({
        limit,
        filters,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      const authorizedPage = authorizedMirroredDatasetRowPage(page, filters);
      Object.assign(page, authorizedPage);
      const activeView = await mirrorDatasetStore.activeView(filters, page.rows);
      return dataConnectionMirroredDatasetRowsResponse(page, activeView ? { activeView } : {});
    },
    queryGovernedDataset: async (
      limit,
      filters: DataConnectionGovernedDatasetQueryScope = {}
    ): Promise<DataConnectionGovernedDatasetQueryResponse> => {
      const page = await mirrorDatasetStore.listRowsPage({
        limit,
        filters: governedDatasetRowFilters(filters),
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      const authorizedPage = authorizedMirroredDatasetRowPage(page, filters);
      const governance = await dataConnectionSourceMirrorGovernance(
        options.storage ?? {},
        options.persistence,
        governedDatasetGovernanceFilters(filters)
      );
      const activeViewRead = await mirrorDatasetStore.activeViewRead(governedDatasetRowFilters(filters), authorizedPage.rows);
      return dataConnectionGovernedDatasetQueryResponse(authorizedPage, governance, activeViewRead);
    },
    listMirroredDatasetRowEvents: async (
      limit,
      filters: DataConnectionMirroredDatasetRowEventScope = {}
    ): Promise<DataConnectionMirroredDatasetRowEventsResponse> =>
      dataConnectionMirroredDatasetRowEventsResponse(
        authorizedDataConnectionRecords(await mirrorDatasetStore.listRowEvents(limit, filters), filters)
      ),
    listSyncSchedules: async (
      limit,
      filters: DataConnectionSyncScheduleListScope = {}
    ): Promise<DataConnectionSyncSchedulesResponse> =>
      listDataConnectionSyncSchedules(syncScheduleStore, limit, filters),
    upsertSyncSchedule: async (
      request: DataConnectionSyncScheduleUpsertRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSyncScheduleResponse> => {
      const scopedRegistry = await registryForSyncIds([request.syncId], { ...request, ...filters });
      return upsertDataConnectionSyncSchedule(
        syncScheduleStore,
        scopedRegistry,
        { ...request, ...filters },
        filters,
        async (schedule) => {
          const operationRequest: DataConnectionOperationRequest = {
            operationType: "test_source",
            targetId: schedule.sourceId,
            dryRun: true,
            requestedBy: request.requestedBy ?? filters.actor ?? "data-connection-schedule-recheck",
            ...(filters.projectId ? { projectId: filters.projectId } : {}),
            ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
            ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
          };
          const response = await executeDataConnectionOperationForRegistry(
            operationStore,
            scopedRegistry,
            operationRequest,
            {
              adapters: await runtimeAdaptersForSource(schedule.sourceId, operationRequest, scopedRegistry),
              rateLimits: webhookRateLimits
            }
          );
          return {
            ok: response.ok && response.operation.status === "completed",
            diagnostics: response.operation.diagnostics.length
              ? response.operation.diagnostics
              : [response.operation.detail]
          };
        }
      );
    },
    deleteSyncSchedule: async (
      scheduleId: string,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSyncScheduleDeleteResponse> =>
      deleteDataConnectionSyncSchedule(syncScheduleStore, scheduleId, filters),
    deleteSourceSyncSchedules: async (
      sourceId: string,
      filters: DataConnectionProjectScope = {}
    ): Promise<number> => deleteDataConnectionSourceSyncSchedules(syncScheduleStore, sourceId, filters),
    drainSyncSchedules: async (
      request: DataConnectionSyncScheduleDrainRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSyncScheduleDrainResponse> => {
      const scopedFilters = {
        ...filters,
        ...requireDataConnectionTenantScope(filters)
      };
      const drain = async () => {
        const schedules = await loadDataConnectionSyncScheduleDrainCandidates(
          syncScheduleStore,
          request,
          scopedFilters
        );
        return drainDataConnectionSyncSchedules(
        syncScheduleStore,
        await registryForSchedules(schedules, scopedFilters),
        {
          ...request,
          ...(scopedFilters.actor && !request.requestedBy ? { requestedBy: scopedFilters.actor } : {})
        },
        scopedFilters,
        (runRequest, operationalPolicy) => runSyncRequest({
          ...runRequest,
          organizationId: scopedFilters.organizationId,
          spaceId: scopedFilters.spaceId
        }, {
          ...(operationalPolicy
            ? {
                budget: {
                  maxSyncs: 1,
                  maxConnectorCalls: operationalPolicy.executionBudget.maxConnectorCalls,
                  maxWallClockMs: operationalPolicy.executionBudget.maxWallClockMs
                },
                operationalPolicy
              }
            : {})
        }),
        async (schedule, run) => {
          const rowFilters = {
            ...syncScheduleKernelReadRowFilters(schedule, run),
            organizationId: scopedFilters.organizationId,
            spaceId: scopedFilters.spaceId
          };
          const rows = await mirrorDatasetStore.listRows(1, rowFilters);
          const kernelRead = (await mirrorDatasetStore.activeViewRead(rowFilters, rows)).kernelRead;
          if (kernelRead?.recommendedAction === "repair_governance") {
            await mirrorSchemaReviewStore.writeKernelReadReview({
              kernelRead,
              schedule,
              run,
              mirrorId: rows[0]?.mirrorId,
              targetDatasetId: rows[0]?.targetDatasetId ?? rowFilters.targetDatasetId ?? kernelRead.datasetId,
              targetObjectTypeId: rows[0]?.targetObjectTypeId ?? rowFilters.targetObjectTypeId,
              organizationId: scopedFilters.organizationId,
              spaceId: scopedFilters.spaceId
            });
          }
          return kernelRead;
        },
        schedules
        );
      };
      return options.persistence?.withAdvisoryLock
        ? options.persistence.withAdvisoryLock(syncScheduleDrainLockKey(scopedFilters), drain)
        : drain();
    },
    listSyncSnapshots: async (limit, filters: DataConnectionSyncSnapshotListScope = {}): Promise<DataConnectionSyncSnapshotsResponse> =>
      listDataConnectionSyncSnapshots(syncRunStore, limit, filters),
    listOperations: async (limit, filters: DataConnectionOperationListScope = {}): Promise<DataConnectionOperationsResponse> =>
      listDataConnectionOperations(operationStore, limit, filters),
    listWriteBackProposals: async (
      limit = 30,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionWriteBackProposalsResponse> => {
      const bounded = boundedWriteBackProposalLimit(limit);
      const now = new Date().toISOString();
      const [proposals, summary] = await Promise.all([
        writeBackProposalStore.list(bounded, filters),
        writeBackProposalStore.summarize(now, filters)
      ]);
      return {
        ok: true,
        kind: "data_connection_writeback_proposals",
        generatedAt: new Date().toISOString(),
        proposals,
        summary,
        auditTrail: writeBackProposalAuditTrail(proposals)
      };
    },
    decideWriteBackProposal: async (
      proposalId: string,
      decision: "approved" | "rejected",
      request: DataConnectionWriteBackProposalDecisionRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionWriteBackProposalResponse | null> => {
      const proposal = await writeBackProposalStore.decide(proposalId, decision, request, filters);
      return proposal
        ? {
            ok: true,
            kind: "data_connection_writeback_proposal",
            generatedAt: new Date().toISOString(),
            proposal
          }
        : null;
    },
    executeWriteBackProposal: async (
      proposalId: string,
      request: DataConnectionWriteBackProposalExecutionRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionWriteBackProposalExecutionResponse | null> =>
      executeWriteBackProposal(proposalId, request, filters),
    reconcileWriteBackProposalRevision: async (
      proposalId: string,
      request,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionWriteBackProposalResponse | null> => {
      const proposal = await writeBackProposalStore.reconcileRevision(proposalId, request, filters);
      return proposal
        ? {
            ok: true,
            kind: "data_connection_writeback_proposal",
            generatedAt: new Date().toISOString(),
            proposal
          }
        : null;
    },
    drainWriteBackProposals: async (
      request: DataConnectionWriteBackProposalDrainRequest,
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionWriteBackProposalDrainResponse> => {
      const limit = boundedWriteBackProposalDrainLimit(request.limit);
      const drain = async (): Promise<DataConnectionWriteBackProposalDrainResponse> => {
        const dueAt = new Date().toISOString();
        const [runnable, skipped] = await Promise.all([
          writeBackProposalStore.listCandidates("runnable", dueAt, limit, filters),
          writeBackProposalStore.listCandidates("non_runnable", dueAt, limit, filters)
        ]);
        const executions: DataConnectionWriteBackProposalExecutionResponse[] = [];
        let reconciled = 0;
        for (const proposal of runnable) {
          const execution = await executeWriteBackProposal(proposal.proposalId, {
            ...(request.actor ? { actor: request.actor } : {}),
            ...(request.reason ? { reason: request.reason } : {})
          }, filters);
          if (!execution) continue;
          executions.push(execution);
          if (!request.autoReconcileRevisionConflicts || !proposalExecutionHasRevisionConflict(execution)) continue;
          const reconciledProposal = await writeBackProposalStore.reconcileRevision(
            proposal.proposalId,
            {
              ...(request.actor ? { actor: request.actor } : {}),
              reason: request.reason ?? "Auto-reconcile Codebeamer revision conflict during writeback proposal drain."
            },
            filters
          );
          if (!reconciledProposal) continue;
          reconciled += 1;
          const retried = await executeWriteBackProposal(proposal.proposalId, {
            ...(request.actor ? { actor: request.actor } : {}),
            reason: request.reason ?? "Retry after auto-reconciled Codebeamer revision conflict."
          }, filters);
          if (retried) executions.push(retried);
        }
        return {
          ok: executions.every((execution) => execution.ok),
          kind: "data_connection_writeback_proposal_drain",
          generatedAt: new Date().toISOString(),
          executions,
          skipped,
          summary: {
            requested: runnable.length,
            executed: executions.length,
            completed: executions.filter((execution) => execution.summary.blocked === 0).length,
            blocked: executions.filter((execution) => execution.summary.blocked > 0).length,
            reconciled,
            skipped: skipped.length
          }
        };
      };
      return options.persistence?.withAdvisoryLock
        ? options.persistence.withAdvisoryLock(writeBackProposalDrainLockKey(filters), drain)
        : drain();
    },
    runOperation: async (
      request: DataConnectionOperationRequest,
      executionOptions = {}
    ): Promise<DataConnectionOperationResponse> => {
      const scopedRegistry = await registry(request);
      const response = await executeDataConnectionOperationForRegistry(
        operationStore,
        scopedRegistry,
        request,
        {
          adapters: await runtimeAdaptersForSource(request.targetId, request, scopedRegistry),
          signal: executionOptions.signal,
          budget: executionOptions.budget,
          rateLimits: webhookRateLimits
        }
      );
      registryMaterializer.invalidate();
      connectorHealthEvidenceCache.clear();
      return response;
    },
    writeBackRecords: async (request: DataConnectionWriteBackRequest): Promise<DataConnectionWriteBackResponse> => {
      const currentRegistry = await writeBackRegistry(request);
      return executeDataConnectionWriteBackForRegistry(
        operationStore,
        currentRegistry,
        request,
        {
          adapters: await runtimeAdaptersForSource(writeBackSourceId(currentRegistry, request), request, currentRegistry),
          proposalStore: writeBackProposalStore
        }
      );
    },
    listConnectorAgents: async (filters): Promise<DataConnectionConnectorAgentsResponse> =>
      connectorAgentRegistry.listAgents(filters),
    registerConnectorAgent: async (
      request: DataConnectionConnectorAgentRegistrationRequest,
      filters
    ): Promise<DataConnectionConnectorAgentRegistrationResponse> =>
      connectorAgentRegistry.registerAgent(request, filters),
    recordConnectorAgentHeartbeat: async (
      request: DataConnectionConnectorAgentHeartbeatRequest,
      filters
    ): Promise<DataConnectionConnectorAgentHeartbeatResponse> =>
      connectorAgentRegistry.recordHeartbeat(request, filters),
    planSyncs: async (request: DataConnectionSyncRunRequest, executionOptions: DataConnectionExecutionOptions = {}) =>
      planSyncRequest(request, executionOptions),
    runSyncs: async (
      request: DataConnectionSyncRunRequest,
      executionOptions: DataConnectionExecutionOptions = {}
    ): Promise<DataConnectionSyncRunResponse> => runSyncRequest(request, executionOptions)
  };
}

export function syncExecutionBudget(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest,
  inherited: DataConnectionExecutionOptions["budget"]
): DataConnectionExecutionOptions["budget"] {
  const configuredDurations = request.syncIds
    .map((syncId) => registry.syncs.find((sync) => sync.id === syncId)?.configuration?.maximumDurationMs)
    .filter((duration): duration is number => typeof duration === "number" && Number.isFinite(duration) && duration > 0);
  const maximumDurationMs = configuredDurations.length
    ? Math.min(...configuredDurations)
    : undefined;
  if (maximumDurationMs === undefined && !inherited) return undefined;
  const inheritedMaximum = inherited?.maxWallClockMs;
  return {
    ...(inherited ?? {}),
    ...(maximumDurationMs !== undefined
      ? {
          maxWallClockMs: inheritedMaximum === undefined
            ? maximumDurationMs
            : Math.min(inheritedMaximum, maximumDurationMs)
        }
      : {})
  };
}

export function dataConnectionSyncRequestForRegistry(
  request: DataConnectionSyncRunRequest,
  registry: DataConnectionRegistryResponse
): DataConnectionSyncRunRequest {
  const projectSourcePriority = new Map((registry.sources ?? []).map((source) => {
    const bindings = request.projectId
      ? source.projectBindings?.filter((binding) => binding.projectId === request.projectId) ?? []
      : [];
    const priority = bindings.some((binding) => binding.configurationOwner === "project")
      ? 2
      : bindings.length
        ? 1
        : 0;
    return [source.id, priority] as const;
  }));
  return {
    ...request,
    syncIds: request.syncIds.map((requestedId) => {
      const matches = registry.syncs.filter((sync) => sync.id === requestedId || sync.connectorSyncId === requestedId);
      const preferred = matches.reduce((current, candidate) =>
        (projectSourcePriority.get(candidate.sourceId) ?? 0) > (projectSourcePriority.get(current.sourceId) ?? 0)
          ? candidate
          : current
      , matches[0]);
      return preferred?.id ?? requestedId;
    })
  };
}

function dataConnectionMirrorProjectionTenant(scope: unknown): {
  organizationId?: string;
  spaceId?: string;
} {
  const record = scope && typeof scope === "object" ? scope as Record<string, unknown> : {};
  const organizationId = textValue(record.organizationId);
  const spaceId = textValue(record.spaceId);
  return {
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {})
  };
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function authorizedDataConnectionRecords<T extends { security?: DataConnectionSourceAccessPolicy }>(
  records: T[],
  scope: DataConnectionProjectScope
): T[] {
  return records.filter((record) => dataConnectionSourceAccessAllowed(record.security, scope));
}

function dataConnectionRecordAuthorizer(
  scope: DataConnectionProjectScope
): ((record: { security?: DataConnectionSourceAccessPolicy }) => boolean) | undefined {
  if (!scope.actor && !scope.actorGroups?.length && !scope.sourceAccessMode) return undefined;
  return (record) => dataConnectionSourceAccessAllowed(record.security, scope);
}

function authorizedMirroredDatasetRowPage(
  page: DataConnectionMirroredDatasetRowPage,
  scope: DataConnectionProjectScope
): DataConnectionMirroredDatasetRowPage {
  const rows = authorizedDataConnectionRecords(page.rows, scope);
  if (rows.length === page.rows.length) {
    return { ...page, rows };
  }
  return {
    ...page,
    rows,
    summary: {
      total: rows.length,
      active: rows.filter((row) => row.active).length,
      deleted: rows.filter((row) => !row.active).length
    }
  };
}

function trustedSourceMirrorRun(
  request: DataConnectionSourceMirrorRunRecord,
  scope: DataConnectionProjectScope
): DataConnectionSourceMirrorRunRecord {
  const scoped = {
    ...request,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
  if (!scope.projectId) delete scoped.projectId;
  if (!scope.resourceId) delete scoped.resourceId;
  if (!scope.resourceType) delete scoped.resourceType;
  return scoped;
}

function trustedMirrorSchemaReviewDecision(
  request: DataConnectionMirrorSchemaReviewDecisionRequest,
  scope: DataConnectionProjectScope
): DataConnectionMirrorSchemaReviewDecisionRequest {
  return {
    decision: request.decision,
    decidedBy: request.decidedBy?.trim() || scope.actor,
    ...(request.reason?.trim() ? { reason: request.reason.trim() } : {})
  };
}

function governedDatasetRowFilters(
  filters: DataConnectionGovernedDatasetQueryScope
): DataConnectionMirroredDatasetRowScope {
  return {
    ...filters,
    active: filters.active ?? true
  };
}

function governedDatasetGovernanceFilters(
  filters: DataConnectionGovernedDatasetQueryScope
): DataConnectionSourceMirrorGovernanceScope {
  return {
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
    ...(filters.actor ? { actor: filters.actor } : {}),
    ...(filters.actorGroups ? { actorGroups: filters.actorGroups } : {}),
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
    ...(filters.spaceId ? { spaceId: filters.spaceId } : {}),
    ...propagatedProjectAccessElevation(filters),
    ...(filters.mirrorId ? { mirrorId: filters.mirrorId } : {}),
    ...(filters.sourceId ? { sourceId: filters.sourceId } : {}),
    ...(filters.sourceInstanceId ? { sourceInstanceId: filters.sourceInstanceId } : {}),
    ...(filters.targetDatasetId ? { targetDatasetId: filters.targetDatasetId } : {}),
    ...(filters.targetObjectTypeId ? { targetObjectTypeId: filters.targetObjectTypeId } : {}),
    ...(filters.schemaDigest ? { schemaDigest: filters.schemaDigest } : {}),
    ...(filters.staleAfterSeconds ? { staleAfterSeconds: filters.staleAfterSeconds } : {})
  };
}

function syncScheduleKernelReadRowFilters(
  schedule: DataConnectionSyncScheduleRecord,
  run?: Pick<
    DataConnectionSyncRunRecord,
    "projectId" | "resourceId" | "resourceType" | "sourceId" | "objectRefs" | "materializationTarget"
  >
): DataConnectionGovernedDatasetQueryScope {
  const materializedResourceId = run?.materializationTarget?.kind === "dataset"
    ? run.materializationTarget.resourceId
    : undefined;
  const resourceId = run?.resourceId ?? materializedResourceId ?? schedule.resourceId;
  const targetObjectTypeId = run?.objectRefs?.length === 1 ? run.objectRefs[0] : undefined;
  return {
    ...(run?.projectId ?? schedule.projectId ? { projectId: run?.projectId ?? schedule.projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(run?.resourceType ?? schedule.resourceType ?? materializedResourceId
      ? { resourceType: run?.resourceType ?? schedule.resourceType ?? "dataset" }
      : {}),
    sourceId: run?.sourceId ?? schedule.sourceId,
    ...(targetObjectTypeId ? { targetObjectTypeId } : {})
  };
}

function syncScheduleDrainLockKey(scope: DataConnectionProjectScope): string {
  const tenant = requireDataConnectionTenantScope(scope);
  return [
    "data-connection-sync-schedule-drain",
    tenant.organizationId,
    tenant.spaceId,
    scope.projectId ?? "global"
  ].join(":");
}

function writeBackProposalDrainLockKey(scope: DataConnectionProjectScope): string {
  const tenant = requireDataConnectionTenantScope(scope);
  return [
    "data-connection-writeback-proposal-drain",
    tenant.organizationId,
    tenant.spaceId,
    scope.projectId ?? "global",
    scope.resourceId ?? "global",
    scope.resourceType ?? "global"
  ].join(":");
}

function requiredDataConnectionAlertActor(actor: string | undefined): string {
  const normalized = actor?.trim();
  if (!normalized) {
    throw new Error("Data Connection source mirror alerts require an authenticated actor");
  }
  return normalized;
}

import { readDataConnectionSyncArtifactRows } from "../sync/read_sync_artifact_rows.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { syncScheduleKernelReadRowFilters, syncScheduleDrainLockKey, requiredDataConnectionAlertActor } from './service_scope_helpers.js';
import {createDataConnectionRuntimeAuthorization} from "../scope/source_runtime_commands.js";
import { scopeDataConnectionRuntimeAuthority, sourceRuntimeReauthorization, readRuntimeAuthorizedSourcePage, type ResolveDataConnectionSourceRuntimeAuthority } from "../scope/source_runtime_authority.js";
import { withProjectCadUnitPolicy } from "./cad_takeoff/project_units.js";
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
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  dataConnectionBranchResolutionOrder,
  requireDataConnectionTenantScope
} from "../scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../scope/scope.js";
import { governedCadScenePayloadPreview, isCadScenePayloadObject } from "./cad_takeoff/scene_payload_access.js";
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
  listAllDataConnectionSyncScheduleRecords,
  listDataConnectionSyncSchedules,
  reconcileDataConnectionSyncScheduleHealth,
  upsertDataConnectionSyncSchedule
} from "../sync/schedules.js";
import {
  controlDataConnectionSourceMirrorCheckpoint,
  drainDataConnectionSourceMirrorCheckpoints
} from "../sync/source_mirror_worker.js";
import { uniqueSyncIds } from "../sync/sync_run_planner.js";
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
import { syncPreviewFromSnapshotPages } from "../sync/sync_preview_snapshot_pages.js";
import {
  prepareApprovedDataConnectionWriteBackProposal,
  executeDataConnectionWriteBackForRegistry
} from "../writeback/writeback.js";
import {
  createDataConnectionSyncRunStore
} from "../storage/sync_run_store.js";
import { createDataConnectionSyncScheduleStore } from "../storage/sync_schedule_store.js";
import {executeDataConnectionNativeCommand} from "../storage/native_command_receipt.js";
import {controlDataConnectionSyncSchedule} from "../sync/schedule_control.js";
import { scheduledMirrorRequester, type SchedulePrincipalResolver } from "../sync/scheduled_mirror_requester.js";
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
import {
  assertWriteBackProposalDispatchable,
  DataConnectionWriteBackDispatchConflict,
  withWriteBackProposalLock
} from "../writeback/writeback_proposal_dispatch.js";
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
  projects?: Pick<PlatformProjectService, "getProject" | "getResource">;
  /** Trusted composed-adapter owner resolver; never supplied by public source configuration. */
  resolveSourceRuntimeAuthority?: ResolveDataConnectionSourceRuntimeAuthority;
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
    scopeDataConnectionRuntimeAuthority(await registryWithConnectorHealth(await registryMaterializer.loadScopedRegistry(filters), filters), filters, options.resolveSourceRuntimeAuthority);
  const readCodeDependencyRegistry = async (sourceRids: readonly string[], filters: DataConnectionProjectScope) => {
    if (!sourceRids.length || sourceRids.length > 100 || sourceRids.some(rid => typeof rid !== "string" || !rid.trim() || rid.length > 512))
      throw Object.assign(new Error("Code source dependency selection is invalid"), {status: 400});
    const requested = new Set(sourceRids);
    const matches = (source: DataConnectionRegistryResponse["sources"][number]) => requested.has(source.id) || Boolean(source.rid && requested.has(source.rid));
    const full = await registryMaterializer.loadScopedRegistry(filters);
    const webhooks = [...full.webhooks];
    const sources = full.sources.filter(matches);
    const sourceScopes = new Map(sources.map(source => [source.id, filters]));
    const unresolved = () => sourceRids.filter(rid => !sources.some(source => source.id === rid || source.rid === rid));
    if (unresolved().length) {
      // A declared native reference may name a legitimately shared Source in
      // another project. Resolve its real bindings, then ask each Project owner;
      // neither the declaration nor tenant catalog grants access.
      const configured = await registryMaterializer.loadFullRegistry();
      const projects = new Set(configured.sources.filter(source => unresolved().includes(source.id)
        || Boolean(source.rid && unresolved().includes(source.rid))).flatMap(source => source.projectBindings?.map(binding => binding.projectId) ?? []));
      if (projects.size > 100) throw Object.assign(new Error("Code source dependency closure exceeds its project budget"), {status: 413});
      for (const projectId of projects) {
        if (projectId === filters.projectId) continue;
        const candidate = await registryMaterializer.loadScopedRegistry({...filters, projectId, resourceId: undefined, resourceType: undefined});
        for (const source of candidate.sources.filter(matches)) if (!sources.some(current => current.id === source.id)) {
          sources.push(source); sourceScopes.set(source.id, {...filters, projectId, resourceId: undefined, resourceType: undefined});
        }
        webhooks.push(...candidate.webhooks.filter(webhook => !webhooks.some(current => current.id === webhook.id)));
      }
    }
    const ids = new Set(sources.map(source => source.id));
    // Installation/runtime witnesses run only for the actual consumed sources.
    const selected = await registryWithConnectorHealth({...full, sources,
      syncs: full.syncs.filter(sync => ids.has(sync.sourceId)),
      webhooks: webhooks.filter(webhook => ids.has(webhook.sourceId))}, filters);
    const currentSources: typeof sources = [];
    for (const source of selected.sources) {
      const current = await scopeDataConnectionRuntimeAuthority({...selected, sources: [source]},
        sourceScopes.get(source.id) ?? filters, options.resolveSourceRuntimeAuthority);
      currentSources.push(...current.sources);
    }
    return {...selected, sources: currentSources};
  };
  const runtimeAdaptersForSources = async (
    sourceIds: Array<string | undefined>,
    filters: DataConnectionProjectScope = {},
    scopedRegistry?: DataConnectionRegistryResponse
  ) => {
    const requestedSourceIds = Array.from(new Set(sourceIds.filter((sourceId): sourceId is string => Boolean(sourceId))));
    const governed = (items: DataConnectionConnectorAdapter[]) => items.map(adapter => withProjectCadUnitPolicy(adapter, options.projects, filters));
    const currentRegistry = scopedRegistry ?? await registry(filters);
    if (!requestedSourceIds.length) return governed(options.resolveSourceRuntimeAuthority
      ? adapters.filter(adapter => currentRegistry.sources.some(source => source.kind === adapter.manifest.sourceTypeId)) : adapters);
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
    return governed(uniqueAdapters.length ? uniqueAdapters : options.resolveSourceRuntimeAuthority ? [] : adapters);
  };
  const runtimeAdaptersForSource = (
    sourceId: string | undefined,
    filters: DataConnectionProjectScope = {},
    scopedRegistry?: DataConnectionRegistryResponse
  ) => runtimeAdaptersForSources([sourceId], filters, scopedRegistry);
  const runtimeAuthority = createDataConnectionRuntimeAuthorization(registry, options.resolveSourceRuntimeAuthority);
  const writeBackRegistry = async (request: DataConnectionWriteBackSourceLookup) => {
    const scoped = await registry(request);
    if (registryHasWriteBackSource(scoped, request)) return scoped;
    if (!request.projectId && !request.resourceId && !request.resourceType) return scoped;
    const full = await scopeDataConnectionRuntimeAuthority(await registryWithConnectorHealth(await registryMaterializer.loadFullRegistry(), request), request, options.resolveSourceRuntimeAuthority);
    return registryHasWriteBackSource(full, request) ? full : scoped;
  };
  const registryForSyncIds = async (syncIds: string[], scope: DataConnectionProjectScope = {}) => {
    const fullRegistry = await scopeDataConnectionRuntimeAuthority(await registryWithConnectorHealth(await registryMaterializer.loadFullRegistry(), scope), scope, options.resolveSourceRuntimeAuthority);
    const requestedSyncIds = new Set(uniqueSyncIds(syncIds));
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
    executionOptions: DataConnectionExecutionOptions = {},
    refreshRequester?: ReturnType<typeof scheduledMirrorRequester>
  ): Promise<DataConnectionSyncRunResponse> => {
    const mirrorTenant = dataConnectionMirrorProjectionTenant(request);
    const currentRegistry = await syncRegistry(request);
    const resolvedRequest = dataConnectionSyncRequestForRegistry(request, currentRegistry);
    const runtimeSourceIds = resolvedRequest.syncIds
      ?.map((syncId) => currentRegistry.syncs.find((sync) => sync.id === syncId)?.sourceId)
      ?? [];
    const reauthorizeRuntime = sourceRuntimeReauthorization(currentRegistry.sources.filter(source => runtimeSourceIds.includes(source.id)), request, options.resolveSourceRuntimeAuthority);
    const authorize = async () => { await reauthorizeRuntime(); await executionOptions.authorize?.(); };
    await authorize();
    return runDataConnectionSyncsForRegistry(
      syncRunStore,
      currentRegistry,
      resolvedRequest,
      {
        adapters: await runtimeAdaptersForSources(runtimeSourceIds, resolvedRequest, currentRegistry),
        signal: executionOptions.signal,
        authorize,
        checkpointStore: sourceMirrorStore,
        budget: syncExecutionBudget(currentRegistry, resolvedRequest, executionOptions.budget),
        connectorArtifacts: connectorArtifactStore,
        operationalPolicy: executionOptions.operationalPolicy,
        mirrorProjection: options.persistence
          ? {
              executionActor: refreshRequester,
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
    const reauthorizeRuntime = sourceRuntimeReauthorization(currentRegistry.sources.filter(source => runtimeSourceIds.includes(source.id)), request, options.resolveSourceRuntimeAuthority);
    await reauthorizeRuntime();
    const result = await planDataConnectionSyncsForRegistry(
      currentRegistry,
      resolvedRequest,
      {
        adapters: await runtimeAdaptersForSources(runtimeSourceIds, resolvedRequest, currentRegistry),
        signal: executionOptions.signal,
        budget: executionOptions.budget
      }
    );
    await reauthorizeRuntime();
    return result;
  };
  const executeWriteBackProposal = async (
    proposalId: string,
    request: DataConnectionWriteBackProposalExecutionRequest,
    filters: DataConnectionProjectScope,
    dueAt?: string
  ): Promise<DataConnectionWriteBackProposalExecutionResponse | null> => {
    const dispatch = await withWriteBackProposalLock(options.persistence, storage.namespace, filters, proposalId, async () => {
      const proposal = await writeBackProposalStore.get(proposalId, filters);
      if (!proposal) return null;
      assertWriteBackProposalDispatchable(proposal, dueAt);
      const currentRegistry = await writeBackRegistry(proposal);
      const sourceId = writeBackSourceId(currentRegistry, proposal);
      const runtimeOptions = await runtimeAuthority.options(proposal, [sourceId ?? ""], {});
      return prepareApprovedDataConnectionWriteBackProposal(writeBackProposalStore, currentRegistry, proposal, request, {
        authorize: runtimeOptions.authorize,
        adapters: await runtimeAdaptersForSource(sourceId, proposal, currentRegistry)
      });
    });
    return dispatch ? dispatch() : null;
  };

  const service: DataConnectionService = {
    registry,
    readCodeDependencyRegistry,
    controlSyncSchedule: (scheduleId, request, scope, executionOptions) => controlDataConnectionSyncSchedule(service,
      {persistence: options.persistence, namespace: storage.namespace}, scheduleId, request, scope, executionOptions),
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
    sourceSchema: async (sourceId: string, filters: DataConnectionProjectScope = {}): Promise<DataConnectionSourceSchemaResponse | null> => runtimeAuthority.readSource(filters, sourceId, async scopedRegistry => loadVisibleDataConnectionSourceSchema({
        registry: scopedRegistry,
        sourceId,
        scope: filters,
        loadSnapshot: async (id) => {
          const source = scopedRegistry.sources.find(candidate => candidate.id === id);
          const runtimeAdapters = await runtimeAdaptersForSource(id, filters, scopedRegistry);
          return source?.kind === "cad-drawing-open-source" && source.objectRefs?.length === 1
            ? dataConnectionObjectSchemaSnapshotFromConnectors(runtimeAdapters, source.objectRefs[0]!, source.kind, id)
            : dataConnectionSourceSchemaSnapshotFromConnectors(runtimeAdapters, id);
        }
      })),
    sourcePreview: async (
      sourceId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourcePreviewResponse | null> => runtimeAuthority.readSource(filters, sourceId, async scopedRegistry => loadVisibleDataConnectionSourcePreview({
        registry: scopedRegistry,
        sourceId,
        request,
        scope: filters,
        loadSnapshot: async (id, snapshotRequest) => {
          const source = scopedRegistry.sources.find(candidate => candidate.id === id);
          const runtimeAdapters = await runtimeAdaptersForSource(id, filters, scopedRegistry);
          return source?.kind === "cad-drawing-open-source" && source.objectRefs?.length === 1
            ? dataConnectionObjectPreviewSnapshotFromConnectors(runtimeAdapters, source.objectRefs[0]!, snapshotRequest, source.kind, id)
            : dataConnectionSourcePreviewSnapshotFromConnectors(runtimeAdapters, id, snapshotRequest);
        }
      })),
    syncPreview: async (
      syncId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {}
    ): Promise<DataConnectionSourcePreviewResponse | null> => {
      const scopedRegistry = await registry(filters);
      const sourceId = scopedRegistry.syncs.find(sync => sync.id === syncId)?.sourceId;
      const reauthorizeRuntime = sourceRuntimeReauthorization(scopedRegistry.sources.filter(source => source.id === sourceId), filters, options.resolveSourceRuntimeAuthority);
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
        await reauthorizeRuntime();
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
    ): Promise<DataConnectionSourceSchemaResponse | null> => runtimeAuthority.readObject(filters, sourceTypeId, sourceId, async () =>
      dataConnectionObjectSchemaSnapshotFromConnectors(
        await runtimeAdaptersForSource(sourceId, filters),
        objectRef,
        sourceTypeId
            )),
    connectorObjectPreview: async (
      objectRef: string,
      sourceTypeId: string,
      request: DataConnectionSourcePreviewRequest = {},
      filters: DataConnectionProjectScope = {},
      sourceId?: string
    ): Promise<DataConnectionSourcePreviewResponse | null> => runtimeAuthority.readObject(filters, sourceTypeId, sourceId, async () => {
      if (isCadScenePayloadObject(objectRef)) return governedCadScenePayloadPreview({
        objectRef, sourceTypeId, sourceId, request, scope: filters, registry: () => registry(filters),
        resolveAdapter: async (scopedRegistry, id) => {
          const source = scopedRegistry.sources.find((item) => item.id === id)!;
          if (source.projectBindings?.some((binding) => binding.projectId === filters.projectId && binding.origin === "configured_source")) {
            const configured = await configuredSourceRuntimeAdapters({ sourceIds: [id], scope: filters,
              registry: scopedRegistry, persistence: options.persistence, storage: options.storage,
              secrets: sourceCredentialStore, connectorServiceFetch: options.connectorServiceFetch });
            const adapter = configured.find((adapter) => adapter.sourceIds?.includes(id));
            return adapter && withProjectCadUnitPolicy(adapter, options.projects, filters);
          }
          const adapter = adapters.find((adapter) => adapter.sourceIds?.includes(id) && adapter.manifest.sourceTypeId === sourceTypeId);
          return adapter && withProjectCadUnitPolicy(adapter, options.projects, filters);
        }
      });
      return dataConnectionObjectPreviewSnapshotFromConnectors(
        await runtimeAdaptersForSource(sourceId, filters),
        objectRef,
        request,
        sourceTypeId
      );
    }),
    listRuns: async (limit, filters: DataConnectionSyncRunListScope = {}): Promise<DataConnectionSyncRunsResponse> =>
      readRuntimeAuthorizedSourcePage(options.resolveSourceRuntimeAuthority ? await registry(filters) : undefined, filters, options.resolveSourceRuntimeAuthority, () => listDataConnectionSyncRuns(syncRunStore, limit, filters)),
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
      readRuntimeAuthorizedSourcePage(options.resolveSourceRuntimeAuthority ? await registry(filters) : undefined, filters, options.resolveSourceRuntimeAuthority, () => listDataConnectionSyncSchedules(syncScheduleStore, limit, filters)),
    reconcileSyncScheduleHealth: async (
      filters: DataConnectionProjectScope = {}
    ): Promise<void> => {
      const scopedFilters = {
        ...filters,
        ...requireDataConnectionTenantScope(filters)
      };
      const schedules = await listAllDataConnectionSyncScheduleRecords(syncScheduleStore, scopedFilters);
      await reconcileDataConnectionSyncScheduleHealth(
        syncScheduleStore,
        await registryForSchedules(schedules, scopedFilters),
        scopedFilters
      );
    },
    upsertSyncSchedule: async (
      request: DataConnectionSyncScheduleUpsertRequest,
      filters: DataConnectionProjectScope = {},
      executionOptions: DataConnectionExecutionOptions = {}
    ): Promise<DataConnectionSyncScheduleResponse> => {
      const scopedRegistry = await registryForSyncIds([request.syncId], { ...request, ...filters });
      return upsertDataConnectionSyncSchedule(
        syncScheduleStore,
        scopedRegistry,
        { ...request, ...filters },
        filters,
        async (schedule) => {
          // The configured adapter lookup and the operation audit both use this request as their scope.
          const operationRequest: DataConnectionOperationRequest & DataConnectionProjectScope = {
            ...requireDataConnectionTenantScope(filters),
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
              rateLimits: webhookRateLimits,
              authorize: executionOptions.authorize
            }
          );
          return {
            ok: response.ok && response.operation.status === "completed",
            diagnostics: response.operation.diagnostics.length
              ? response.operation.diagnostics
              : [response.operation.detail]
          };
        },
        executionOptions.authorize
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
      filters: DataConnectionProjectScope = {},
      resolveSchedulePrincipal?: SchedulePrincipalResolver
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
        (runRequest, operationalPolicy, schedule) => runSyncRequest({
          ...runRequest,
          organizationId: scopedFilters.organizationId,
          spaceId: scopedFilters.spaceId
        }, operationalPolicy ? {
          budget: { ...operationalPolicy.executionBudget, maxSyncs: 1 },
          operationalPolicy
        } : {}, resolveSchedulePrincipal ? scheduledMirrorRequester(
          schedule, scopedFilters, syncScheduleStore, options.projects, registry, resolveSchedulePrincipal
        ) : undefined),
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
    readSyncArtifactRows: (snapshotId, artifactId, scope) => readDataConnectionSyncArtifactRows({store: syncRunStore, artifacts: connectorArtifactStore, registry, projects: options.projects}, snapshotId, artifactId, scope),
    listSyncSnapshots: async (limit, filters: DataConnectionSyncSnapshotListScope = {}): Promise<DataConnectionSyncSnapshotsResponse> =>
      readRuntimeAuthorizedSourcePage(options.resolveSourceRuntimeAuthority ? await registry(filters) : undefined, filters, options.resolveSourceRuntimeAuthority, () => listDataConnectionSyncSnapshots(syncRunStore, limit, filters)),
    listOperations: async (limit, filters: DataConnectionOperationListScope = {}): Promise<DataConnectionOperationsResponse> =>
      readRuntimeAuthorizedSourcePage(options.resolveSourceRuntimeAuthority ? await registry(filters) : undefined, filters, options.resolveSourceRuntimeAuthority, () => listDataConnectionOperations(operationStore, limit, filters)),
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
      const proposal = await withWriteBackProposalLock(options.persistence, storage.namespace, filters, proposalId, () =>
        writeBackProposalStore.decide(proposalId, decision, request, filters)
      );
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
      const proposal = await withWriteBackProposalLock(options.persistence, storage.namespace, filters, proposalId, () =>
        writeBackProposalStore.reconcileRevision(proposalId, request, filters)
      );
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
      const dueAt = new Date().toISOString();
      const [runnable, skipped] = await Promise.all([
        writeBackProposalStore.listCandidates("runnable", dueAt, limit, filters),
        writeBackProposalStore.listCandidates("non_runnable", dueAt, limit, filters)
      ]);
      const executions: DataConnectionWriteBackProposalExecutionResponse[] = [];
      let reconciled = 0;
      for (const { proposalId } of runnable) {
        try {
          const execution = await executeWriteBackProposal(proposalId, {
            ...(request.actor ? { actor: request.actor } : {}),
            ...(request.reason ? { reason: request.reason } : {})
          }, filters, dueAt);
          if (!execution) continue;
          executions.push(execution);
          if (!request.autoReconcileRevisionConflicts || execution.proposal.executionDispatch ||
            !proposalExecutionHasRevisionConflict(execution)) continue;
          const reconciledProposal = await withWriteBackProposalLock(options.persistence, storage.namespace, filters, proposalId, async () => {
            const current = await writeBackProposalStore.get(proposalId, filters);
            if (current?.status !== "execution_failed" || current.executionDispatch ||
              current.executionOperationId !== execution.operation.operationId) return null;
            return writeBackProposalStore.reconcileRevision(proposalId, {
              ...(request.actor ? { actor: request.actor } : {}),
              reason: request.reason ?? "Auto-reconcile Codebeamer revision conflict during writeback proposal drain."
            }, filters);
          });
          if (!reconciledProposal) continue;
          reconciled += 1;
          const retried = await executeWriteBackProposal(proposalId, {
            ...(request.actor ? { actor: request.actor } : {}),
            reason: request.reason ?? "Retry after auto-reconciled Codebeamer revision conflict."
          }, filters, dueAt);
          if (retried) executions.push(retried);
        } catch (error) {
          if (!(error instanceof DataConnectionWriteBackDispatchConflict)) throw error;
          const current = await writeBackProposalStore.get(proposalId, filters);
          if (current && !skipped.some((proposal) => proposal.proposalId === proposalId)) skipped.push(current);
        }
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
          completed: executions.filter((execution) => execution.ok).length,
          blocked: executions.filter((execution) => !execution.ok).length,
          reconciled,
          skipped: skipped.length
        }
      };
    },
    runOperation: async (
      request: DataConnectionOperationRequest,
      executionOptions = {}
    ): Promise<DataConnectionOperationResponse> => {
      executionOptions = await runtimeAuthority.options(request, request.operationType === "test_source" ? [request.targetId ?? ""] : [], executionOptions);
      return executeDataConnectionNativeCommand({persistence: options.persistence, namespace: storage.namespace, action: "test_source", scope: {...request, actor: request.requestedBy},
        idempotencyKey: request.operationType === "test_source" ? request.idempotencyKey : undefined, request,
        authorityRevision: executionOptions.authorityRevision, authorize: executionOptions.authorize}, async () => {
      const scopedRegistry = await registry(request);
      await executionOptions.authorize?.();
      const response = await executeDataConnectionOperationForRegistry(
        operationStore,
        scopedRegistry,
        request,
        {
          ...executionOptions,
          adapters: await runtimeAdaptersForSource(request.targetId, request, scopedRegistry),
          rateLimits: webhookRateLimits
        }
      );
      await executionOptions.authorize?.();
      registryMaterializer.invalidate();
      connectorHealthEvidenceCache.clear();
      return response;
      });
    },
    writeBackRecords: async (request: DataConnectionWriteBackRequest): Promise<DataConnectionWriteBackResponse> => {
      const currentRegistry = await writeBackRegistry(request);
      const runtimeOptions = await runtimeAuthority.options(request, [writeBackSourceId(currentRegistry, request) ?? ""], {});
      return executeDataConnectionWriteBackForRegistry(
        operationStore,
        currentRegistry,
        request,
        {
          authorize: runtimeOptions.authorize,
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
    runSyncs: (request, executionOptions = {}) => runtimeAuthority.executeSync(request, executionOptions,
      {persistence: options.persistence, namespace: storage.namespace}, syncRegistry, runSyncRequest)
  };
  return service;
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
    syncIds: uniqueSyncIds(request.syncIds).map((requestedId) => {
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

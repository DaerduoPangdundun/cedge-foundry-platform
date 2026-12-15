import type {
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncRunsResponse,
  DataConnectionSyncSnapshotsResponse
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type {
  DataConnectionProjectScope,
  DataConnectionSyncRunListScope,
  DataConnectionSyncSnapshotListScope
} from "../scope/project_scope.js";
import {
  scopeDataConnectionSyncRuns,
  scopeDataConnectionSyncSnapshots
} from "../scope/scope.js";
import { syncRunFinishedAfter } from "../scope/sync_run_window.js";
import type { DataConnectionConnectorAdapter } from "../connectors/adapter.js";
import type { DataConnectionConnectorArtifactStore } from "../connectors/connector_artifact_store.js";
import { maxConnectorSyncs, type DataConnectionConnectorExecutionBudget } from "../connectors/execution_budget.js";
import {
  planConnectorBackedDataConnectionSyncs,
  runConnectorBackedDataConnectionSyncs
} from "../connectors/sync_executor.js";
import {
  type DataConnectionMirrorProjectionOptions,
  writeDataConnectionSyncMirrorProjections
} from "./mirror_projection.js";
import { planDataConnectionSyncRunsForRegistry, uniqueSyncIds } from "./sync_run_planner.js";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";
import { dataConnectionSyncRequestWithAuthoritativeCheckpoint } from "./authoritative_checkpoint.js";
import type { DataConnectionSyncRunStore } from "../storage/sync_run_store.js";
import { dataConnectionRunWithMaterialization } from "./materialization.js";
import { dataConnectionOperationalPolicyBlockers } from "./operational_policy.js";
import {
  dataConnectionMaterializationVersionEventOperation,
  dataConnectionMaterializationRunsRequiringStage,
  recoverExpiredDataConnectionMaterializationVersions
} from "./materialization_version.js";

export interface DataConnectionSyncRunExecutionOptions {
  authorize?: () => Promise<void>;
  adapters?: DataConnectionConnectorAdapter[];
  signal?: AbortSignal;
  budget?: DataConnectionConnectorExecutionBudget;
  connectorArtifacts?: DataConnectionConnectorArtifactStore;
  checkpointStore?: Pick<DataConnectionSourceMirrorStore, "resolveCheckpointCursor">;
  mirrorProjection?: DataConnectionMirrorProjectionOptions;
  operationalPolicy?: DataConnectionSyncScheduleOperationalPolicy;
  lockTimeoutMs?: number;
}

export async function listDataConnectionSyncRuns(
  store: DataConnectionSyncRunStore,
  limit = 30,
  filters: DataConnectionSyncRunListScope = {}
): Promise<DataConnectionSyncRunsResponse> {
  const boundedLimit = Math.max(1, Math.min(200, Math.floor(Number.isFinite(limit) ? limit : 30)));
  const { cursor, sourceId, syncId, finishedAfter, ...scope } = filters;
  const page = await store.listRunsPage({
    ...scope,
    ...(sourceId ? { sourceId } : {}),
    ...(syncId ? { syncId } : {}),
    ...(finishedAfter !== undefined ? { finishedAfter } : {}),
    limit: boundedLimit,
    ...(cursor ? { cursor } : {})
  });
  const scopedRuns = scopeDataConnectionSyncRuns(page.runs, scope)
    .filter((run) => (!sourceId || run.sourceId === sourceId) && (!syncId || run.syncId === syncId)
      && syncRunFinishedAfter(run.finishedAt, finishedAfter));
  // Keep the persistence order paired with its keyset cursor, including timestamp ties.
  return {
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: new Date().toISOString(),
    root: store.root,
    items: scopedRuns.slice(0, boundedLimit),
    page: { limit: boundedLimit, nextCursor: page.nextCursor ?? null }
};
}

export async function listDataConnectionSyncSnapshots(
  store: DataConnectionSyncRunStore,
  limit = 30,
  filters: DataConnectionSyncSnapshotListScope = {}
): Promise<DataConnectionSyncSnapshotsResponse> {
  const boundedLimit = Math.max(1, Math.min(200, Math.floor(Number.isFinite(limit) ? limit : 30)));
  const { cursor, ...scope } = filters;
  const page = await store.listSnapshotsPage({
    ...scope,
    limit: boundedLimit,
    ...(cursor ? { cursor } : {})
  });
  const snapshots = scopeDataConnectionSyncSnapshots(page.snapshots, scope);
  return {
    ok: true,
    kind: "data_connection_sync_snapshots",
    generatedAt: new Date().toISOString(),
    root: store.root,
    total: page.total,
    totalMode: page.totalMode,
    items: snapshots,
    page: { limit: boundedLimit, nextCursor: page.nextCursor ?? null }
};
}

export async function runDataConnectionSyncsForRegistry(
  store: DataConnectionSyncRunStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest & DataConnectionProjectScope,
  options: DataConnectionSyncRunExecutionOptions = {}
): Promise<DataConnectionSyncRunResponse> {
  const persistence = options.mirrorProjection?.persistence;
  if (persistence) {
    await recoverExpiredDataConnectionMaterializationVersions({
      persistence,
      namespace: persistenceNamespace(options.mirrorProjection?.storage?.namespace),
      tenant: {
        ...(options.mirrorProjection?.organizationId
          ? { organizationId: options.mirrorProjection.organizationId }
          : {}),
        ...(options.mirrorProjection?.spaceId
          ? { spaceId: options.mirrorProjection.spaceId }
          : {})
      }
    });
  }
  const syncIds = uniqueSyncIds(request.syncIds);
  const execute = (): Promise<DataConnectionSyncRunResponse> =>
    runSerializedDataConnectionSyncsForRegistry(store, registry, { ...request, syncIds }, options);
  if (!persistence?.withAdvisoryLock && !persistence?.withAdvisoryLocks) return execute();
  const maxSyncs = maxConnectorSyncs(options.budget);
  if (maxSyncs !== undefined && syncIds.length > maxSyncs) return execute();
  const prefix = [
    persistenceNamespace(options.mirrorProjection?.storage?.namespace),
    "data-connection-sync-run",
    request.organizationId ?? "",
    request.spaceId ?? "",
    request.projectId ?? ""
  ].join(":");
  // Batches [A, B] and [B, C] must both hold B, without serializing independent syncs.
  const known = new Set(registry.syncs.map((sync) => sync.id));
  const keys = syncIds.filter((id) => known.has(id)).map((id) => `${prefix}:${id}`).sort();
  if (!keys.length) return execute();
  const lockOptions = { timeoutMs: options.lockTimeoutMs };
  if (persistence.withAdvisoryLocks) return persistence.withAdvisoryLocks(keys, execute, lockOptions);
  const acquire = keys.reduceRight<typeof execute>((next, key) =>
    () => persistence.withAdvisoryLock!(key, next, lockOptions), execute);
  return acquire();
}

async function runSerializedDataConnectionSyncsForRegistry(
  store: DataConnectionSyncRunStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest & DataConnectionProjectScope,
  options: DataConnectionSyncRunExecutionOptions = {}
): Promise<DataConnectionSyncRunResponse> {
  const persistence = options.mirrorProjection?.persistence;
  throwIfDataConnectionExecutionAborted(options.signal);
  await options.authorize?.();
  // A previous owner can commit a new cursor while this request is waiting for the lock.
  const resolved = options.checkpointStore
    ? await dataConnectionSyncRequestWithAuthoritativeCheckpoint(request, registry, options.checkpointStore)
    : request;
  throwIfDataConnectionExecutionAborted(options.signal);
  const plan = await runConnectorBackedDataConnectionSyncs(registry, options.adapters ?? [], resolved, {
    signal: options.signal,
    budget: options.budget,
    artifactStore: options.connectorArtifacts
  });
  throwIfDataConnectionExecutionAborted(options.signal);
  await options.authorize?.();

  const policyValidatedRuns = options.operationalPolicy
    ? plan.runs.map((run) => {
        const blockers = dataConnectionOperationalPolicyBlockers(options.operationalPolicy!, run);
        if (!blockers.length) return run;
        return {
          ...run,
          status: "blocked" as const,
          rows: undefined,
          artifacts: [],
          detail: blockers[0] ?? "Data Connection operational policy blocked materialization.",
          blockers: Array.from(new Set([...run.blockers, ...blockers]))
        };
      })
    : plan.runs;
  const effectiveSummary = summarizeDataConnectionRuns(policyValidatedRuns);

  const materializedAt = new Date().toISOString();
  const runs = policyValidatedRuns.map((run) =>
    dataConnectionRunWithMaterialization(registry, run, materializedAt)
  );
  const preparedWrites = runs.map((run) => store.prepareWrite(registry, run, request));
  const snapshots: NonNullable<DataConnectionSyncRunResponse["snapshots"]> = preparedWrites.map((prepared) => prepared.snapshot);
  await executeDataConnectionMaterializationCommit({
    stage: async () => {
      await options.authorize?.();
      throwIfDataConnectionExecutionAborted(options.signal);
      if (persistence) {
        const runsRequiringStage = await dataConnectionMaterializationRunsRequiringStage({
          persistence,
          namespace: persistenceNamespace(options.mirrorProjection?.storage?.namespace),
          tenant: {
            ...(options.mirrorProjection?.organizationId
              ? { organizationId: options.mirrorProjection.organizationId }
              : {}),
            ...(options.mirrorProjection?.spaceId
              ? { spaceId: options.mirrorProjection.spaceId }
              : {})
          },
          runs
        });
        await writeMaterializationLifecycleEvents(
          persistence,
          materializationLifecycleOperations(runsRequiringStage, "staged", options.mirrorProjection)
        );
      }
    },
    commit: async () => {
      await options.authorize?.();
      throwIfDataConnectionExecutionAborted(options.signal);
      return writeDataConnectionSyncMirrorProjections(registry, runs, snapshots, {
        ...options.mirrorProjection,
        signal: options.signal ?? options.mirrorProjection?.signal,
        executionActor: options.mirrorProjection?.executionActor ?? request.requestedBy,
        artifactStore: options.connectorArtifacts,
        atomicOperations: preparedWrites.flatMap((prepared) => prepared.operations)
      });
    },
    abort: persistence
      ? (error) => writeMaterializationLifecycleEvents(
          persistence,
          materializationLifecycleOperations(runs, "aborted", options.mirrorProjection, error)
        )
      : undefined
  });

  return {
    ok: effectiveSummary.requested > 0 && effectiveSummary.blocked === 0,
    kind: "data_connection_sync_run",
    generatedAt: new Date().toISOString(),
    root: store.root,
    runs,
    ...(snapshots.length ? { snapshots } : {}),
    summary: effectiveSummary
  };
}

function summarizeDataConnectionRuns(
  runs: DataConnectionSyncRunRecord[]
): DataConnectionSyncRunResponse["summary"] {
  return {
    requested: runs.length,
    completed: runs.filter((run) => run.status === "completed").length,
    blocked: runs.filter((run) => run.status === "blocked").length,
    queued: runs.filter((run) => run.status === "queued").length,
    rows: runs.reduce((total, run) => total + (run.rows ?? 0), 0)
  };
}

function throwIfDataConnectionExecutionAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new Error("Data Connection sync execution was canceled before materialization commit.");
}

/** @internal Exported so the failure boundary can be verified without a connector runtime. */
export async function executeDataConnectionMaterializationCommit(options: {
  stage: () => Promise<void>;
  commit: () => Promise<unknown>;
  abort?: (error: unknown) => Promise<void>;
}): Promise<void> {
  try {
    await options.stage();
    await options.commit();
  } catch (error) {
    if (options.abort) {
      try {
        await options.abort(error);
      } catch (abortError) {
        throw new AggregateError(
          [error, abortError],
          "Data Connection materialization failed and its abort audit event could not be persisted"
        );
      }
    }
    throw error;
  }
}

function materializationLifecycleOperations(
  runs: DataConnectionSyncRunRecord[],
  phase: "staged" | "aborted",
  options: DataConnectionMirrorProjectionOptions | undefined,
  error?: unknown
): PlatformPersistenceWriteOperation[] {
  const namespace = persistenceNamespace(options?.storage?.namespace);
  const tenant = {
    ...(options?.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options?.spaceId ? { spaceId: options.spaceId } : {})
  };
  const diagnostics = phase === "aborted"
    ? [materializationErrorMessage(error)]
    : [];
  return runs
    .filter((run) =>
      !run.dryRun
      && run.status === "completed"
      && run.materialization?.phase === "committed"
    )
    .flatMap((run) => {
      const occurredAt = phase === "staged"
        ? run.materialization!.stagedAt ?? run.finishedAt
        : new Date().toISOString();
      const versionOperation = dataConnectionMaterializationVersionEventOperation(
        namespace,
        tenant,
        run,
        phase,
        { occurredAt, diagnostics }
      );
      return versionOperation ? [versionOperation] : [];
    });
}

async function writeMaterializationLifecycleEvents(
  persistence: PlatformPersistenceService,
  operations: PlatformPersistenceWriteOperation[]
): Promise<void> {
  if (operations.length) await persistence.writeBatch(operations);
}

function materializationErrorMessage(error: unknown): string {
  return String(error instanceof Error ? error.message : error ?? "Unknown materialization failure")
    .replaceAll("\0", "\uFFFD");
}

export async function planDataConnectionSyncsForRegistry(
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSyncRunRequest,
  options: DataConnectionSyncRunExecutionOptions = {}
): Promise<DataConnectionConnectorPlanSyncResponse> {
  return planConnectorBackedDataConnectionSyncs(registry, options.adapters ?? [], request, {
    signal: options.signal,
    budget: options.budget
  });
}

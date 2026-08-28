import type {
  DataConnectionRegistryResponse,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSourceMirrorCheckpointDrainResult,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorCheckpointControlResponse,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSync,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectionWorker } from "../../core/persistence/platform_projection_workers.js";
import type { PlatformProjectionRunResult } from "../../core/persistence/platform_projection_runner.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionService } from "../service_contract.js";
import type { DataConnectionSourceMirrorCheckpointCursor } from "../storage/data_connection_audit_persistence.js";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";
import { nextDataConnectionCadenceRunAt } from "./cadence.js";

const DATA_CONNECTION_AREA = "data-connection";
const SOURCE_MIRROR_CHECKPOINT_STREAM = "source-mirror-checkpoints";
const SOURCE_MIRROR_CHECKPOINT_PROJECTION_ID = "data-connection.source-mirror-checkpoints";
const DEFAULT_SOURCE_MIRROR_WORKER_ACTOR = "platform.data-connection.source-mirror-worker";
const DEFAULT_SOURCE_MIRROR_DRAIN_LIMIT = 10;
const MAX_SOURCE_MIRROR_DRAIN_LIMIT = 100;
const MAX_SOURCE_MIRROR_WORKER_LIMIT = 50;
const DEFAULT_SOURCE_MIRROR_LEASE_DURATION_MS = 300_000;
const MIN_SOURCE_MIRROR_LEASE_DURATION_MS = 10_000;
const MAX_SOURCE_MIRROR_LEASE_DURATION_MS = 3_600_000;
const DEFAULT_SOURCE_MIRROR_MAX_FAILURES = 5;
const DEFAULT_SOURCE_MIRROR_INITIAL_BACKOFF_MS = 30_000;
const DEFAULT_SOURCE_MIRROR_MAX_BACKOFF_MS = 900_000;
const activeSourceMirrorExecutions = new Map<string, AbortController>();

export type DataConnectionSourceMirrorCheckpointLock = <T>(
  key: string,
  task: () => Promise<T>
) => Promise<T>;

export type DataConnectionSourceMirrorCheckpointScheduleResolver = (
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  syncId: string
) => Promise<DataConnectionSyncScheduleRecord | undefined>;

export interface DataConnectionSourceMirrorCheckpointRuntimeOptions {
  heartbeatIntervalMs?: number;
  now?: () => Date;
}

export interface DataConnectionSourceMirrorProjectionWorkerClock {
  now(): Date;
}

export interface DataConnectionSourceMirrorProjectionWorkerOptions {
  dataConnection: Pick<
    DataConnectionService,
    "drainSourceMirrorCheckpoints" | "reconcileSourceMirrorAlertSubscriptions"
  >;
  storage?: PlatformStorageOptions;
  workerId: string;
  limit?: number;
  actor?: string;
  dryRun?: boolean;
  scope?: DataConnectionProjectScope;
  clock?: DataConnectionSourceMirrorProjectionWorkerClock;
}

export function createDataConnectionSourceMirrorProjectionWorker(
  options: DataConnectionSourceMirrorProjectionWorkerOptions
): PlatformProjectionWorker<DataConnectionSourceMirrorCheckpointDrainResponse> {
  const namespace = persistenceNamespace(options.storage?.namespace);
  return {
    workerId: options.workerId,
    label: "Data Connection source mirror checkpoints",
    namespace,
    area: DATA_CONNECTION_AREA,
    stream: SOURCE_MIRROR_CHECKPOINT_STREAM,
    projectionId: SOURCE_MIRROR_CHECKPOINT_PROJECTION_ID,
    runBatch: () => runDataConnectionSourceMirrorProjectionBatch(options)
  };
}

export async function runDataConnectionSourceMirrorProjectionBatch(
  options: DataConnectionSourceMirrorProjectionWorkerOptions
): Promise<PlatformProjectionRunResult<DataConnectionSourceMirrorCheckpointDrainResponse>> {
  if (!options.dataConnection.drainSourceMirrorCheckpoints) {
    throw new Error("Data Connection source mirror checkpoint drain service is unavailable.");
  }
  if (!options.dataConnection.reconcileSourceMirrorAlertSubscriptions) {
    throw new Error("Data Connection source mirror alert subscription reconciliation service is unavailable.");
  }

  const clock = options.clock ?? { now: () => new Date() };
  const claimedAt = clock.now().toISOString();
  const drain = await options.dataConnection.drainSourceMirrorCheckpoints({
    requestedBy: options.actor ?? DEFAULT_SOURCE_MIRROR_WORKER_ACTOR,
    workerId: options.workerId,
    limit: boundedSourceMirrorWorkerLimit(options.limit),
    now: claimedAt,
    ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {})
  }, options.scope);
  const alertSweep = options.dryRun
    ? { transitionedAlerts: 0 }
    : await options.dataConnection.reconcileSourceMirrorAlertSubscriptions(options.scope);
  const finishedAt = clock.now().toISOString();

  return {
    status: drain.summary.completed > 0 || alertSweep.transitionedAlerts > 0 ? "completed" : "empty",
    claimedAt,
    leaseUntil: finishedAt,
    leaseToken: `data-connection-source-mirror-drain:${claimedAt}`,
    transactionCount: drain.results.length + alertSweep.transitionedAlerts,
    transactions: []
  };
}

export async function drainDataConnectionSourceMirrorCheckpoints(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSourceMirrorCheckpointDrainRequest,
  filters: DataConnectionProjectScope,
  runSyncs: (
    request: DataConnectionSyncRunRequest,
    options?: { signal?: AbortSignal }
  ) => Promise<DataConnectionSyncRunResponse>,
  syncSchedules: DataConnectionSyncScheduleRecord[] | DataConnectionSourceMirrorCheckpointScheduleResolver = [],
  withCheckpointLock?: DataConnectionSourceMirrorCheckpointLock,
  runtimeOptions: DataConnectionSourceMirrorCheckpointRuntimeOptions = {}
): Promise<DataConnectionSourceMirrorCheckpointDrainResponse> {
  const now = request.now?.trim() || new Date().toISOString();
  const limit = boundedSourceMirrorDrainLimit(request.limit);
  const checkpoints = (await listDueSourceMirrorCheckpoints(sourceMirrorStore, filters, now, limit))
    .sort(compareSourceMirrorCheckpoints);
  const due = checkpoints
    .filter((checkpoint) => sourceMirrorCheckpointIsDue(checkpoint, now))
    .slice(0, limit);
  const runs: DataConnectionSourceMirrorCheckpointDrainResponse["runs"] = [];
  const results: DataConnectionSourceMirrorCheckpointDrainResult[] = [];

  for (const checkpoint of due) {
    const drainCheckpoint = async () => {
      const claimed = request.dryRun
        ? checkpoint
        : await claimSourceMirrorCheckpoint(sourceMirrorStore, checkpoint, request, now, filters);
      if (!claimed) {
        results.push({
          checkpointId: checkpoint.checkpointId,
          mirrorId: checkpoint.mirrorId,
          sourceId: checkpoint.sourceId,
          status: "skipped",
          diagnostics: [`Source mirror checkpoint ${checkpoint.checkpointId} is no longer runnable or is leased by another worker.`]
        });
        return;
      }
      const sync = findCheckpointSync(registry, claimed);
      if (!sync) {
        const diagnostics = [`No Data Connection sync matches source mirror checkpoint ${claimed.checkpointId}.`];
        if (!request.dryRun) {
          await resolveFailedReplayCheckpoint(sourceMirrorStore, claimed, undefined, undefined, diagnostics, now, filters);
        }
        results.push({
          checkpointId: claimed.checkpointId,
          mirrorId: claimed.mirrorId,
          sourceId: claimed.sourceId,
          status: "skipped",
          diagnostics
        });
        return;
      }

      const schedule = typeof syncSchedules === "function"
        ? await syncSchedules(claimed, sync.id)
        : findCheckpointSchedule(syncSchedules, claimed, sync.id);
      const execution = request.dryRun
        ? undefined
        : startSourceMirrorCheckpointHeartbeat(
            sourceMirrorStore,
            claimed,
            request,
            filters,
            runtimeOptions
          );
      try {
        const response = await runSyncs({
          syncIds: [sync.id],
          dryRun: request.dryRun ?? false,
          transactionType: sync.transactionType ?? sourceMirrorCheckpointTransactionType(claimed),
          ...sourceMirrorCheckpointCursorFields(claimed),
          ...(claimed.targetObjectTypeId ? { objectRefs: [claimed.targetObjectTypeId] } : {}),
          ...(request.requestedBy ?? filters.actor ? { requestedBy: request.requestedBy ?? filters.actor } : {}),
          ...checkpointScopeFields(claimed, filters)
        }, execution ? { signal: execution.signal } : undefined);
        await execution?.stop();
        runs.push(...response.runs);
        const run = response.runs.find((candidate) => candidate.syncId === sync.id) ?? response.runs[0];
        const diagnostics = run?.blockers ?? [];
        const status = run && run.status !== "blocked" && response.ok ? "completed" : "blocked";
        if (!request.dryRun) {
          if (status === "completed") {
            await resolveCompletedReplayCheckpoint(sourceMirrorStore, claimed, schedule, run, now, filters);
          } else {
            await resolveFailedReplayCheckpoint(
              sourceMirrorStore,
              claimed,
              schedule,
              run,
              run ? diagnostics : ["Data Connection source mirror checkpoint drain returned no run record."],
              now,
              filters
            );
          }
        }
        results.push({
          checkpointId: claimed.checkpointId,
          mirrorId: claimed.mirrorId,
          sourceId: claimed.sourceId,
          syncId: sync.id,
          status,
          ...(run ? { runId: run.runId } : {}),
          diagnostics: run ? diagnostics : ["Data Connection source mirror checkpoint drain returned no run record."]
        });
      } catch (error) {
        await execution?.stop();
        const diagnostics = [error instanceof Error ? error.message : String(error)];
        if (!request.dryRun) {
          await resolveFailedReplayCheckpoint(sourceMirrorStore, claimed, schedule, undefined, diagnostics, now, filters);
        }
        results.push({
          checkpointId: claimed.checkpointId,
          mirrorId: claimed.mirrorId,
          sourceId: claimed.sourceId,
          syncId: sync.id,
          status: "blocked",
          diagnostics
        });
      }
    };
    if (withCheckpointLock) {
      await withCheckpointLock(sourceMirrorCheckpointLockKey(checkpoint, filters), drainCheckpoint);
    } else {
      await drainCheckpoint();
    }
  }

  const nextRunAt = earliestTimestamp(checkpoints
    .filter((checkpoint) => !due.some((dueCheckpoint) => dueCheckpoint.checkpointId === checkpoint.checkpointId))
    .filter((checkpoint) => checkpoint.status === "ready" || checkpoint.status === "replay_required")
    .map((checkpoint) => checkpoint.nextRunAt)
  );

  return {
    ok: results.every((result) => result.status === "completed"),
    kind: "data_connection_source_mirror_checkpoint_drain",
    generatedAt: now,
    checkpoints: due,
    runs,
    results,
    summary: {
      due: due.length,
      drained: results.length,
      completed: results.filter((result) => result.status === "completed").length,
      blocked: results.filter((result) => result.status === "blocked").length,
      skipped: results.filter((result) => result.status === "skipped").length,
      rows: runs.reduce((total, run) => total + (run.rows ?? 0), 0),
      ...(nextRunAt ? { nextRunAt } : {})
    }
  };
}

function sourceMirrorCheckpointIsDue(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  now: string
): boolean {
  if (checkpoint.status === "running") {
    return Boolean(checkpoint.leaseExpiresAt && checkpoint.leaseExpiresAt <= now);
  }
  if (checkpoint.status === "replay_required") {
    return !checkpoint.nextRunAt || checkpoint.nextRunAt <= now;
  }
  if (checkpoint.status === "ready") {
    return Boolean(checkpoint.nextRunAt && checkpoint.nextRunAt <= now);
  }
  return false;
}

async function listDueSourceMirrorCheckpoints(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  filters: DataConnectionProjectScope,
  now: string,
  limit: number
): Promise<DataConnectionSourceMirrorCheckpointRecord[]> {
  const checkpoints: DataConnectionSourceMirrorCheckpointRecord[] = [];
  const seenCheckpoints = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: DataConnectionSourceMirrorCheckpointCursor | undefined;

  do {
    const page = await sourceMirrorStore.listCheckpointsPage({
      ...filters,
      runnableDueAtOrBefore: now,
      limit: Math.min(500, Math.max(1, limit - checkpoints.length)),
      ...(cursor ? { cursor } : {})
    });
    for (const checkpoint of page.checkpoints) {
      if (seenCheckpoints.has(checkpoint.checkpointId)) {
        continue;
      }
      seenCheckpoints.add(checkpoint.checkpointId);
      checkpoints.push(checkpoint);
    }
    const nextCursor = page.nextCursor;
    const cursorKey = nextCursor ? `${nextCursor.dueAt}\0${nextCursor.checkpointId}` : undefined;
    if (checkpoints.length >= limit || !nextCursor) {
      cursor = undefined;
    } else if (!cursorKey || seenCursors.has(cursorKey)) {
      throw new Error("source mirror checkpoint pagination cursor did not advance");
    } else {
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);

  return checkpoints;
}

async function claimSourceMirrorCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  request: DataConnectionSourceMirrorCheckpointDrainRequest,
  now: string,
  filters: DataConnectionProjectScope
): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined> {
  const latest = await sourceMirrorStore.getCheckpoint(checkpoint.checkpointId, filters);
  if (!latest || !sourceMirrorCheckpointIsDue(latest, now)) return undefined;
  const workerId = request.workerId?.trim()
    || request.requestedBy?.trim()
    || filters.actor?.trim()
    || DEFAULT_SOURCE_MIRROR_WORKER_ACTOR;
  const claimed = {
    ...latest,
    status: "running" as const,
    leaseOwner: workerId,
    leaseExpiresAt: new Date(Date.parse(now) + boundedSourceMirrorLeaseDurationMs(request.leaseDurationMs)).toISOString(),
    updatedAt: now,
    diagnostics: latest.status === "running" && latest.leaseExpiresAt && latest.leaseExpiresAt <= now
      ? [...latest.diagnostics, `Recovered expired source mirror checkpoint lease previously held by ${latest.leaseOwner ?? "unknown worker"}.`]
      : latest.diagnostics
  };
  await sourceMirrorStore.writeCheckpoint(claimed, filters);
  return claimed;
}

function startSourceMirrorCheckpointHeartbeat(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  request: DataConnectionSourceMirrorCheckpointDrainRequest,
  filters: DataConnectionProjectScope,
  runtimeOptions: DataConnectionSourceMirrorCheckpointRuntimeOptions
): { signal: AbortSignal; stop: () => Promise<void> } {
  const controller = new AbortController();
  const leaseDurationMs = boundedSourceMirrorLeaseDurationMs(request.leaseDurationMs);
  const heartbeatIntervalMs = Math.max(
    1,
    Math.min(
      runtimeOptions.heartbeatIntervalMs ?? Math.max(1_000, Math.min(5_000, Math.floor(leaseDurationMs / 3))),
      Math.max(1, leaseDurationMs - 1)
    )
  );
  const executionKey = sourceMirrorCheckpointLockKey(checkpoint, filters);
  activeSourceMirrorExecutions.set(executionKey, controller);
  const now = runtimeOptions.now ?? (() => new Date());
  let stopped = false;
  let heartbeatFailure: unknown;
  let pending = Promise.resolve();
  const heartbeat = () => {
    pending = pending.then(async () => {
      if (stopped || controller.signal.aborted) return;
      const latest = await sourceMirrorStore.getCheckpoint(checkpoint.checkpointId, filters);
      if (!latest) {
        controller.abort(new Error(`Source mirror checkpoint ${checkpoint.checkpointId} disappeared while running.`));
        return;
      }
      if (
        latest.status !== "running"
        || latest.leaseOwner !== checkpoint.leaseOwner
      ) {
        controller.abort(new Error(
          latest.status === "paused"
            ? `Source mirror checkpoint ${checkpoint.checkpointId} was canceled by pause.`
            : `Source mirror checkpoint ${checkpoint.checkpointId} lease ownership changed while running.`
        ));
        return;
      }
      const heartbeatAt = now();
      await sourceMirrorStore.writeCheckpoint({
        ...latest,
        leaseExpiresAt: new Date(heartbeatAt.getTime() + leaseDurationMs).toISOString(),
        updatedAt: heartbeatAt.toISOString()
      }, filters);
    }).catch((error) => {
      heartbeatFailure = error;
      controller.abort(error);
    });
  };
  const timer = setInterval(heartbeat, heartbeatIntervalMs);
  timer.unref?.();
  return {
    signal: controller.signal,
    stop: async () => {
      if (!stopped) {
        stopped = true;
        clearInterval(timer);
        if (activeSourceMirrorExecutions.get(executionKey) === controller) {
          activeSourceMirrorExecutions.delete(executionKey);
        }
      }
      await pending;
      if (heartbeatFailure) throw heartbeatFailure;
    }
  };
}

export class DataConnectionSourceMirrorCheckpointControlError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function controlDataConnectionSourceMirrorCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpointId: string,
  request: DataConnectionSourceMirrorCheckpointControlRequest,
  filters: DataConnectionProjectScope = {}
): Promise<DataConnectionSourceMirrorCheckpointControlResponse | null> {
  const id = checkpointId.trim();
  if (!id) throw new DataConnectionSourceMirrorCheckpointControlError("Data Connection checkpointId is required.");
  if (!["pause", "cancel", "resume"].includes(request.action)) {
    throw new DataConnectionSourceMirrorCheckpointControlError("Data Connection checkpoint control action is invalid.");
  }
  const current = await sourceMirrorStore.getCheckpoint(id, filters);
  if (!current) return null;
  const now = new Date().toISOString();
  const actor = request.requestedBy?.trim() || filters.actor?.trim() || "data-connection-operator";
  const reason = request.reason?.trim();
  let checkpoint: DataConnectionSourceMirrorCheckpointRecord;
  if (request.action === "resume") {
    if (
      current.status === "running"
      || (current.status === "paused" && current.leaseExpiresAt && current.leaseExpiresAt > now)
    ) {
      throw new DataConnectionSourceMirrorCheckpointControlError(
        `Source mirror checkpoint ${id} still has an active execution lease and cannot be resumed yet.`,
        409
      );
    }
    const {
      leaseOwner: _leaseOwner,
      leaseExpiresAt: _leaseExpiresAt,
      consecutiveFailures: _consecutiveFailures,
      nextRunAt: _nextRunAt,
      ...base
    } = current;
    checkpoint = {
      ...base,
      status: "replay_required",
      replayFromCheckpoint: normalizedCheckpointCursor(current.checkpoint)
        ?? normalizedCheckpointCursor(current.replayFromCheckpoint),
      replayReason: reason || `Resumed by ${actor}.`,
      nextRunAt: now,
      diagnostics: [reason || `Source mirror checkpoint resumed by ${actor}.`],
      updatedAt: now
    };
  } else {
    checkpoint = {
      ...current,
      status: "paused",
      replayFromCheckpoint: normalizedCheckpointCursor(current.checkpoint)
        ?? normalizedCheckpointCursor(current.replayFromCheckpoint),
      replayReason: reason || `${request.action === "cancel" ? "Canceled" : "Paused"} by ${actor}.`,
      diagnostics: [reason || `Source mirror checkpoint ${request.action === "cancel" ? "canceled" : "paused"} by ${actor}.`],
      updatedAt: now
    };
  }
  const written = await sourceMirrorStore.writeCheckpoint(checkpoint, filters);
  if (request.action !== "resume") {
    activeSourceMirrorExecutions
      .get(sourceMirrorCheckpointLockKey(current, filters))
      ?.abort(new Error(`Source mirror checkpoint ${id} was ${request.action === "cancel" ? "canceled" : "paused"} by ${actor}.`));
  }
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoint_control",
    generatedAt: now,
    action: request.action,
    checkpoint: written
  };
}

async function resolveCompletedReplayCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  schedule: DataConnectionSyncScheduleRecord | undefined,
  run: DataConnectionSyncRunRecord,
  now: string,
  filters: DataConnectionProjectScope
): Promise<void> {
  const nextRunAt = schedule?.status === "active" ? nextCheckpointRunAt(schedule, now) : undefined;
  const latest = await sourceMirrorStore.getCheckpoint(checkpoint.checkpointId, {
    ...filters
  }) ?? checkpoint;
  if (leaseOwnershipChanged(latest, checkpoint)) return;
  const {
    replayFromCheckpoint: _replayFromCheckpoint,
    replayReason: _replayReason,
    consecutiveFailures: _consecutiveFailures,
    lastFailedRunId: _lastFailedRunId,
    lastFailedRunAt: _lastFailedRunAt,
    leaseOwner: _leaseOwner,
    leaseExpiresAt: _leaseExpiresAt,
    ...base
  } = latest;
  const checkpointAfter = normalizedCheckpointCursor(run.checkpointAfter)
    ?? normalizedCheckpointCursor(run.sourceCursor)
    ?? normalizedCheckpointCursor(latest.checkpoint);
  await sourceMirrorStore.writeCheckpoint({
    ...base,
    status: latest.status === "paused" ? "paused" : "ready",
    ...(checkpointAfter ? { checkpoint: checkpointAfter, watermark: checkpointAfter } : {}),
    lastRunId: run.runId,
    lastSuccessfulRunId: run.runId,
    lastSuccessfulRunAt: run.finishedAt,
    ...(run.rows !== undefined ? { rowsMirrored: run.rows } : {}),
    diagnostics: run.blockers,
    ...(latest.status !== "paused" && nextRunAt ? { nextRunAt } : {}),
    updatedAt: now
  }, filters);
}

async function resolveFailedReplayCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  schedule: DataConnectionSyncScheduleRecord | undefined,
  run: DataConnectionSyncRunRecord | undefined,
  diagnostics: string[],
  now: string,
  filters: DataConnectionProjectScope
): Promise<void> {
  const latest = await sourceMirrorStore.getCheckpoint(checkpoint.checkpointId, filters) ?? checkpoint;
  if (leaseOwnershipChanged(latest, checkpoint)) return;
  if (latest.status === "paused") {
    const {
      leaseOwner: _leaseOwner,
      leaseExpiresAt: _leaseExpiresAt,
      nextRunAt: _nextRunAt,
      ...base
    } = latest;
    await sourceMirrorStore.writeCheckpoint({
      ...base,
      status: "paused",
      replayFromCheckpoint: normalizedCheckpointCursor(latest.checkpoint)
        ?? normalizedCheckpointCursor(latest.replayFromCheckpoint),
      replayReason: normalizedCheckpointCursor(latest.replayReason)
        ?? (diagnostics.join(" ") || "Source mirror checkpoint execution was canceled."),
      diagnostics: [...latest.diagnostics, ...diagnostics],
      updatedAt: now
    }, filters);
    return;
  }
  const failurePolicy = schedule?.operationalPolicy?.failurePolicy ?? {
    maxConsecutiveFailures: DEFAULT_SOURCE_MIRROR_MAX_FAILURES,
    initialBackoffMs: DEFAULT_SOURCE_MIRROR_INITIAL_BACKOFF_MS,
    maxBackoffMs: DEFAULT_SOURCE_MIRROR_MAX_BACKOFF_MS
  };
  const consecutiveFailures = (latest.consecutiveFailures ?? 0) + 1;
  const exponent = Math.min(consecutiveFailures - 1, 30);
  const backoffMs = Math.min(
    failurePolicy.initialBackoffMs * (2 ** exponent),
    failurePolicy.maxBackoffMs
  );
  const circuitOpen = consecutiveFailures >= failurePolicy.maxConsecutiveFailures;
  const {
    leaseOwner: _leaseOwner,
    leaseExpiresAt: _leaseExpiresAt,
    nextRunAt: _nextRunAt,
    ...base
  } = latest;
  await sourceMirrorStore.writeCheckpoint({
    ...base,
    status: circuitOpen ? "blocked" : "replay_required",
    replayFromCheckpoint: normalizedCheckpointCursor(latest.checkpoint)
      ?? normalizedCheckpointCursor(latest.replayFromCheckpoint),
    replayReason: diagnostics.join(" ") || "Source mirror checkpoint execution failed.",
    ...(run ? { lastRunId: run.runId, lastFailedRunId: run.runId } : {}),
    lastFailedRunAt: run?.finishedAt ?? now,
    consecutiveFailures,
    ...(!circuitOpen ? { nextRunAt: new Date(Date.parse(now) + backoffMs).toISOString() } : {}),
    diagnostics: [
      ...diagnostics,
      ...(circuitOpen
        ? [`Source mirror checkpoint circuit opened after ${consecutiveFailures} consecutive failures.`]
        : [])
    ],
    updatedAt: now
  }, filters);
}

function leaseOwnershipChanged(
  latest: DataConnectionSourceMirrorCheckpointRecord,
  claimed: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  return Boolean(
    latest.status === "running"
    && latest.leaseOwner
    && claimed.leaseOwner
    && latest.leaseOwner !== claimed.leaseOwner
  );
}

function findCheckpointSync(
  registry: DataConnectionRegistryResponse,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): DataConnectionSync | undefined {
  const sourceSyncs = registry.syncs.filter((sync) => sync.sourceId === checkpoint.sourceId);
  return sourceSyncs.find((sync) => syncIdMatchesCheckpoint(sync, checkpoint))
    ?? sourceSyncs.find((sync) => syncMatchesCheckpoint(sync, checkpoint))
    ?? (sourceSyncs.length === 1 ? sourceSyncs[0] : undefined);
}

function syncIdMatchesCheckpoint(
  sync: DataConnectionSync,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  const syncId = sync.id.trim();
  if (!syncId) return false;
  return checkpointSyncIdRefs(checkpoint).some((ref) => ref === syncId || ref.endsWith(`:${syncId}`));
}

function checkpointSyncIdRefs(checkpoint: DataConnectionSourceMirrorCheckpointRecord): string[] {
  return [checkpoint.mirrorId, checkpoint.checkpointId]
    .map((value) => value.trim())
    .filter(Boolean);
}

function syncMatchesCheckpoint(
  sync: DataConnectionSync,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  const refs = new Set([
    sync.id,
    sync.target,
    ...(sync.objectRefs ?? [])
  ].map((value) => value.trim()).filter(Boolean));
  return Boolean(
    (checkpoint.targetObjectTypeId && refs.has(checkpoint.targetObjectTypeId))
    || (checkpoint.targetDatasetId && refs.has(checkpoint.targetDatasetId))
  );
}

function findCheckpointSchedule(
  schedules: DataConnectionSyncScheduleRecord[],
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  syncId: string
): DataConnectionSyncScheduleRecord | undefined {
  const matching = schedules.filter((schedule) =>
    schedule.syncId === syncId
    && scheduleMatchesCheckpointScope(schedule, checkpoint)
    && scheduleMatchesCheckpointTarget(schedule, checkpoint)
  );
  return matching.sort((left, right) =>
    left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId)
  )[0];
}

function scheduleMatchesCheckpointScope(
  schedule: DataConnectionSyncScheduleRecord,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  return (!checkpoint.projectId || schedule.projectId === checkpoint.projectId)
    && (!checkpoint.resourceId || schedule.resourceId === checkpoint.resourceId)
    && (!checkpoint.resourceType || schedule.resourceType === checkpoint.resourceType);
}

function scheduleMatchesCheckpointTarget(
  schedule: DataConnectionSyncScheduleRecord,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): boolean {
  const refs = new Set((schedule.objectRefs ?? [])
    .map((value) => value.trim())
    .filter(Boolean));
  return Boolean(
    !refs.size
    || (checkpoint.targetObjectTypeId && refs.has(checkpoint.targetObjectTypeId))
    || (checkpoint.targetDatasetId && refs.has(checkpoint.targetDatasetId))
  );
}

function nextCheckpointRunAt(
  schedule: DataConnectionSyncScheduleRecord,
  now: string
): string | undefined {
  return nextDataConnectionCadenceRunAt(schedule.nextRunAt, now, schedule.intervalMs);
}

function checkpointScopeFields(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  scope: DataConnectionProjectScope
): DataConnectionProjectScope {
  return {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
    ...(checkpoint.projectId ? { projectId: checkpoint.projectId } : {}),
    ...(checkpoint.resourceId ? { resourceId: checkpoint.resourceId } : {}),
    ...(checkpoint.resourceType ? { resourceType: checkpoint.resourceType } : {})
  };
}

function sourceMirrorCheckpointTransactionType(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): DataConnectionSyncTransactionType {
  return checkpoint.mode === "snapshot" ? "snapshot" : "append";
}

function sourceMirrorCheckpointCursorFields(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): Pick<DataConnectionSyncRunRequest, "sourceCursor" | "checkpointBefore"> {
  const cursor = normalizedCheckpointCursor(checkpoint.checkpoint);
  return cursor
    ? { sourceCursor: cursor, checkpointBefore: cursor }
    : {};
}

function normalizedCheckpointCursor(value: string | undefined): string | undefined {
  const cursor = value?.trim();
  return cursor || undefined;
}

function compareSourceMirrorCheckpoints(
  left: DataConnectionSourceMirrorCheckpointRecord,
  right: DataConnectionSourceMirrorCheckpointRecord
): number {
  const leftDueAt = left.nextRunAt ?? left.updatedAt;
  const rightDueAt = right.nextRunAt ?? right.updatedAt;
  return leftDueAt.localeCompare(rightDueAt) || left.checkpointId.localeCompare(right.checkpointId);
}

function boundedSourceMirrorDrainLimit(value: number | undefined): number {
  return Math.max(
    1,
    Math.min(
      Number.isFinite(value) ? Math.floor(value ?? DEFAULT_SOURCE_MIRROR_DRAIN_LIMIT) : DEFAULT_SOURCE_MIRROR_DRAIN_LIMIT,
      MAX_SOURCE_MIRROR_DRAIN_LIMIT
    )
  );
}

function boundedSourceMirrorWorkerLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_SOURCE_MIRROR_DRAIN_LIMIT;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_SOURCE_MIRROR_DRAIN_LIMIT), MAX_SOURCE_MIRROR_WORKER_LIMIT));
}

function boundedSourceMirrorLeaseDurationMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_SOURCE_MIRROR_LEASE_DURATION_MS;
  return Math.max(
    MIN_SOURCE_MIRROR_LEASE_DURATION_MS,
    Math.min(Math.floor(value ?? DEFAULT_SOURCE_MIRROR_LEASE_DURATION_MS), MAX_SOURCE_MIRROR_LEASE_DURATION_MS)
  );
}

function sourceMirrorCheckpointLockKey(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  scope: DataConnectionProjectScope
): string {
  return [
    "data-connection-source-mirror-checkpoint",
    scope.organizationId ?? "platform",
    scope.spaceId ?? "platform-default",
    checkpoint.projectId ?? scope.projectId ?? "global",
    checkpoint.checkpointId
  ].join(":");
}

function earliestTimestamp(values: Array<string | undefined>): string | undefined {
  return values.filter(Boolean).sort((left, right) => left!.localeCompare(right!))[0];
}

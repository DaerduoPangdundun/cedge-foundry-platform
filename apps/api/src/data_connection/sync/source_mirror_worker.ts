import { randomUUID } from "node:crypto";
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
import { settleMapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionService } from "../service_contract.js";
import type { DataConnectionBackgroundScopeReader, DataConnectionSourceMirrorCheckpointCursor } from "../storage/data_connection_audit_persistence.js";
import type { DataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";
import { nextDataConnectionCadenceRunAt } from "./cadence.js";
import { dataConnectionMirrorId, dataConnectionMirrorIdPrefix } from "./materialization_identity.js";
import { createDataConnectionBackgroundScopeBatch, DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY } from "./background_scope_batches.js";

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

type ClaimedSourceMirrorCheckpoint = DataConnectionSourceMirrorCheckpointRecord & { leaseToken: string };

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
  listBackgroundScopes?: DataConnectionBackgroundScopeReader;
  clock?: DataConnectionSourceMirrorProjectionWorkerClock;
}

export function createDataConnectionSourceMirrorProjectionWorker(
  options: DataConnectionSourceMirrorProjectionWorkerOptions
): PlatformProjectionWorker<DataConnectionSourceMirrorCheckpointDrainResponse> {
  const namespace = persistenceNamespace(options.storage?.namespace);
  const readScopeBatch = createDataConnectionBackgroundScopeBatch(options.scope, options.listBackgroundScopes);
  return {
    workerId: options.workerId,
    label: "Data Connection source mirror checkpoints",
    namespace,
    area: DATA_CONNECTION_AREA,
    stream: SOURCE_MIRROR_CHECKPOINT_STREAM,
    projectionId: SOURCE_MIRROR_CHECKPOINT_PROJECTION_ID,
    runBatch: () => runDataConnectionSourceMirrorProjectionBatch(options, readScopeBatch)
  };
}

export async function runDataConnectionSourceMirrorProjectionBatch(
  options: DataConnectionSourceMirrorProjectionWorkerOptions,
  readScopeBatch = createDataConnectionBackgroundScopeBatch(options.scope, options.listBackgroundScopes)
): Promise<PlatformProjectionRunResult<DataConnectionSourceMirrorCheckpointDrainResponse>> {
  const drainCheckpoints = options.dataConnection.drainSourceMirrorCheckpoints?.bind(options.dataConnection);
  const reconcileAlerts = options.dataConnection.reconcileSourceMirrorAlertSubscriptions?.bind(options.dataConnection);
  if (!drainCheckpoints) {
    throw new Error("Data Connection source mirror checkpoint drain service is unavailable.");
  }
  if (!reconcileAlerts) {
    throw new Error("Data Connection source mirror alert subscription reconciliation service is unavailable.");
  }

  const clock = options.clock ?? { now: () => new Date() };
  const claimedAt = clock.now().toISOString();
  const scopes = await readScopeBatch(boundedSourceMirrorWorkerLimit(options.limit));
  const outcomes = await settleMapWithConcurrency(scopes, DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY, async ({ scope, limit }) => {
    const drain = await drainCheckpoints({
      requestedBy: options.actor ?? DEFAULT_SOURCE_MIRROR_WORKER_ACTOR,
      workerId: options.workerId,
      limit,
      now: claimedAt,
      ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {})
    }, scope);
    const transitions = options.dryRun ? 0 : (await reconcileAlerts(scope)).transitionedAlerts;
    return { completed: drain.summary.completed + transitions, transactions: drain.results.length + transitions };
  });
  const failure = outcomes.find((outcome) => outcome.status === "rejected");
  if (failure) throw failure.reason;
  const totals = outcomes.reduce((total, outcome) => outcome.status === "fulfilled" ? {
    completed: total.completed + outcome.value.completed,
    transactions: total.transactions + outcome.value.transactions
  } : total, { completed: 0, transactions: 0 });
  const finishedAt = clock.now().toISOString();

  return {
    status: totals.completed > 0 ? "completed" : "empty",
    claimedAt,
    leaseUntil: finishedAt,
    leaseToken: `data-connection-source-mirror-drain:${claimedAt}`,
    transactionCount: totals.transactions,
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
  const clock = runtimeOptions.now ?? (() => new Date());
  const now = request.now?.trim() || clock().toISOString();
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
      const acquired = request.dryRun
        ? undefined
        : await claimSourceMirrorCheckpoint(sourceMirrorStore, checkpoint, request, now, filters, clock);
      const claimed = request.dryRun ? checkpoint : acquired;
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
        const diagnostics = [`Could not resolve a unique Data Connection sync for source mirror checkpoint ${claimed.checkpointId}.`];
        if (acquired) {
          await resolveFailedReplayCheckpoint(
            sourceMirrorStore, acquired, undefined, undefined, diagnostics, clock().toISOString(), filters
          );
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

      const execution = acquired
        ? startSourceMirrorCheckpointHeartbeat(
            sourceMirrorStore,
            acquired,
            request,
            filters,
            runtimeOptions
          )
        : undefined;
      let schedule: DataConnectionSyncScheduleRecord | undefined;
      let run: DataConnectionSyncRunRecord | undefined;
      let status: DataConnectionSourceMirrorCheckpointDrainResult["status"] = "blocked";
      let diagnostics: string[];
      try {
        schedule = typeof syncSchedules === "function"
          ? await syncSchedules(claimed, sync.id)
          : findCheckpointSchedule(syncSchedules, claimed, sync.id);
        if (acquired) {
          const current = await sourceMirrorStore.getCheckpoint(acquired.checkpointId, filters);
          if (current?.status !== "running" || current.leaseToken !== acquired.leaseToken) {
            throw new Error(sourceMirrorExecutionStoppedMessage(acquired, current));
          }
        }
        execution?.signal.throwIfAborted();
        const response = await runSyncs({
          syncIds: [sync.id],
          dryRun: request.dryRun ?? false,
          transactionType: sync.transactionType ?? sourceMirrorCheckpointTransactionType(claimed),
          ...sourceMirrorCheckpointCursorFields(claimed),
          ...(claimed.targetObjectTypeId ? { objectRefs: [claimed.targetObjectTypeId] } : {}),
          ...(request.requestedBy ?? filters.actor ? { requestedBy: request.requestedBy ?? filters.actor } : {}),
          ...checkpointScopeFields(claimed, filters)
        }, execution ? { signal: execution.signal } : undefined);
        run = response.runs.find((candidate) => candidate.syncId === sync.id);
        status = run?.status === "completed" && response.ok ? "completed" : "blocked";
        diagnostics = run?.blockers.length ? run.blockers
          : !run ? ["Data Connection source mirror checkpoint drain returned no run for the requested sync."]
          : status === "blocked" ? [`Data Connection source mirror sync did not complete (status: ${run.status}).`]
          : [];
      } catch (error) {
        diagnostics = [error instanceof Error ? error.message : String(error)];
      } finally {
        await execution?.stop();
      }
      if (status === "blocked" && execution?.signal.aborted) {
        const reason: unknown = execution.signal.reason;
        const detail = reason instanceof Error ? reason.message : String(reason);
        if (!diagnostics.includes(detail)) diagnostics = [...diagnostics, detail];
      }
      if (acquired) {
        const finishedAt = clock().toISOString();
        const committed = status === "completed" && run
          ? await resolveCompletedReplayCheckpoint(sourceMirrorStore, acquired, schedule, run, finishedAt, filters)
          : await resolveFailedReplayCheckpoint(sourceMirrorStore, acquired, schedule, run, diagnostics, finishedAt, filters);
        if (run && !committed) {
          // A replaced lease cannot contribute rows, even if its run reported partial progress.
          status = "skipped";
          diagnostics = [...diagnostics, `Source mirror checkpoint ${acquired.checkpointId} lease ownership changed before completion.`];
        }
      }
      if (run && status !== "skipped") runs.push(run);
      results.push({
        checkpointId: claimed.checkpointId,
        mirrorId: claimed.mirrorId,
        sourceId: claimed.sourceId,
        syncId: sync.id,
        status,
        ...(run ? { runId: run.runId } : {}),
        diagnostics
      });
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
  dueAt: string,
  filters: DataConnectionProjectScope,
  clock: () => Date
): Promise<ClaimedSourceMirrorCheckpoint | undefined> {
  const workerId = request.workerId?.trim()
    || request.requestedBy?.trim()
    || filters.actor?.trim()
    || DEFAULT_SOURCE_MIRROR_WORKER_ACTOR;
  const leaseToken = randomUUID();
  const claimed = await sourceMirrorStore.transitionCheckpoint(checkpoint.checkpointId, filters, (latest) => {
    const now = clock().toISOString();
    if (!sourceMirrorCheckpointIsDue(latest, latest.status === "running" ? now : dueAt)) return undefined;
    return {
      ...latest,
      status: "running",
      leaseToken,
      leaseOwner: workerId,
      leaseExpiresAt: new Date(Date.parse(now) + boundedSourceMirrorLeaseDurationMs(request.leaseDurationMs)).toISOString(),
      updatedAt: now,
      diagnostics: latest.status === "running"
        ? [...latest.diagnostics, `Recovered expired source mirror checkpoint lease previously held by ${latest.leaseOwner ?? "unknown worker"}.`]
        : latest.diagnostics
    };
  });
  return claimed && { ...claimed, leaseToken };
}

function startSourceMirrorCheckpointHeartbeat(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: ClaimedSourceMirrorCheckpoint,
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
  const executionKey = checkpoint.leaseToken;
  activeSourceMirrorExecutions.set(executionKey, controller);
  const now = runtimeOptions.now ?? (() => new Date());
  let stopped = false;
  let pending: Promise<void> | undefined;
  const heartbeat = () => {
    if (pending || stopped || controller.signal.aborted) return;
    pending = (async () => {
      let current: DataConnectionSourceMirrorCheckpointRecord | undefined;
      const renewed = await sourceMirrorStore.transitionCheckpoint(checkpoint.checkpointId, filters, (latest) => {
        current = latest;
        if (latest.status !== "running" || latest.leaseToken !== executionKey) return undefined;
        const heartbeatAt = now();
        return {
          ...latest,
          leaseExpiresAt: new Date(heartbeatAt.getTime() + leaseDurationMs).toISOString(),
          updatedAt: heartbeatAt.toISOString()
        };
      });
      if (!renewed) controller.abort(new Error(sourceMirrorExecutionStoppedMessage(checkpoint, current)));
    })().catch((error) => {
      controller.abort(error);
    }).finally(() => {
      pending = undefined;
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
    }
  };
}

function sourceMirrorExecutionStoppedMessage(
  checkpoint: ClaimedSourceMirrorCheckpoint,
  current: DataConnectionSourceMirrorCheckpointRecord | undefined
): string {
  const label = `Source mirror checkpoint ${checkpoint.checkpointId}`;
  if (!current) return `${label} disappeared while running.`;
  if (current.status === "paused") return `${label} was canceled by pause.`;
  return `${label} lease ownership changed while running.`;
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
  const actor = request.requestedBy?.trim() || filters.actor?.trim() || "data-connection-operator";
  const reason = request.reason?.trim();
  const action = request.action;
  const change = action === "cancel" ? "canceled" : "paused";
  const written = await sourceMirrorStore.transitionCheckpoint(id, filters, (current) => {
    const now = new Date().toISOString();
    const replayFromCheckpoint = replayCursor(current);
    if (action !== "resume") {
      const { nextRunAt: _nextRunAt, ...base } = current;
      return {
        ...base,
        status: "paused",
        replayFromCheckpoint,
        replayReason: reason || `${action === "cancel" ? "Canceled" : "Paused"} by ${actor}.`,
        diagnostics: [reason || `Source mirror checkpoint ${change} by ${actor}.`],
        updatedAt: now
      };
    }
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
      consecutiveFailures: _consecutiveFailures,
      ...base
    } = withoutSourceMirrorLease(current);
    return {
      ...base,
      status: "replay_required",
      replayFromCheckpoint,
      replayReason: reason || `Resumed by ${actor}.`,
      nextRunAt: now,
      diagnostics: [reason || `Source mirror checkpoint resumed by ${actor}.`],
      updatedAt: now
    };
  });
  if (!written) return null;
  if (action !== "resume" && written.leaseToken) {
    activeSourceMirrorExecutions
      .get(written.leaseToken)
      ?.abort(new Error(`Source mirror checkpoint ${id} was ${change} by ${actor}.`));
  }
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoint_control",
    generatedAt: written.updatedAt,
    action,
    checkpoint: written
  };
}

async function resolveCompletedReplayCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: ClaimedSourceMirrorCheckpoint,
  schedule: DataConnectionSyncScheduleRecord | undefined,
  run: DataConnectionSyncRunRecord,
  now: string,
  filters: DataConnectionProjectScope
): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined> {
  const nextRunAt = schedule?.status === "active" ? nextCheckpointRunAt(schedule, now) : undefined;
  return sourceMirrorStore.transitionCheckpoint(checkpoint.checkpointId, filters, (latest) => {
    if (latest.leaseToken !== checkpoint.leaseToken) return undefined;
    const {
      replayFromCheckpoint: _replayFromCheckpoint,
      replayReason: _replayReason,
      consecutiveFailures: _consecutiveFailures,
      lastFailedRunId: _lastFailedRunId,
      lastFailedRunAt: _lastFailedRunAt,
      nextRunAt: _nextRunAt,
      ...base
    } = withoutSourceMirrorLease(latest);
    const cursor = normalizedCheckpointCursor(run.checkpointAfter)
      ?? normalizedCheckpointCursor(run.sourceCursor)
      ?? replayCursor(latest);
    const paused = latest.status === "paused";
    return {
      ...base,
      status: paused ? "paused" : "ready",
      ...(cursor ? { checkpoint: cursor, watermark: cursor } : {}),
      lastRunId: run.runId,
      lastSuccessfulRunId: run.runId,
      lastSuccessfulRunAt: run.finishedAt,
      ...(run.rows !== undefined ? { rowsMirrored: run.rows } : {}),
      diagnostics: paused ? [...latest.diagnostics, ...run.blockers] : run.blockers,
      ...(paused ? {
        replayFromCheckpoint: cursor ?? latest.replayFromCheckpoint,
        replayReason: latest.replayReason
      } : { nextRunAt }),
      updatedAt: now > latest.updatedAt ? now : latest.updatedAt
    };
  });
}

async function resolveFailedReplayCheckpoint(
  sourceMirrorStore: DataConnectionSourceMirrorStore,
  checkpoint: ClaimedSourceMirrorCheckpoint,
  schedule: DataConnectionSyncScheduleRecord | undefined,
  run: DataConnectionSyncRunRecord | undefined,
  diagnostics: string[],
  now: string,
  filters: DataConnectionProjectScope
): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined> {
  return sourceMirrorStore.transitionCheckpoint(checkpoint.checkpointId, filters, (latest) => {
    if (latest.leaseToken !== checkpoint.leaseToken) return undefined;
    return failedSourceMirrorCheckpoint(latest, schedule, run, diagnostics, now);
  });
}

function failedSourceMirrorCheckpoint(
  latest: DataConnectionSourceMirrorCheckpointRecord,
  schedule: DataConnectionSyncScheduleRecord | undefined,
  run: DataConnectionSyncRunRecord | undefined,
  diagnostics: string[],
  now: string
): DataConnectionSourceMirrorCheckpointRecord {
  const { nextRunAt: _nextRunAt, ...base } = withoutSourceMirrorLease(latest);
  const updatedAt = now > latest.updatedAt ? now : latest.updatedAt;
  if (latest.status === "paused") {
    return {
      ...base,
      status: "paused",
      replayFromCheckpoint: replayCursor(latest),
      replayReason: normalizedCheckpointCursor(latest.replayReason)
        ?? (diagnostics.join(" ") || "Source mirror checkpoint execution was canceled."),
      diagnostics: [...latest.diagnostics, ...diagnostics],
      updatedAt
    };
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
  return {
    ...base,
    status: circuitOpen ? "blocked" : "replay_required",
    replayFromCheckpoint: replayCursor(latest),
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
    updatedAt
  };
}

function withoutSourceMirrorLease(checkpoint: DataConnectionSourceMirrorCheckpointRecord) {
  const { leaseOwner: _leaseOwner, leaseExpiresAt: _leaseExpiresAt, leaseToken: _leaseToken, ...base } = checkpoint;
  return base;
}

function findCheckpointSync(
  registry: DataConnectionRegistryResponse,
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): DataConnectionSync | undefined {
  const sourceSyncs = registry.syncs.filter((sync) => sync.sourceId === checkpoint.sourceId);
  // A published mirror binds the cursor to one sync. Both source and sync IDs
  // may contain colons, so match the full writer identity before legacy lookup.
  if (checkpoint.mirrorId.startsWith(dataConnectionMirrorIdPrefix(checkpoint))) {
    const matches = sourceSyncs.filter((sync) =>
      sync.id.trim() && dataConnectionMirrorId(checkpoint, sync.id) === checkpoint.mirrorId
    );
    return matches.length === 1 ? matches[0] : undefined;
  }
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

// Match the durable checkpoint resolver, including older records with partial progress.
function replayCursor(checkpoint: DataConnectionSourceMirrorCheckpointRecord): string | undefined {
  return normalizedCheckpointCursor(checkpoint.replayFromCheckpoint)
    ?? normalizedCheckpointCursor(checkpoint.checkpoint);
}

function sourceMirrorCheckpointCursorFields(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord
): Pick<DataConnectionSyncRunRequest, "sourceCursor" | "checkpointBefore"> {
  const cursor = replayCursor(checkpoint);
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

import type {
  DataConnectionSyncScheduleDrainResponse
} from "#shared/data-connection";
import type {
  DataConnectionProjectScope,
  DataConnectionTenantScope
} from "../scope/project_scope.js";
import type {
  DataConnectionService
} from "../service_contract.js";

export interface DataConnectionSyncScheduleSchedulerTimer {
  unref?: () => void;
}

export interface DataConnectionSyncScheduleSchedulerOptions {
  dataConnection: Pick<DataConnectionService, "drainSyncSchedules">;
  scope: DataConnectionProjectScope & DataConnectionTenantScope;
  intervalMs?: number;
  limit?: number;
  requestedBy?: string;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => DataConnectionSyncScheduleSchedulerTimer;
  clearTimer?: (timer: DataConnectionSyncScheduleSchedulerTimer) => void;
}

export type DataConnectionSyncScheduleSchedulerRunResult =
  | {
      ok: true;
      status: "completed" | "empty";
      startedAt: string;
      finishedAt: string;
      drain: DataConnectionSyncScheduleDrainResponse;
    }
  | {
      ok: true;
      status: "skipped";
      reason: "already_running";
      startedAt: string;
    }
  | {
      ok: false;
      status: "failed";
      startedAt: string;
      finishedAt: string;
      drain: DataConnectionSyncScheduleDrainResponse;
    };

export interface DataConnectionSyncScheduleSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  skippedTicks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  drainedSchedules: number;
  completedSchedules: number;
  blockedSchedules: number;
  startedAt?: string;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
}

export interface DataConnectionSyncScheduleScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<DataConnectionSyncScheduleSchedulerRunResult>;
  status(): DataConnectionSyncScheduleSchedulerStatus;
}

const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_LIMIT = 10;
const DEFAULT_REQUESTED_BY = "platform:data-connection-sync-scheduler";

export function createDataConnectionSyncScheduleScheduler(
  options: DataConnectionSyncScheduleSchedulerOptions
): DataConnectionSyncScheduleScheduler {
  if (!options.dataConnection.drainSyncSchedules) {
    throw new Error("Data Connection sync schedule drain service is required by the scheduler.");
  }
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const limit = boundedLimit(options.limit);
  const logger = options.logger ?? console;
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let started = false;
  let running = false;
  let timer: DataConnectionSyncScheduleSchedulerTimer | undefined;
  let ticks = 0;
  let skippedTicks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let failedTicks = 0;
  let drainedSchedules = 0;
  let completedSchedules = 0;
  let blockedSchedules = 0;
  let startedAt: string | undefined;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;

  async function runOnce(): Promise<DataConnectionSyncScheduleSchedulerRunResult> {
    const startedAt = new Date().toISOString();
    if (running) {
      skippedTicks += 1;
      return { ok: true, status: "skipped", reason: "already_running", startedAt };
    }
    running = true;
    ticks += 1;
    lastStartedAt = startedAt;
    try {
      const drain = await options.dataConnection.drainSyncSchedules!({
        limit,
        dryRun: false,
        requestedBy: options.requestedBy?.trim() || DEFAULT_REQUESTED_BY
      }, options.scope);
      const finishedAt = new Date().toISOString();
      lastFinishedAt = finishedAt;
      drainedSchedules += drain.summary.drained;
      completedSchedules += drain.summary.completed;
      blockedSchedules += drain.summary.blocked;
      if (drain.summary.due === 0) {
        emptyTicks += 1;
        lastError = undefined;
        return { ok: true, status: "empty", startedAt, finishedAt, drain };
      }
      if (drain.ok && drain.summary.completed === drain.summary.drained) {
        completedTicks += 1;
        lastError = undefined;
        return { ok: true, status: "completed", startedAt, finishedAt, drain };
      }
      failedTicks += 1;
      lastError = drainFailureMessage(drain);
      logger.warn(`[data-connection-sync-scheduler] drain failed: ${lastError}`);
      return { ok: false, status: "failed", startedAt, finishedAt, drain };
    } catch (error) {
      failedTicks += 1;
      lastFinishedAt = new Date().toISOString();
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[data-connection-sync-scheduler] run failed: ${lastError}`);
      throw error;
    } finally {
      running = false;
    }
  }

  function scheduleNext(): void {
    if (!started || timer) return;
    timer = setTimer(() => {
      timer = undefined;
      void runOnce()
        .catch(() => undefined)
        .finally(scheduleNext);
    }, intervalMs);
    timer.unref?.();
  }

  return {
    start: () => {
      if (started) return;
      started = true;
      startedAt = new Date().toISOString();
      scheduleNext();
    },
    stop: () => {
      started = false;
      if (timer) {
        clearTimer(timer);
        timer = undefined;
      }
    },
    runOnce,
    status: () => ({
      started,
      running,
      intervalMs,
      limit,
      ticks,
      skippedTicks,
      completedTicks,
      emptyTicks,
      failedTicks,
      drainedSchedules,
      completedSchedules,
      blockedSchedules,
      ...(startedAt ? { startedAt } : {}),
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {})
    })
  };
}

function boundedIntervalMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_INTERVAL_MS;
  return Math.max(1_000, Math.min(Math.floor(value ?? DEFAULT_INTERVAL_MS), 60 * 60 * 1000));
}

function boundedLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_LIMIT), 50));
}

function drainFailureMessage(drain: DataConnectionSyncScheduleDrainResponse): string {
  const diagnostics = drain.results.flatMap((result) => result.diagnostics).filter(Boolean);
  return diagnostics[0]
    ?? `${drain.summary.blocked} blocked and ${drain.summary.skipped} skipped schedules`;
}

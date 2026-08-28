import type {
  PlatformProjectionWorkerDrainResult,
  PlatformProjectionWorkerService
} from "./platform_projection_workers.js";

export interface PlatformProjectionSchedulerOptions {
  workers: PlatformProjectionWorkerService;
  intervalMs?: number;
  maxBatchesPerWorker?: number;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PlatformProjectionSchedulerTimer;
  clearTimer?: (timer: PlatformProjectionSchedulerTimer) => void;
}

export interface PlatformProjectionSchedulerTimer {
  unref?: () => void;
}

export type PlatformProjectionSchedulerRunResult =
  | {
      ok: true;
      status: "completed";
      startedAt: string;
      finishedAt: string;
      drain: PlatformProjectionWorkerDrainResult;
    }
  | {
      ok: true;
      status: "skipped";
      reason: "already_running";
      startedAt: string;
    };

export interface PlatformProjectionSchedulerStatus {
  running: boolean;
  started: boolean;
  intervalMs: number;
  maxBatchesPerWorker: number;
  ticks: number;
  skippedTicks: number;
  failures: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
}

export interface PlatformProjectionScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<PlatformProjectionSchedulerRunResult>;
  status(): PlatformProjectionSchedulerStatus;
}

const DEFAULT_PROJECTION_SCHEDULER_INTERVAL_MS = 5000;
const DEFAULT_PROJECTION_SCHEDULER_MAX_BATCHES_PER_WORKER = 10;

export function createPlatformProjectionScheduler(
  options: PlatformProjectionSchedulerOptions
): PlatformProjectionScheduler {
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const maxBatchesPerWorker = boundedMaxBatches(options.maxBatchesPerWorker);
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const logger = options.logger ?? console;
  let started = false;
  let running = false;
  let timer: PlatformProjectionSchedulerTimer | undefined;
  let ticks = 0;
  let skippedTicks = 0;
  let failures = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;

  async function runOnce(): Promise<PlatformProjectionSchedulerRunResult> {
    const startedAt = new Date().toISOString();
    if (running) {
      skippedTicks += 1;
      return { ok: true, status: "skipped", reason: "already_running", startedAt };
    }
    running = true;
    ticks += 1;
    lastStartedAt = startedAt;
    try {
      const drain = await options.workers.drain({ maxBatchesPerWorker });
      const finishedAt = new Date().toISOString();
      lastFinishedAt = finishedAt;
      lastError = undefined;
      return { ok: true, status: "completed", startedAt, finishedAt, drain };
    } catch (error) {
      failures += 1;
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[projection-scheduler] drain failed: ${lastError}`);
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
      running,
      started,
      intervalMs,
      maxBatchesPerWorker,
      ticks,
      skippedTicks,
      failures,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {})
    })
  };
}

function boundedIntervalMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_PROJECTION_SCHEDULER_INTERVAL_MS;
  return Math.max(1000, Math.min(Math.floor(value ?? DEFAULT_PROJECTION_SCHEDULER_INTERVAL_MS), 60 * 60 * 1000));
}

function boundedMaxBatches(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_PROJECTION_SCHEDULER_MAX_BATCHES_PER_WORKER;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_PROJECTION_SCHEDULER_MAX_BATCHES_PER_WORKER), 100));
}

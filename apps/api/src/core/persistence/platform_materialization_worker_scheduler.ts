import type {
  PlatformMaterializationWorkerRunOptions,
  PlatformMaterializationWorkerRunResult,
  PlatformMaterializationObjectSecurityPrincipalResolver,
  PlatformMaterializationWorkerService
} from "./platform_materialization_worker.js";

export interface PlatformMaterializationWorkerSchedulerOptions {
  worker: PlatformMaterializationWorkerService;
  runOptions?: PlatformMaterializationWorkerRunOptions;
  intervalMs?: number;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PlatformMaterializationWorkerSchedulerTimer;
  clearTimer?: (timer: PlatformMaterializationWorkerSchedulerTimer) => void;
}

export interface PlatformMaterializationWorkerSchedulerTimer {
  unref?: () => void;
}

export type PlatformMaterializationWorkerSchedulerRunResult =
  | {
      ok: true;
      status: "completed" | "empty";
      startedAt: string;
      finishedAt: string;
      worker: PlatformMaterializationWorkerRunResult;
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
      worker: PlatformMaterializationWorkerRunResult;
    };

export interface PlatformMaterializationWorkerSchedulerStatus {
  running: boolean;
  started: boolean;
  intervalMs: number;
  ticks: number;
  skippedTicks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastWorkerStatus?: PlatformMaterializationWorkerRunResult["status"];
  lastError?: string;
}

export interface PlatformMaterializationWorkerScheduler {
  start(): void;
  stop(): void;
  /** Stops admission and waits for the active run. The runtime supplies the shutdown deadline. */
  close(): Promise<void>;
  runOnce(): Promise<PlatformMaterializationWorkerSchedulerRunResult>;
  status(): PlatformMaterializationWorkerSchedulerStatus;
  attachObjectSecurityPrincipalResolver?(
    resolver: PlatformMaterializationObjectSecurityPrincipalResolver
  ): void;
}

const DEFAULT_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS = 5000;

export function createPlatformMaterializationWorkerScheduler(
  options: PlatformMaterializationWorkerSchedulerOptions
): PlatformMaterializationWorkerScheduler {
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const logger = options.logger ?? console;
  let started = false;
  let inFlight: Promise<PlatformMaterializationWorkerSchedulerRunResult> | undefined;
  let closing: Promise<void> | undefined;
  let timer: PlatformMaterializationWorkerSchedulerTimer | undefined;
  let ticks = 0;
  let skippedTicks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let failedTicks = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastWorkerStatus: PlatformMaterializationWorkerRunResult["status"] | undefined;
  let lastError: string | undefined;

  async function runOnce(): Promise<PlatformMaterializationWorkerSchedulerRunResult> {
    if (closing) throw new Error("The materialization worker scheduler has been closed");
    const startedAt = new Date().toISOString();
    if (inFlight) {
      skippedTicks += 1;
      return { ok: true, status: "skipped", reason: "already_running", startedAt };
    }
    ticks += 1;
    lastStartedAt = startedAt;
    inFlight = Promise.resolve().then(() => runWorker(startedAt));
    try {
      return await inFlight;
    } finally {
      inFlight = undefined;
    }
  }

  async function runWorker(startedAt: string): Promise<PlatformMaterializationWorkerSchedulerRunResult> {
    try {
      const worker = await options.worker.runOnce(options.runOptions ?? {});
      const finishedAt = new Date().toISOString();
      lastFinishedAt = finishedAt;
      lastWorkerStatus = worker.status;
      if (worker.ok) {
        lastError = undefined;
        if (worker.status === "empty") {
          emptyTicks += 1;
          return { ok: true, status: "empty", startedAt, finishedAt, worker };
        }
        completedTicks += 1;
        return { ok: true, status: "completed", startedAt, finishedAt, worker };
      }
      failedTicks += 1;
      lastError = worker.error ?? worker.status;
      logger.warn(`[materialization-worker-scheduler] worker failed: ${lastError}`);
      return { ok: false, status: "failed", startedAt, finishedAt, worker };
    } catch (error) {
      failedTicks += 1;
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[materialization-worker-scheduler] run failed: ${lastError}`);
      throw error;
    }
  }

  function scheduleNext(): void {
    if (!started || timer) return;
    const scheduledTimer = setTimer(() => {
      if (timer !== scheduledTimer) return;
      timer = undefined;
      void runOnce()
        .catch(() => undefined)
        .finally(scheduleNext);
    }, intervalMs);
    timer = scheduledTimer;
    timer.unref?.();
  }

  function stop(): void {
    started = false;
    const scheduledTimer = timer;
    timer = undefined;
    if (scheduledTimer) clearTimer(scheduledTimer);
  }

  return {
    start: () => {
      if (closing) throw new Error("The materialization worker scheduler has been closed");
      if (started) return;
      started = true;
      scheduleNext();
    },
    stop,
    close: () => {
      if (closing) return closing;
      closing = inFlight?.then(() => undefined) ?? Promise.resolve();
      stop();
      return closing;
    },
    runOnce,
    ...(options.worker.attachObjectSecurityPrincipalResolver ? {
      attachObjectSecurityPrincipalResolver: (resolver: PlatformMaterializationObjectSecurityPrincipalResolver) =>
        options.worker.attachObjectSecurityPrincipalResolver!(resolver)
    } : {}),
    status: () => ({
      running: inFlight !== undefined,
      started,
      intervalMs,
      ticks,
      skippedTicks,
      completedTicks,
      emptyTicks,
      failedTicks,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastWorkerStatus ? { lastWorkerStatus } : {}),
      ...(lastError ? { lastError } : {})
    })
  };
}

function boundedIntervalMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS;
  return Math.max(1000, Math.min(Math.floor(value ?? DEFAULT_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS), 60 * 60 * 1000));
}

export interface PipelineSchedulerTimer { unref?: () => void }

export interface PipelineSchedulerOptions {
  runExclusive?: <T>(task: () => Promise<T>) => Promise<T>;
  intervalMs?: number;
  now?: () => Date;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PipelineSchedulerTimer;
  clearTimer?: (timer: PipelineSchedulerTimer) => void;
}

interface SchedulerPlan<T> {
  intervalMs: number;
  firstRun: "immediate" | "delayed";
  failureLabel: string;
  execute(startedAt: string): Promise<T>;
  classify?(result: T): "completed" | "empty" | "failed";
}

export function warnScheduler(logger: Pick<Console, "warn">, message: string): void {
  try { logger.warn(message); } catch { /* Diagnostics must not replace the original result. */ }
}

function leaseUnavailable(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "code" in error) {
    return error.code === "PERSISTENCE_ADVISORY_LOCK_TIMEOUT" || error.code === "PERSISTENCE_ADVISORY_LOCK_OVERLOADED";
  }
  return error instanceof Error && /^(?:lease|lock) unavailable$/i.test(error.message);
}

/** Build scheduling and replay governance share admission, timing and lease
 * accounting. Each domain still owns its actual work and result classification. */
export function createPipelineSchedulerLoop<T extends { finishedAt: string }>(
  options: PipelineSchedulerOptions, plan: SchedulerPlan<T>
) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? console;
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let generation = 0, started = false, running = false;
  let timer: PipelineSchedulerTimer | undefined;
  let ticks = 0, completedTicks = 0, failedTicks = 0, skippedTicks = 0, emptyTicks = 0;
  let lastStartedAt: string | undefined, lastFinishedAt: string | undefined, lastError: string | undefined;
  let lastRun: T | undefined;

  async function runOnce() {
    const startedAt = now().toISOString();
    if (running) {
      skippedTicks++;
      return { status: "skipped" as const, reason: "already_running" as const, startedAt };
    }
    running = true;
    ticks++;
    lastStartedAt = startedAt;
    let entered = false;
    const task = () => {
      entered = true;
      return plan.execute(startedAt);
    };
    try {
      const run = await (options.runExclusive ? options.runExclusive(task) : task());
      const outcome = plan.classify?.(run) ?? "completed";
      if (outcome === "empty") emptyTicks++;
      else if (outcome === "failed") failedTicks++;
      else completedTicks++;
      lastRun = run;
      lastFinishedAt = run.finishedAt;
      lastError = undefined;
      return run;
    } catch (error) {
      // A lock failure inside an admitted task or during lease release is a
      // failed run. Only contention before entering the task is a skipped tick.
      if (!entered && leaseUnavailable(error)) {
        skippedTicks++;
        return { status: "skipped" as const, reason: "lease_unavailable" as const, startedAt };
      }
      failedTicks++;
      lastError = error instanceof Error ? error.message : String(error);
      warnScheduler(logger, `${plan.failureLabel}: ${lastError}`);
      throw error;
    } finally {
      running = false;
    }
  }

  function stop() {
    generation++;
    started = false;
    const previous = timer;
    timer = undefined;
    if (previous) clearTimer(previous);
  }

  function scheduleNext(owner: number) {
    if (!started || owner !== generation || timer) return;
    const handle = setTimer(() => {
      if (owner !== generation || timer !== handle) return;
      timer = undefined;
      void dispatch(owner);
    }, plan.intervalMs);
    timer = handle;
    timer.unref?.();
  }

  async function dispatch(owner: number) {
    try { await runOnce(); } catch { /* runOnce records failures and rethrows to manual callers. */ }
    try {
      scheduleNext(owner);
    } catch (error) {
      stop();
      lastError = error instanceof Error ? error.message : String(error);
      warnScheduler(logger, `${plan.failureLabel}: ${lastError}`);
    }
  }

  function start() {
    if (started) return;
    started = true;
    try {
      if (plan.firstRun === "immediate") void dispatch(generation);
      else scheduleNext(generation);
    } catch (error) {
      stop();
      throw error;
    }
  }

  return {
    start, stop, runOnce,
    status: () => ({
      started, running, intervalMs: plan.intervalMs, ticks, completedTicks, failedTicks, skippedTicks,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {}),
      ...(lastRun ? { lastRun } : {})
    }),
    get emptyTicks() { return emptyTicks; }
  };
}

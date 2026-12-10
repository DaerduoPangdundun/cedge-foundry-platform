import type { PlatformLogicService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformLogicMonitorSchedulerTimer {
  unref?: () => void;
}

export interface PlatformLogicMonitorSchedulerOptions {
  logic: Pick<PlatformLogicService, "reconcileDueFunctionMonitors">;
  tenant: PlatformTenantScope;
  intervalMs?: number;
  limit?: number;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PlatformLogicMonitorSchedulerTimer;
  clearTimer?: (timer: PlatformLogicMonitorSchedulerTimer) => void;
  now?: () => Date;
}

export interface PlatformLogicMonitorSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  skippedTicks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  evaluatedMonitors: number;
  alertStates: number;
  startedAt?: string;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
}

export interface PlatformLogicMonitorScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<{
    status: "completed" | "empty" | "skipped";
    due?: number;
    evaluated?: number;
    alertStates?: number;
  }>;
  status(): PlatformLogicMonitorSchedulerStatus;
}

const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_LIMIT = 100;

export function createPlatformLogicMonitorScheduler(
  options: PlatformLogicMonitorSchedulerOptions
): PlatformLogicMonitorScheduler {
  if (!options.logic.reconcileDueFunctionMonitors) {
    throw new Error("Logic Function due-monitor reconciliation is required by the scheduler.");
  }
  const tenant = platformTenantScope(options.tenant);
  const intervalMs = boundedInteger(options.intervalMs, DEFAULT_INTERVAL_MS, 1_000, 60 * 60_000);
  const limit = boundedInteger(options.limit, DEFAULT_LIMIT, 1, 500);
  const logger = options.logger ?? console;
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const now = options.now ?? (() => new Date());
  let started = false;
  let running = false;
  let timer: PlatformLogicMonitorSchedulerTimer | undefined;
  let ticks = 0;
  let skippedTicks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let failedTicks = 0;
  let evaluatedMonitors = 0;
  let alertStates = 0;
  let startedAt: string | undefined;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;

  async function runOnce() {
    if (running) {
      skippedTicks += 1;
      return { status: "skipped" as const };
    }
    running = true;
    ticks += 1;
    const evaluationTime = now();
    lastStartedAt = evaluationTime.toISOString();
    try {
      const result = await options.logic.reconcileDueFunctionMonitors!(limit, tenant, evaluationTime);
      lastFinishedAt = now().toISOString();
      evaluatedMonitors += result.evaluated;
      alertStates += result.alertStates;
      lastError = undefined;
      if (result.due === 0) {
        emptyTicks += 1;
        return { status: "empty" as const, ...result };
      }
      completedTicks += 1;
      return { status: "completed" as const, ...result };
    } catch (error) {
      failedTicks += 1;
      lastFinishedAt = now().toISOString();
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[logic-function-monitor-scheduler] evaluation failed: ${lastError}`);
      throw error;
    } finally {
      running = false;
    }
  }

  function scheduleNext(): void {
    if (!started || timer) return;
    timer = setTimer(() => {
      timer = undefined;
      void runOnce().catch(() => undefined).finally(scheduleNext);
    }, intervalMs);
    timer.unref?.();
  }

  return {
    start() {
      if (started) return;
      started = true;
      startedAt = now().toISOString();
      scheduleNext();
    },
    stop() {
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
      evaluatedMonitors,
      alertStates,
      ...(startedAt ? { startedAt } : {}),
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {})
    })
  };
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(Math.floor(value ?? fallback), maximum));
}

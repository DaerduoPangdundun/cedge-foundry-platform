import type {
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCleanupResponse
} from "#shared/agents";
import type { PlatformAgentStudioService } from "../platform_agent_contract.js";

export interface PlatformAgentSessionCleanupSchedulerOptions {
  agents: Required<Pick<PlatformAgentStudioService, "cleanupSessions">>;
  intervalMs?: number;
  limit?: number;
  request?: Omit<PlatformAgentSessionCleanupRequest, "limit">;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PlatformAgentSessionCleanupSchedulerTimer;
  clearTimer?: (timer: PlatformAgentSessionCleanupSchedulerTimer) => void;
}

export interface PlatformAgentSessionCleanupSchedulerTimer {
  unref?: () => void;
}

export type PlatformAgentSessionCleanupSchedulerRunResult =
  | {
      ok: true;
      status: "completed";
      startedAt: string;
      finishedAt: string;
      result: PlatformAgentSessionCleanupResponse;
    }
  | {
      ok: true;
      status: "skipped";
      reason: "already_running";
      startedAt: string;
    };

export interface PlatformAgentSessionCleanupSchedulerStatus {
  running: boolean;
  started: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  completedTicks: number;
  emptyTicks: number;
  skippedTicks: number;
  failedTicks: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastResult?: PlatformAgentSessionCleanupResponse;
  scope: PlatformAgentSessionCleanupSchedulerScope;
}

export interface PlatformAgentSessionCleanupSchedulerScope {
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentSessionCleanupRequest["resourceType"];
}

export interface PlatformAgentSessionCleanupScheduler {
  start(): void;
  stop(): void;
  runOnce(): Promise<PlatformAgentSessionCleanupSchedulerRunResult>;
  status(): PlatformAgentSessionCleanupSchedulerStatus;
}

const DEFAULT_AGENT_SESSION_CLEANUP_INTERVAL_MS = 60_000;
const MIN_AGENT_SESSION_CLEANUP_INTERVAL_MS = 1_000;
const MAX_AGENT_SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_AGENT_SESSION_CLEANUP_LIMIT = 100;
const MAX_AGENT_SESSION_CLEANUP_LIMIT = 1_000;
export function createPlatformAgentSessionCleanupScheduler(
  options: PlatformAgentSessionCleanupSchedulerOptions
): PlatformAgentSessionCleanupScheduler {
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const limit = boundedLimit(options.limit);
  const request = normalizeRequest(options.request);
  const logger = options.logger ?? console;
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let started = false;
  let running = false;
  let timer: PlatformAgentSessionCleanupSchedulerTimer | undefined;
  let ticks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let skippedTicks = 0;
  let failedTicks = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;
  let lastResult: PlatformAgentSessionCleanupResponse | undefined;

  async function runOnce(): Promise<PlatformAgentSessionCleanupSchedulerRunResult> {
    const startedAt = new Date().toISOString();
    if (running) {
      skippedTicks += 1;
      return { ok: true, status: "skipped", reason: "already_running", startedAt };
    }
    running = true;
    ticks += 1;
    lastStartedAt = startedAt;
    try {
      const result = await options.agents.cleanupSessions({
        ...request,
        limit
      });
      const finishedAt = new Date().toISOString();
      completedTicks += 1;
      if (result.total === 0) {
        emptyTicks += 1;
      }
      lastFinishedAt = finishedAt;
      lastResult = result;
      lastError = undefined;
      return {
        ok: true,
        status: "completed",
        startedAt,
        finishedAt,
        result
      };
    } catch (error) {
      failedTicks += 1;
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[agent-session-cleanup-scheduler] cleanup failed: ${lastError}`);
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
      limit,
      ticks,
      completedTicks,
      emptyTicks,
      skippedTicks,
      failedTicks,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {}),
      ...(lastResult ? { lastResult } : {}),
      scope: scopeFromRequest(request)
    })
  };
}

function normalizeRequest(
  request: Omit<PlatformAgentSessionCleanupRequest, "limit"> | undefined
): Omit<PlatformAgentSessionCleanupRequest, "limit"> {
  return request ? { ...request } : {};
}

function scopeFromRequest(
  request: Omit<PlatformAgentSessionCleanupRequest, "limit">
): PlatformAgentSessionCleanupSchedulerScope {
  return {
    ...(request.organizationId ? { organizationId: request.organizationId } : {}),
    ...(request.spaceId ? { spaceId: request.spaceId } : {}),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {})
  };
}

function boundedIntervalMs(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_AGENT_SESSION_CLEANUP_INTERVAL_MS;
  return Math.max(
    MIN_AGENT_SESSION_CLEANUP_INTERVAL_MS,
    Math.min(Math.floor(numeric), MAX_AGENT_SESSION_CLEANUP_INTERVAL_MS)
  );
}

function boundedLimit(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_AGENT_SESSION_CLEANUP_LIMIT;
  return Math.max(1, Math.min(Math.floor(numeric), MAX_AGENT_SESSION_CLEANUP_LIMIT));
}

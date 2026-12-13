import type {
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import type {
  DataConnectionProjectScope,
  DataConnectionSyncScheduleListScope,
  DataConnectionTenantScope
} from "../scope/project_scope.js";
import type {
  DataConnectionService
} from "../service_contract.js";
import { settleMapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { DataConnectionBackgroundScopeReader } from "../storage/data_connection_audit_persistence.js";
import { createDataConnectionBackgroundScopeBatch, DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY } from "./background_scope_batches.js";

export interface DataConnectionSyncScheduleSchedulerTimer {
  unref?: () => void;
}

export interface DataConnectionSyncScheduleSchedulerOptions {
  dataConnection: {
    drainSyncSchedules: NonNullable<DataConnectionService["drainSyncSchedules"]>;
    listSyncSchedules: NonNullable<DataConnectionService["listSyncSchedules"]>;
    reconcileSyncScheduleHealth: NonNullable<DataConnectionService["reconcileSyncScheduleHealth"]>;
  };
  scope: DataConnectionProjectScope & DataConnectionTenantScope;
  listBackgroundScopes?: DataConnectionBackgroundScopeReader;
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
  if (!options.dataConnection.listSyncSchedules || !options.dataConnection.reconcileSyncScheduleHealth) {
    throw new Error("Data Connection sync schedule listing and health reconciliation are required by the scheduler.");
  }
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const limit = boundedLimit(options.limit);
  const readScopeBatch = createDataConnectionBackgroundScopeBatch(options.scope, options.listBackgroundScopes);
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
      const now = new Date().toISOString();
      const scopes = await readScopeBatch(limit);
      const projectConcurrency = Math.max(1, Math.floor(DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY / Math.max(1, scopes.length)));
      const scopeOutcomes = await settleMapWithConcurrency(
        scopes, DATA_CONNECTION_BACKGROUND_SCOPE_CONCURRENCY, async (entry) => {
          await options.dataConnection.reconcileSyncScheduleHealth(entry.scope);
          const schedules = await listAllSchedules(entry.scope);
          const due = schedules.filter((schedule) => scheduleDue(schedule, now)).sort(compareSchedules).slice(0, entry.limit);
          return drainProjectScopedSchedules(
            entry.scope, due, now, earliestNextRunAt(schedules.filter((schedule) => schedule.status === "active")), projectConcurrency
          );
        }
      );
      const outcomes = scopeOutcomes.flatMap<PromiseSettledResult<DataConnectionSyncScheduleDrainResponse>>(
        (scope) => scope.status === "fulfilled" ? scope.value : [scope]
      );
      const drains = outcomes.flatMap((outcome) => outcome.status === "fulfilled" ? [outcome.value] : []);
      const scopeFailure = outcomes.find((outcome) => outcome.status === "rejected");
      if (scopeFailure && !drains.length) throw scopeFailure.reason;
      const drain = mergeDrainResponses(drains, now);
      const finishedAt = new Date().toISOString();
      lastFinishedAt = finishedAt;
      drainedSchedules += drain.summary.drained;
      completedSchedules += drain.summary.completed;
      blockedSchedules += drain.summary.blocked;
      if (scopeFailure) {
        failedTicks += 1;
        lastError = scopeFailure.reason instanceof Error ? scopeFailure.reason.message : String(scopeFailure.reason);
        logger.warn(`[data-connection-sync-scheduler] scope drain failed: ${lastError}`);
        return { ok: false, status: "failed", startedAt, finishedAt, drain: { ...drain, ok: false } };
      }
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

  async function listAllSchedules(scope: DataConnectionProjectScope & DataConnectionTenantScope): Promise<DataConnectionSyncScheduleRecord[]> {
    const schedules: DataConnectionSyncScheduleRecord[] = [];
    const seenCursors = new Set<string>();
    let cursor: DataConnectionSyncScheduleListScope["cursor"];
    do {
      const page = await options.dataConnection.listSyncSchedules(200, {
        ...scope,
        ...(cursor ? { cursor } : {})
      });
      schedules.push(...page.items);
      const nextCursor = page.page.nextCursor ?? undefined;
      if (!nextCursor) {
        cursor = undefined;
        continue;
      }
      const cursorKey = `${nextCursor.nextRunAt}\u0000${nextCursor.scheduleId}`;
      if (seenCursors.has(cursorKey)) {
        throw new Error("Data Connection sync schedule scheduler pagination cursor did not advance");
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    } while (cursor);
    return schedules;
  }

  async function drainProjectScopedSchedules(
    scope: DataConnectionProjectScope & DataConnectionTenantScope,
    due: DataConnectionSyncScheduleRecord[],
    now: string,
    nextRunAt: string | undefined,
    concurrency: number
  ): Promise<Array<PromiseSettledResult<DataConnectionSyncScheduleDrainResponse>>> {
    if (!due.length) {
      return [{ status: "fulfilled", value: emptyDrainResponse(now, nextRunAt) }];
    }
    const groups = new Map<string | undefined, {
      scope: DataConnectionProjectScope & DataConnectionTenantScope;
      scheduleIds: string[];
    }>();
    for (const schedule of due) {
      const projectId = schedule.projectId?.trim() || undefined;
      const existing = groups.get(projectId);
      if (existing) {
        existing.scheduleIds.push(schedule.scheduleId);
        continue;
      }
      groups.set(projectId, {
        scope: {
          ...scope,
          ...(projectId ? { projectId } : {})
        },
        scheduleIds: [schedule.scheduleId]
      });
    }
    // Keep the tick active until every project settles, even if a sibling fails.
    return settleMapWithConcurrency(Array.from(groups.values()), concurrency, (group) =>
      options.dataConnection.drainSyncSchedules({
        limit: group.scheduleIds.length,
        now,
        dryRun: false,
        requestedBy: options.requestedBy?.trim() || DEFAULT_REQUESTED_BY,
        scheduleIds: group.scheduleIds
      }, group.scope)
    );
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

function scheduleDue(schedule: DataConnectionSyncScheduleRecord, now: string): boolean {
  return schedule.status === "active"
    && Number.isFinite(Date.parse(schedule.nextRunAt))
    && Date.parse(schedule.nextRunAt) <= Date.parse(now);
}

function compareSchedules(left: DataConnectionSyncScheduleRecord, right: DataConnectionSyncScheduleRecord): number {
  return left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId);
}

function earliestNextRunAt(schedules: DataConnectionSyncScheduleRecord[]): string | undefined {
  return schedules
    .map((schedule) => schedule.nextRunAt)
    .filter((value) => Number.isFinite(Date.parse(value)))
    .sort((left, right) => Date.parse(left) - Date.parse(right))[0];
}

function emptyDrainResponse(
  generatedAt: string,
  nextRunAt: string | undefined
): DataConnectionSyncScheduleDrainResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedule_drain",
    generatedAt,
    schedules: [],
    runs: [],
    results: [],
    summary: {
      due: 0,
      drained: 0,
      completed: 0,
      blocked: 0,
      skipped: 0,
      rows: 0,
      ...(nextRunAt ? { nextRunAt } : {})
    }
  };
}

function mergeDrainResponses(
  drains: DataConnectionSyncScheduleDrainResponse[],
  generatedAt: string
): DataConnectionSyncScheduleDrainResponse {
  const summary = drains.reduce((total, drain) => ({
    due: total.due + drain.summary.due,
    drained: total.drained + drain.summary.drained,
    completed: total.completed + drain.summary.completed,
    blocked: total.blocked + drain.summary.blocked,
    skipped: total.skipped + drain.summary.skipped,
    rows: total.rows + drain.summary.rows
  }), { due: 0, drained: 0, completed: 0, blocked: 0, skipped: 0, rows: 0 });
  const nextRunAt = drains
    .map((drain) => drain.summary.nextRunAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(left) - Date.parse(right))[0];
  return {
    ok: drains.every((drain) => drain.ok),
    kind: "data_connection_sync_schedule_drain",
    generatedAt,
    schedules: drains.flatMap((drain) => drain.schedules),
    runs: drains.flatMap((drain) => drain.runs),
    results: drains.flatMap((drain) => drain.results),
    summary: {
      ...summary,
      ...(nextRunAt ? { nextRunAt } : {})
    }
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

import type { AgentSupervisionJobRef, SupervisedAgentJobLane } from "../../agent-supervision/platform_agent_supervision.js";
import { supervisionProjectScopes } from "../../agent-supervision/platform_agent_supervision.js";
import type {
  PlatformAgentHarnessSuiteScheduleRunResponse,
  PlatformAgentJobExecutionResponse,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentRuntimeContinuationExecutionDispatchKind
} from "#shared/agents";
import {
  isPlatformAgentRuntimeContinuationWorkItem,
  platformAgentJobRuntimeContinuationExecution
} from "#shared/agents";
import type {
  PlatformAgentJobClaimFilters,
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../platform_agent_contract.js";
import type {
  PlatformAgentJobSchedulerFairnessStateRecord,
  PlatformAgentPersistence
} from "../support/platform_agent_persistence.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { projectServiceAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import {
  platformAgentJobRuntimeDynamicNodeQueueItems,
  platformAgentJobRuntimeDynamicSubplanSnapshot
} from "../runtime/platform_agent_runtime_dynamic_subplan.js";

export interface PlatformAgentJobSchedulerOptions {
  agents: PlatformAgentStudioService;
  workerId: string;
  leaseMs?: number;
  intervalMs?: number;
  maxJobsPerTick?: number;
  maxConcurrency?: number;
  preferRuntimeContinuations?: boolean;
  preferRuntimeDynamicSubplans?: boolean;
  filters?: PlatformAgentProjectResourceFilters;
  supervisionAdditionalProjectIds?: readonly string[];
  context?: PlatformAgentOperationContext;
  fairnessStore?: PlatformAgentJobSchedulerFairnessStore;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => PlatformAgentJobSchedulerTimer;
  clearTimer?: (timer: PlatformAgentJobSchedulerTimer) => void;
  nowMs?: () => number;
}

export interface PlatformAgentJobSchedulerFairnessStore {
  loadRecentProjectIds(): Promise<string[]>;
  saveRecentProjectIds(projectIds: string[]): Promise<void>;
  advanceRecentProjectIds?(snapshot: string[], processedProjectIds: string[]): Promise<string[]>;
}

export interface PlatformAgentJobSchedulerTimer {
  unref?: () => void;
}

export interface PlatformAgentJobSchedulerDrainSummary {
  attempted: number;
  completed: number;
  failed: number;
  requeued: number;
  canceled: number;
  runtimeContinuations: number;
  runtimeContinuationDispatches: PlatformAgentJobSchedulerRuntimeContinuationDispatchSummary;
  runtimeContinuationWorkItems: PlatformAgentJobSchedulerRuntimeContinuationWorkItemSummary;
  runtimeDynamicSubplans: PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary;
  idle: boolean;
}

export interface PlatformAgentJobSchedulerPerformance {
  durationMs: number;
  attemptedPerSecond: number;
  dynamicNodeWorkItemsPerSecond: number;
  maxJobsPerTick: number;
  maxConcurrency: number;
  saturatedTick: boolean;
}

export interface PlatformAgentJobSchedulerRuntimeContinuationDispatchSummary {
  modelTurn: number;
  toolBatch: number;
  toolCall: number;
  none: number;
  unknown: number;
}

export interface PlatformAgentJobSchedulerRuntimeContinuationWorkItemSummary {
  modelTurn: number;
  toolBatch: number;
  toolCall: number;
}

export interface PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary {
  jobs: number;
  dynamicNodes: number;
  modelTurnNodes: number;
  toolBatchNodes: number;
  toolCallNodes: number;
  executableCandidates: number;
  executableWorkItems: number;
  latestClaims: number;
  claimedNodes: number;
  claimedWorkItems: number;
  claimedModelTurnWorkItems: number;
  claimedToolBatchWorkItems: number;
  claimedToolCallWorkItems: number;
  queueItems: number;
  executableQueueItems: number;
  standaloneEligibleQueueItems: number;
  expiredRunningQueueItems: number;
  payloadMissingQueueItems: number;
  standaloneExecutedWorkItems: number;
  standaloneExecutedToolBatchWorkItems: number;
  standaloneExecutedToolCallWorkItems: number;
  claimedQueueItems: number;
  runnableNodes: number;
  runningNodes: number;
  completedNodes: number;
  failedNodes: number;
  latestMerges: number;
}

export type PlatformAgentJobSchedulerRunResult =
  | {
      ok: true;
      status: "completed";
      startedAt: string;
      finishedAt: string;
      scheduled?: PlatformAgentHarnessSuiteScheduleRunResponse;
      summary: PlatformAgentJobSchedulerDrainSummary;
      performance?: PlatformAgentJobSchedulerPerformance;
      executions: PlatformAgentJobExecutionResponse[];
    }
  | {
      ok: true;
      status: "skipped";
      reason: "already_running";
      startedAt: string;
    };

export interface PlatformAgentJobSchedulerStatus {
  running: boolean;
  started: boolean;
  workerId: string;
  intervalMs: number;
  leaseMs: number;
  maxJobsPerTick: number;
  maxConcurrency: number;
  preferRuntimeContinuations: boolean;
  preferRuntimeDynamicSubplans: boolean;
  ticks: number;
  skippedTicks: number;
  failures: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastSummary?: PlatformAgentJobSchedulerDrainSummary;
  lastDiagnostics?: PlatformAgentJobSchedulerDiagnostics;
  lastPerformance?: PlatformAgentJobSchedulerPerformance;
  fairness: PlatformAgentJobSchedulerFairnessStatus;
}

export interface PlatformAgentJobSchedulerDiagnostics {
  status: "idle" | "active" | "warning" | "critical";
  reasons: string[];
  runtimeContinuations: number;
  dynamicSubplanJobs: number;
  dynamicSubplanBacklog: boolean;
  expiredDynamicNodeLeases: number;
  payloadMissingDynamicNodes: number;
  claimedDynamicNodeWorkItems: number;
}

export interface PlatformAgentJobSchedulerFairnessStatus {
  strategy: "recent_project_window";
  shared: boolean;
  historySize: number;
  recentProjectIds: string[];
  recentProjectCount: number;
  excludedClaimAttempts: number;
  fallbackClaimAttempts: number;
  lastTick?: PlatformAgentJobSchedulerFairnessTickStatus;
}

export interface PlatformAgentJobSchedulerFairnessTickStatus {
  startedWithRecentProjectIds: string[];
  finishedWithRecentProjectIds: string[];
  processedProjectIds: string[];
  excludedClaimAttempts: number;
  fallbackClaimAttempts: number;
  lastExcludedProjectIds?: string[];
}

export interface PlatformAgentJobScheduler extends SupervisedAgentJobLane {
  start(): void;
  stop(): void;
  runOnce(): Promise<PlatformAgentJobSchedulerRunResult>;
  status(): PlatformAgentJobSchedulerStatus;
}

const DEFAULT_AGENT_JOB_SCHEDULER_INTERVAL_MS = 5000;
const DEFAULT_AGENT_JOB_SCHEDULER_LEASE_MS = 30000;
const DEFAULT_AGENT_JOB_SCHEDULER_MAX_JOBS_PER_TICK = 5;
const DEFAULT_AGENT_JOB_SCHEDULER_MAX_CONCURRENCY = 1;
const AGENT_JOB_SCHEDULER_FAIRNESS_HISTORY_SIZE = 50;
const DEFAULT_AGENT_JOB_SCHEDULER_FAIRNESS_KEY = "agent-job-scheduler:recent-projects";

interface PlatformAgentJobSchedulerFairnessPersistence {
  loadAgentJobSchedulerFairnessState: NonNullable<PlatformAgentPersistence["loadAgentJobSchedulerFairnessState"]>;
  saveAgentJobSchedulerFairnessState: NonNullable<PlatformAgentPersistence["saveAgentJobSchedulerFairnessState"]>;
}

export function createPlatformAgentPersistenceJobSchedulerFairnessStore(
  persistence: PlatformAgentJobSchedulerFairnessPersistence,
  namespace: string,
  key = DEFAULT_AGENT_JOB_SCHEDULER_FAIRNESS_KEY,
  tenant: PlatformTenantScope = {}
): PlatformAgentJobSchedulerFairnessStore {
  async function save(projectIds: string[], processedProjectIds?: string[]): Promise<string[]> {
    const record: PlatformAgentJobSchedulerFairnessStateRecord = {
      ...tenant,
      namespace,
      key,
      recentProjectIds: normalizeRecentProjectIds(projectIds),
      updatedAt: new Date().toISOString()
    };
    if (!processedProjectIds) {
      await persistence.saveAgentJobSchedulerFairnessState(record);
      return record.recentProjectIds;
    }
    // The proposed window has last-use order. Replaying its untouched prefix
    // could displace projects another worker just added or revive evicted ones.
    const processed = new Set(processedProjectIds);
    const additions = record.recentProjectIds.filter(id => processed.has(id));
    let committed = record.recentProjectIds;
    await persistence.saveAgentJobSchedulerFairnessState(record, current => {
      committed = normalizeRecentProjectIds([...current, ...additions]);
      return committed;
    });
    return committed;
  }
  return {
    async loadRecentProjectIds() {
      const state = await persistence.loadAgentJobSchedulerFairnessState(namespace, key, tenant);
      return normalizeRecentProjectIds(state?.recentProjectIds ?? []);
    },
    async saveRecentProjectIds(projectIds) {
      await save(projectIds);
    },
    advanceRecentProjectIds: save
  };
}

export function createPlatformAgentJobScheduler(
  options: PlatformAgentJobSchedulerOptions
): PlatformAgentJobScheduler {
  const workerId = options.workerId.trim() || "platform-agent-job-worker";
  const intervalMs = boundedIntervalMs(options.intervalMs);
  const leaseMs = boundedLeaseMs(options.leaseMs);
  const maxJobsPerTick = boundedMaxJobsPerTick(options.maxJobsPerTick);
  const maxConcurrency = boundedMaxConcurrency(options.maxConcurrency);
  const preferRuntimeContinuations = options.preferRuntimeContinuations !== false;
  const preferRuntimeDynamicSubplans = options.preferRuntimeDynamicSubplans !== false;
  const supervisionScopes = supervisionProjectScopes(options.filters ?? {}, options.supervisionAdditionalProjectIds);
  const supervisedProjectIds = options.filters?.projectId ? new Set(supervisionScopes.map(scope => scope.projectId)) : undefined;
  const schedulerProjectFilters: PlatformAgentProjectResourceFilters = {
    ...(options.filters ?? {}),
    ...projectServiceAccessElevation(
      "platform-agent-job-scheduler",
      "resolve governed agent project resources for scheduled jobs"
    )
  };
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const nowMs = options.nowMs ?? (() => Date.now());
  const logger = options.logger ?? console;
  let started = false;
  let running = false;
  let timer: PlatformAgentJobSchedulerTimer | undefined;
  let ticks = 0;
  let skippedTicks = 0;
  let failures = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;
  let lastSummary: PlatformAgentJobSchedulerDrainSummary | undefined;
  let lastPerformance: PlatformAgentJobSchedulerPerformance | undefined;
  let excludedClaimAttempts = 0;
  let fallbackClaimAttempts = 0;
  let lastFairnessTick: PlatformAgentJobSchedulerFairnessTickStatus | undefined;
  const localRecentProjectIds: string[] = [];
  let statusRecentProjectIds: string[] = [];
  const sharedFairnessStore = Boolean(options.fairnessStore);
  const fairnessStore: PlatformAgentJobSchedulerFairnessStore = options.fairnessStore ?? {
    async loadRecentProjectIds() {
      return localRecentProjectIds;
    },
    async saveRecentProjectIds(projectIds: string[]) {
      localRecentProjectIds.splice(0, localRecentProjectIds.length, ...projectIds);
    }
  };

  async function runSupervisedJobs(jobs: readonly AgentSupervisionJobRef[], shouldContinue: () => boolean = () => true): Promise<void> {
    if (running) return;
    running = true;
    try {
      // This shares the ordinary scheduler's admission lock and concurrency limits.
      const unique = [...new Map(jobs.map(job => [job.jobId, job])).values()]
        .filter(job => (!supervisedProjectIds || supervisedProjectIds.has(job.projectId))
          && (!options.filters?.organizationId || job.organizationId === options.filters.organizationId)
          && (!options.filters?.spaceId || job.spaceId === options.filters.spaceId))
        .slice(0, maxJobsPerTick);
      for (let offset = 0; offset < unique.length && shouldContinue(); offset += maxConcurrency) {
        const settled = await Promise.allSettled(unique.slice(offset, offset + maxConcurrency).map(async (ref, slot) => {
          const filters = { ...schedulerProjectFilters, ...ref };
          const job=options.agents.supervision?.peekJobRef?await options.agents.supervision.peekJobRef(ref):await options.agents.getJob(ref.agentId,ref.jobId,filters);
          if (!job || job.jobType !== "agent_run" || !["queued", "running"].includes(job.status)
            || job.request.supervisionRole !== ref.role || job.request.actor !== ref.actor
            || job.agentId !== ref.agentId || job.projectId !== ref.projectId
            || job.resourceId !== ref.resourceId || job.resourceType !== "runtime-agent"
            || job.organizationId !== ref.organizationId || job.spaceId !== ref.spaceId) return;
          if (await options.agents.supervision?.validateJobRef(ref) !== true || !shouldContinue()) return;
          await options.agents.executeNextJob(workerIdForSlot(workerId, maxConcurrency, slot), leaseMs,
            filters, options.context);
        }));
        const rejected = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
        if (rejected) throw rejected.reason;
      }
    } finally {
      running = false;
    }
  }

  async function runOnce(): Promise<PlatformAgentJobSchedulerRunResult> {
    const startedAt = new Date().toISOString();
    const startedMs = nowMs();
    if (running) {
      skippedTicks += 1;
      return { ok: true, status: "skipped", reason: "already_running", startedAt };
    }
    running = true;
    ticks += 1;
    lastStartedAt = startedAt;
    try {
      const scheduled = await options.agents.enqueueDueHarnessSuiteJobs?.(
        maxJobsPerTick,
        startedAt,
        schedulerProjectFilters,
        {
          workerId,
          leaseMs
        }
      );
      const executions: PlatformAgentJobExecutionResponse[] = [];
      let recentProjectIds = normalizeRecentProjectIds(await fairnessStore.loadRecentProjectIds());
      statusRecentProjectIds = [...recentProjectIds];
      const startedWithRecentProjectIds = [...recentProjectIds];
      const seenProjectIds = new Set<string>(options.filters?.projectId ? [] : recentProjectIds);
      const processedProjectIds: string[] = [];
      let tickExcludedClaimAttempts = 0;
      let tickFallbackClaimAttempts = 0;
      let lastExcludedProjectIds: string[] | undefined;
      const summary: PlatformAgentJobSchedulerDrainSummary = {
        attempted: 0,
        completed: 0,
        failed: 0,
        requeued: 0,
        canceled: 0,
        runtimeContinuations: 0,
        runtimeContinuationDispatches: emptyRuntimeContinuationDispatchSummary(),
        runtimeContinuationWorkItems: emptyRuntimeContinuationWorkItemSummary(),
        runtimeDynamicSubplans: emptyRuntimeDynamicSubplanSummary(),
        idle: false
      };

      while (summary.attempted < maxJobsPerTick) {
        const batchSize = Math.min(maxConcurrency, maxJobsPerTick - summary.attempted);
        const excludedProjectIds = Array.from(seenProjectIds);
        if (excludedProjectIds.length) {
          tickExcludedClaimAttempts += 1;
          excludedClaimAttempts += 1;
          lastExcludedProjectIds = [...excludedProjectIds];
        }
        let batch = await executeBatch(batchSize, excludedProjectIds);
        if (excludedProjectIds.length && batch.every((execution) => execution.status === "idle")) {
          tickFallbackClaimAttempts += 1;
          fallbackClaimAttempts += 1;
          batch = await executeBatch(batchSize, []);
        }
        for (const execution of batch) {
          executions.push(execution);
          summarizeExecution(summary, execution);
          if (execution.job?.projectId) {
            seenProjectIds.add(execution.job.projectId);
            rememberProjectId(recentProjectIds, execution.job.projectId);
            rememberProcessedProjectId(processedProjectIds, execution.job.projectId);
          }
        }
        if (summary.idle) {
          break;
        }
      }
      // An idle worker can finish after another worker has advanced the shared history.
      if (processedProjectIds.length) {
        if (fairnessStore.advanceRecentProjectIds) {
          recentProjectIds = await fairnessStore.advanceRecentProjectIds(recentProjectIds, processedProjectIds);
        } else {
          await fairnessStore.saveRecentProjectIds(recentProjectIds);
        }
      }
      statusRecentProjectIds = [...recentProjectIds];
      lastFairnessTick = {
        startedWithRecentProjectIds,
        finishedWithRecentProjectIds: [...recentProjectIds],
        processedProjectIds,
        excludedClaimAttempts: tickExcludedClaimAttempts,
        fallbackClaimAttempts: tickFallbackClaimAttempts,
        ...(lastExcludedProjectIds ? { lastExcludedProjectIds } : {})
      };

      const finishedAt = new Date().toISOString();
      const performance = platformAgentJobSchedulerPerformance(
        summary,
        Math.max(0, nowMs() - startedMs),
        maxJobsPerTick,
        maxConcurrency
      );
      lastFinishedAt = finishedAt;
      lastSummary = { ...summary };
      lastPerformance = { ...performance };
      lastError = undefined;
      return {
        ok: true,
        status: "completed",
        startedAt,
        finishedAt,
        ...(scheduled ? { scheduled } : {}),
        summary,
        performance,
        executions
      };
    } catch (error) {
      failures += 1;
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[agent-job-scheduler] drain failed: ${lastError}`);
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
    runSupervisedJobs,
    status: () => ({
      running,
      started,
      workerId,
      intervalMs,
      leaseMs,
      maxJobsPerTick,
      maxConcurrency,
      preferRuntimeContinuations,
      preferRuntimeDynamicSubplans,
      ticks,
      skippedTicks,
      failures,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {}),
      ...(lastSummary ? { lastSummary: { ...lastSummary } } : {}),
      ...(lastSummary ? { lastDiagnostics: platformAgentJobSchedulerDiagnostics(lastSummary) } : {}),
      ...(lastPerformance ? { lastPerformance: { ...lastPerformance } } : {}),
      fairness: {
        strategy: "recent_project_window",
        shared: sharedFairnessStore,
        historySize: AGENT_JOB_SCHEDULER_FAIRNESS_HISTORY_SIZE,
        recentProjectIds: [...statusRecentProjectIds],
        recentProjectCount: statusRecentProjectIds.length,
        excludedClaimAttempts,
        fallbackClaimAttempts,
        ...(lastFairnessTick ? { lastTick: lastFairnessTick } : {})
      }
    })
  };

  function rememberProjectId(recentProjectIds: string[], projectId: string): void {
    const normalized = projectId.trim();
    if (!normalized) return;
    const existing = recentProjectIds.indexOf(normalized);
    if (existing >= 0) {
      recentProjectIds.splice(existing, 1);
    }
    recentProjectIds.push(normalized);
    while (recentProjectIds.length > AGENT_JOB_SCHEDULER_FAIRNESS_HISTORY_SIZE) {
      recentProjectIds.shift();
    }
  }

  function rememberProcessedProjectId(processedProjectIds: string[], projectId: string): void {
    const normalized = projectId.trim();
    if (!normalized || processedProjectIds.includes(normalized)) return;
    processedProjectIds.push(normalized);
  }

  async function executeBatch(
    batchSize: number,
    excludeProjectIds: string[]
  ): Promise<PlatformAgentJobExecutionResponse[]> {
    const filters: PlatformAgentJobClaimFilters = {
      ...schedulerProjectFilters,
      ...(preferRuntimeContinuations ? { preferRuntimeContinuations: true } : {}),
      ...(preferRuntimeDynamicSubplans ? { preferRuntimeDynamicSubplans: true } : {}),
      ...(excludeProjectIds.length ? { excludeProjectIds } : {})
    };
    const settled = await Promise.allSettled(
      Array.from({ length: batchSize }, (_value, index) =>
        options.agents.executeNextJob(
          workerIdForSlot(workerId, maxConcurrency, index),
          leaseMs,
          filters,
          options.context
        )
      )
    );
    const rejected = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (rejected) {
      throw rejected.reason;
    }
    return settled.map((result) => (result as PromiseFulfilledResult<PlatformAgentJobExecutionResponse>).value);
  }
}

export function platformAgentJobSchedulerDiagnostics(
  summary: PlatformAgentJobSchedulerDrainSummary
): PlatformAgentJobSchedulerDiagnostics {
  const dynamic = summary.runtimeDynamicSubplans;
  const reasons: string[] = [];
  const dynamicSubplanBacklog = dynamic.queueItems > 0 ||
    dynamic.executableQueueItems > 0 ||
    dynamic.runnableNodes > 0 ||
    dynamic.runningNodes > 0 ||
    dynamic.executableWorkItems > 0;
  if (summary.runtimeContinuations > 0) reasons.push("runtime_continuations");
  if (dynamicSubplanBacklog) reasons.push("runtime_dynamic_subplan_backlog");
  if (dynamic.claimedWorkItems > 0 || dynamic.claimedQueueItems > 0) reasons.push("claimed_dynamic_node_work");
  if (dynamic.expiredRunningQueueItems > 0) reasons.push("expired_dynamic_node_leases");
  if (dynamic.payloadMissingQueueItems > 0) reasons.push("payload_missing_dynamic_nodes");
  if (summary.attempted > 0 && reasons.length === 0) reasons.push("processed_jobs");
  if (summary.idle && summary.attempted === 0 && reasons.length === 0) reasons.push("idle");
  const status = dynamic.expiredRunningQueueItems > 0
    ? "critical"
    : dynamic.payloadMissingQueueItems > 0
    ? "warning"
    : reasons.some((reason) => reason !== "idle")
    ? "active"
    : "idle";
  return {
    status,
    reasons,
    runtimeContinuations: summary.runtimeContinuations,
    dynamicSubplanJobs: dynamic.jobs,
    dynamicSubplanBacklog,
    expiredDynamicNodeLeases: dynamic.expiredRunningQueueItems,
    payloadMissingDynamicNodes: dynamic.payloadMissingQueueItems,
    claimedDynamicNodeWorkItems: dynamic.claimedWorkItems
  };
}

export function platformAgentJobSchedulerPerformance(
  summary: PlatformAgentJobSchedulerDrainSummary,
  durationMs: number,
  maxJobsPerTick: number,
  maxConcurrency: number
): PlatformAgentJobSchedulerPerformance {
  const normalizedDurationMs = Math.max(0, Math.trunc(durationMs));
  const dynamicWorkItems = summary.runtimeDynamicSubplans.claimedWorkItems +
    summary.runtimeDynamicSubplans.standaloneExecutedWorkItems;
  return {
    durationMs: normalizedDurationMs,
    attemptedPerSecond: perSecond(summary.attempted, normalizedDurationMs),
    dynamicNodeWorkItemsPerSecond: perSecond(dynamicWorkItems, normalizedDurationMs),
    maxJobsPerTick,
    maxConcurrency,
    saturatedTick: summary.attempted >= maxJobsPerTick && !summary.idle
  };
}

function summarizeExecution(
  summary: PlatformAgentJobSchedulerDrainSummary,
  execution: PlatformAgentJobExecutionResponse
): void {
  if (execution.status === "idle") {
    summary.idle = true;
    return;
  }
  summary.attempted += 1;
  if (execution.status === "completed") summary.completed += 1;
  if (execution.status === "failed") summary.failed += 1;
  if (execution.status === "requeued") summary.requeued += 1;
  if (execution.status === "canceled") summary.canceled += 1;
  const runtimeContinuation = platformAgentJobRuntimeContinuationExecution(execution.job);
  if (runtimeContinuation.consumed) {
    summary.runtimeContinuations += 1;
    summarizeRuntimeContinuationDispatch(summary.runtimeContinuationDispatches, runtimeContinuation.dispatchKind);
    summarizeRuntimeContinuationWorkItems(
      summary.runtimeContinuationWorkItems,
      runtimeContinuationWorkItems(execution.job?.progress)
    );
  }
  summarizeRuntimeDynamicSubplan(summary.runtimeDynamicSubplans, execution.job);
}

function perSecond(count: number, durationMs: number): number {
  if (count <= 0 || durationMs <= 0) return 0;
  return Math.round((count * 1_000_000) / durationMs) / 1000;
}

function emptyRuntimeContinuationDispatchSummary(): PlatformAgentJobSchedulerRuntimeContinuationDispatchSummary {
  return {
    modelTurn: 0,
    toolBatch: 0,
    toolCall: 0,
    none: 0,
    unknown: 0
  };
}

function emptyRuntimeContinuationWorkItemSummary(): PlatformAgentJobSchedulerRuntimeContinuationWorkItemSummary {
  return {
    modelTurn: 0,
    toolBatch: 0,
    toolCall: 0
  };
}

function emptyRuntimeDynamicSubplanSummary(): PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary {
  return {
    jobs: 0,
    dynamicNodes: 0,
    modelTurnNodes: 0,
    toolBatchNodes: 0,
    toolCallNodes: 0,
    executableCandidates: 0,
    executableWorkItems: 0,
    latestClaims: 0,
    claimedNodes: 0,
    claimedWorkItems: 0,
    claimedModelTurnWorkItems: 0,
    claimedToolBatchWorkItems: 0,
    claimedToolCallWorkItems: 0,
    queueItems: 0,
    executableQueueItems: 0,
    standaloneEligibleQueueItems: 0,
    expiredRunningQueueItems: 0,
    payloadMissingQueueItems: 0,
    standaloneExecutedWorkItems: 0,
    standaloneExecutedToolBatchWorkItems: 0,
    standaloneExecutedToolCallWorkItems: 0,
    claimedQueueItems: 0,
    runnableNodes: 0,
    runningNodes: 0,
    completedNodes: 0,
    failedNodes: 0,
    latestMerges: 0
  };
}

function summarizeRuntimeContinuationDispatch(
  summary: PlatformAgentJobSchedulerRuntimeContinuationDispatchSummary,
  kind: PlatformAgentRuntimeContinuationExecutionDispatchKind | undefined
): void {
  if (kind === "model_turn") {
    summary.modelTurn += 1;
    return;
  }
  if (kind === "tool_batch") {
    summary.toolBatch += 1;
    return;
  }
  if (kind === "tool_call") {
    summary.toolCall += 1;
    return;
  }
  if (kind === "none") {
    summary.none += 1;
    return;
  }
  summary.unknown += 1;
}

function summarizeRuntimeContinuationWorkItems(
  summary: PlatformAgentJobSchedulerRuntimeContinuationWorkItemSummary,
  workItems: PlatformAgentJobRuntimeContinuationWorkItem[]
): void {
  for (const item of workItems) {
    if (item.kind === "model_turn") {
      summary.modelTurn += 1;
    } else if (item.kind === "tool_batch") {
      summary.toolBatch += 1;
    } else if (item.kind === "tool_call") {
      summary.toolCall += 1;
    }
  }
}

function summarizeRuntimeDynamicSubplan(
  summary: PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary,
  job: PlatformAgentJobExecutionResponse["job"]
): void {
  const progress = job?.progress;
  const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(progress);
  if (!snapshot) return;
  const queueItems = job ? platformAgentJobRuntimeDynamicNodeQueueItems(job) : [];
  summary.jobs += 1;
  summary.dynamicNodes += snapshot.dynamicNodeIds.length;
  summary.modelTurnNodes += snapshot.modelTurnNodeIds.length;
  summary.toolBatchNodes += snapshot.toolBatchNodeIds.length;
  summary.toolCallNodes += snapshot.toolCallNodeIds.length;
  if (snapshot.schedulerCandidate?.executable) {
    summary.executableCandidates += 1;
  }
  summary.executableWorkItems += snapshot.schedulerCandidate?.executableWorkItems.length ?? 0;
  if (snapshot.latestClaim) {
    summary.latestClaims += 1;
    summary.claimedNodes += snapshot.latestClaim.nodeIds.length;
    summarizeRuntimeDynamicSubplanClaimWorkItems(summary, snapshot.latestClaim.workItems);
  }
  summary.queueItems += queueItems.length;
  summary.executableQueueItems += queueItems.filter((item) => item.executable).length;
  summary.standaloneEligibleQueueItems += queueItems.filter((item) => item.standaloneExecution.eligible).length;
  summary.expiredRunningQueueItems += queueItems.filter((item) =>
    item.claimed &&
    typeof item.claim?.leaseUntil === "string" &&
    Date.parse(item.claim.leaseUntil) <= Date.now()
  ).length;
  summary.payloadMissingQueueItems += queueItems.filter((item) =>
    item.reason === "requires_model_tool_call_payload"
  ).length;
  summarizeRuntimeDynamicSubplanStandaloneExecutions(summary, progress);
  summary.claimedQueueItems += queueItems.filter((item) => item.claimed).length;
  summary.runnableNodes += snapshot.runnableNodeIds.length;
  summary.runningNodes += snapshot.runningNodeIds.length;
  summary.completedNodes += snapshot.completedNodeIds.length;
  summary.failedNodes += snapshot.failedNodeIds.length;
  if (snapshot.latestMerge) {
    summary.latestMerges += 1;
  }
}

function summarizeRuntimeDynamicSubplanStandaloneExecutions(
  summary: PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary,
  progress: NonNullable<PlatformAgentJobExecutionResponse["job"]>["progress"] | undefined
): void {
  for (const event of progress?.events ?? []) {
    if (event.metadata?.kind !== "standalone_dynamic_subplan_execution") continue;
    const workItems = Array.isArray(event.metadata.workItems)
      ? event.metadata.workItems.filter(isPlatformAgentRuntimeDynamicSubplanWorkItem)
      : [];
    summary.standaloneExecutedWorkItems += workItems.length;
    for (const item of workItems) {
      if (item.kind === "tool_batch") {
        summary.standaloneExecutedToolBatchWorkItems += 1;
      } else if (item.kind === "tool_call") {
        summary.standaloneExecutedToolCallWorkItems += 1;
      }
    }
  }
}

function summarizeRuntimeDynamicSubplanClaimWorkItems(
  summary: PlatformAgentJobSchedulerRuntimeDynamicSubplanSummary,
  workItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[]
): void {
  summary.claimedWorkItems += workItems.length;
  for (const item of workItems) {
    if (item.kind === "model_turn") {
      summary.claimedModelTurnWorkItems += 1;
    } else if (item.kind === "tool_batch") {
      summary.claimedToolBatchWorkItems += 1;
    } else if (item.kind === "tool_call") {
      summary.claimedToolCallWorkItems += 1;
    }
  }
}

function isPlatformAgentRuntimeDynamicSubplanWorkItem(
  value: unknown
): value is PlatformAgentJobRuntimeDynamicSubplanWorkItem {
  if (!isRecord(value)) return false;
  return (value.kind === "model_turn" || value.kind === "tool_batch" || value.kind === "tool_call") &&
    typeof value.nodeId === "string" &&
    value.source === "durable_dynamic_subplan";
}

function runtimeContinuationWorkItems(
  progress: NonNullable<PlatformAgentJobExecutionResponse["job"]>["progress"] | undefined
): PlatformAgentJobRuntimeContinuationWorkItem[] {
  const consumedWorkItems = progress?.contextCompaction?.consumedWorkItems;
  if (Array.isArray(consumedWorkItems)) {
    const items = consumedWorkItems.filter(isPlatformAgentRuntimeContinuationWorkItem);
    if (items.length) return items;
  }
  return latestRuntimeContinuationWorkItems(progress);
}

function latestRuntimeContinuationWorkItems(
  progress: NonNullable<PlatformAgentJobExecutionResponse["job"]>["progress"] | undefined
): PlatformAgentJobRuntimeContinuationWorkItem[] {
  const event = [...(progress?.events ?? [])].reverse().find((candidate) =>
    Array.isArray(candidate.metadata?.workItems)
  );
  const workItems = event?.metadata?.workItems;
  return Array.isArray(workItems)
    ? workItems.filter(isPlatformAgentRuntimeContinuationWorkItem)
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function workerIdForSlot(workerId: string, maxConcurrency: number, slot: number): string {
  return maxConcurrency === 1 ? workerId : `${workerId}:${slot + 1}`;
}

function normalizeRecentProjectIds(projectIds: string[]): string[] {
  const recentProjectIds: string[] = [];
  for (const projectId of projectIds) {
    const normalized = projectId.trim();
    if (!normalized) continue;
    const existing = recentProjectIds.indexOf(normalized);
    if (existing >= 0) {
      recentProjectIds.splice(existing, 1);
    }
    recentProjectIds.push(normalized);
  }
  while (recentProjectIds.length > AGENT_JOB_SCHEDULER_FAIRNESS_HISTORY_SIZE) {
    recentProjectIds.shift();
  }
  return recentProjectIds;
}

function boundedIntervalMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_JOB_SCHEDULER_INTERVAL_MS;
  return Math.max(1000, Math.min(Math.floor(value ?? DEFAULT_AGENT_JOB_SCHEDULER_INTERVAL_MS), 60 * 60 * 1000));
}

function boundedLeaseMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_JOB_SCHEDULER_LEASE_MS;
  return Math.max(5000, Math.min(Math.floor(value ?? DEFAULT_AGENT_JOB_SCHEDULER_LEASE_MS), 60 * 60 * 1000));
}

function boundedMaxJobsPerTick(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_JOB_SCHEDULER_MAX_JOBS_PER_TICK;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_AGENT_JOB_SCHEDULER_MAX_JOBS_PER_TICK), 100));
}

function boundedMaxConcurrency(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_JOB_SCHEDULER_MAX_CONCURRENCY;
  return Math.max(1, Math.min(Math.floor(value ?? DEFAULT_AGENT_JOB_SCHEDULER_MAX_CONCURRENCY), 20));
}

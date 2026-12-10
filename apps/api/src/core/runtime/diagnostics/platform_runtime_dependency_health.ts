import type {
  PlatformRuntimeDependencyHealth,
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyKind,
  PlatformRuntimeDependencyReason,
  PlatformRuntimeDependencyStatus
} from "#shared/runtime";
import { mapWithConcurrency } from "../../limits/platform_concurrency.js";
import type { PlatformRuntimeServices } from "../platform_runtime_services.js";
import {
  platformAgentJobSchedulerConfig,
  platformAgentSupervisionConfig,
  platformAgentSessionCleanupSchedulerConfig,
  platformActionAttachmentCleanupSchedulerConfig,
  platformDataConnectionSyncSchedulerConfig,
  platformLogicMonitorSchedulerConfig,
  platformMarketplaceReconciliationSchedulerConfig,
  platformMaterializationWorkerSchedulerConfig,
  platformNotepadAiJobSchedulerConfig,
  platformPipelineEventReplayGovernanceSchedulerConfig,
  platformPipelineBuildSchedulerConfig,
  platformProjectionSchedulerConfig
} from "../runtime_env.js";

export const PLATFORM_RUNTIME_DEPENDENCY_TIMEOUT_MS_ENV_FLAG = "PLATFORM_RUNTIME_DEPENDENCY_TIMEOUT_MS";
const DEFAULT_DEPENDENCY_TIMEOUT_MS = 2_500;
const MIN_DEPENDENCY_TIMEOUT_MS = 100;
const MAX_DEPENDENCY_TIMEOUT_MS = 30_000;
const MAX_ADDITIONAL_DEPENDENCY_PROBES = 32;
const DEPENDENCY_PROBE_CONCURRENCY = 8;
const BUILT_IN_DEPENDENCY_IDS = new Set([
  "postgresql",
  "redis",
  "milvus",
  "projection-scheduler",
  "materialization-scheduler",
  "data-connection-sync-scheduler",
  "pipeline-build-scheduler",
  "logic-function-monitor-scheduler",
  "agent-job-scheduler",
  "agent-supervision-scheduler",
  "agent-session-cleanup-scheduler",
  "action-attachment-cleanup-scheduler",
  "marketplace-reconciliation-scheduler",
  "notepad-ai-job-scheduler",
  "pipeline-event-replay-governance-scheduler",
  "simulation-pending-recovery-scheduler"
]);

export interface PlatformRuntimeDependencyProbeResult {
  status: PlatformRuntimeDependencyStatus;
  reason?: PlatformRuntimeDependencyReason;
  message?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface PlatformRuntimeDependencyProbe {
  id: string;
  kind: PlatformRuntimeDependencyKind;
  required: boolean;
  run(): Promise<PlatformRuntimeDependencyProbeResult> | PlatformRuntimeDependencyProbeResult;
}

interface SchedulerStatusLike {
  started: boolean;
  running: boolean;
  intervalMs: number;
  ticks: number;
  lastError?: string;
  failures?: number;
  failedTicks?: number;
  limit?: number;
  skippedTicks?: number;
  completedTicks?: number;
  emptyTicks?: number;
  drainedSchedules?: number;
  completedSchedules?: number;
  blockedSchedules?: number;
  startedAt?: string;
  lastStartedAt?: string;
  lastFinishedAt?: string;
}

export interface PlatformRuntimeDependencyHealthOptions {
  timeoutMs?: number;
  now?: () => Date;
  clock?: () => number;
  schedulerEnabled?: Partial<Record<SchedulerDependencyId, boolean>>;
  additionalProbes?: PlatformRuntimeDependencyProbe[];
}

type SchedulerDependencyId =
  | "projection-scheduler"
  | "materialization-scheduler"
  | "data-connection-sync-scheduler"
  | "pipeline-build-scheduler"
  | "logic-function-monitor-scheduler"
  | "agent-job-scheduler"
  | "agent-supervision-scheduler"
  | "agent-session-cleanup-scheduler"
  | "action-attachment-cleanup-scheduler"
  | "marketplace-reconciliation-scheduler"
  | "notepad-ai-job-scheduler"
  | "pipeline-event-replay-governance-scheduler"
  | "simulation-pending-recovery-scheduler";

class DependencyProbeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`probe timed out after ${timeoutMs} ms`);
  }
}

export function platformRuntimeDependencyTimeoutMs(raw = process.env[PLATFORM_RUNTIME_DEPENDENCY_TIMEOUT_MS_ENV_FLAG]): number {
  if (!raw?.trim()) return DEFAULT_DEPENDENCY_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < MIN_DEPENDENCY_TIMEOUT_MS || parsed > MAX_DEPENDENCY_TIMEOUT_MS) {
    throw new Error(
      `${PLATFORM_RUNTIME_DEPENDENCY_TIMEOUT_MS_ENV_FLAG} must be an integer between ${MIN_DEPENDENCY_TIMEOUT_MS} and ${MAX_DEPENDENCY_TIMEOUT_MS}`
    );
  }
  return parsed;
}

export class PlatformRuntimeDependencyHealthService {
  private readonly timeoutMs: number;
  private readonly now: () => Date;
  private readonly clock: () => number;
  private readonly schedulerEnabled: Record<SchedulerDependencyId, boolean>;
  private readonly additionalProbes: PlatformRuntimeDependencyProbe[];

  constructor(
    private readonly services: PlatformRuntimeServices,
    options: PlatformRuntimeDependencyHealthOptions = {}
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DEPENDENCY_TIMEOUT_MS;
    this.now = options.now ?? (() => new Date());
    this.clock = options.clock ?? (() => performance.now());
    this.schedulerEnabled = {
      "projection-scheduler": platformProjectionSchedulerConfig().enabled,
      "materialization-scheduler": platformMaterializationWorkerSchedulerConfig().enabled,
      "data-connection-sync-scheduler": platformDataConnectionSyncSchedulerConfig().enabled,
      "pipeline-build-scheduler": platformPipelineBuildSchedulerConfig().enabled,
      "logic-function-monitor-scheduler": platformLogicMonitorSchedulerConfig().enabled,
      "agent-job-scheduler": platformAgentJobSchedulerConfig().enabled,
      "agent-supervision-scheduler": Boolean(services.agentSupervisionScheduler) && platformAgentSupervisionConfig().enabled,
      "agent-session-cleanup-scheduler": platformAgentSessionCleanupSchedulerConfig().enabled,
      "action-attachment-cleanup-scheduler": platformActionAttachmentCleanupSchedulerConfig().enabled,
      "marketplace-reconciliation-scheduler": platformMarketplaceReconciliationSchedulerConfig().enabled,
      "notepad-ai-job-scheduler": platformNotepadAiJobSchedulerConfig().enabled,
      "pipeline-event-replay-governance-scheduler": platformPipelineEventReplayGovernanceSchedulerConfig().enabled,
      "simulation-pending-recovery-scheduler": services.simulationPendingRecoveryScheduler?.status().enabled === true,
      ...options.schedulerEnabled
    };
    this.additionalProbes = validateAdditionalDependencyProbes(options.additionalProbes ?? []);
  }

  async inspect(): Promise<PlatformRuntimeDependencyHealthResponse> {
    const dependencies = await mapWithConcurrency(
      this.probes(),
      DEPENDENCY_PROBE_CONCURRENCY,
      (probe) => this.runProbe(probe)
    );
    const summary = {
      total: dependencies.length,
      ready: dependencies.filter((item) => item.status === "ready").length,
      degraded: dependencies.filter((item) => item.status === "degraded").length,
      unavailable: dependencies.filter((item) => item.status === "unavailable").length,
      disabled: dependencies.filter((item) => item.status === "disabled").length
    };
    const requiredUnavailable = dependencies.some((item) => item.required && item.status === "unavailable");
    const impaired = dependencies.some((item) => item.status === "degraded" || item.status === "unavailable");
    return {
      ok: true,
      kind: "platform_runtime_dependency_health",
      generatedAt: this.now().toISOString(),
      status: requiredUnavailable ? "unavailable" : impaired ? "degraded" : "healthy",
      timeoutMs: this.timeoutMs,
      summary,
      dependencies
    };
  }

  private probes(): PlatformRuntimeDependencyProbe[] {
    return [
      this.persistenceProbe(),
      this.redisProbe(),
      this.vectorStoreProbe(),
      this.schedulerProbe("projection-scheduler", this.services.projectionScheduler?.status()),
      this.schedulerProbe("materialization-scheduler", this.services.materializationWorkerScheduler?.status()),
      this.schedulerProbe("data-connection-sync-scheduler", this.services.dataConnectionSyncScheduleScheduler?.status()),
      this.schedulerProbe("pipeline-build-scheduler", this.services.pipelineBuildScheduleScheduler?.status()),
      this.schedulerProbe("logic-function-monitor-scheduler", this.services.logicMonitorScheduler?.status()),
      this.schedulerProbe("agent-job-scheduler", this.services.agentJobScheduler?.status()),
      this.schedulerProbe("agent-supervision-scheduler", this.services.agentSupervisionScheduler?.status()),
      this.schedulerProbe("agent-session-cleanup-scheduler", this.services.agentSessionCleanupScheduler?.status()),
      this.schedulerProbe("action-attachment-cleanup-scheduler", this.services.actionAttachmentCleanupScheduler?.status()),
      this.schedulerProbe(
        "marketplace-reconciliation-scheduler",
        marketplaceReconciliationSchedulerStatus(this.services.marketplaceInstallationReconciliationScheduler)
      ),
      this.schedulerProbe("notepad-ai-job-scheduler", this.services.notepadAiJobScheduler?.status()),
      this.schedulerProbe("pipeline-event-replay-governance-scheduler", this.services.pipelineEventReplayGovernanceScheduler?.status()),
      this.schedulerProbe(
        "simulation-pending-recovery-scheduler",
        simulationPendingRecoverySchedulerStatus(this.services.simulationPendingRecoveryScheduler?.status())
      ),
      ...this.additionalProbes
    ];
  }

  private persistenceProbe(): PlatformRuntimeDependencyProbe {
    return {
      id: "postgresql",
      kind: "persistence",
      required: true,
      run: async () => {
        if (!this.services.persistence) {
          return { status: "unavailable", reason: "required_service_not_attached", message: "required persistence service is not attached" };
        }
        const health = await this.services.persistence.ping();
        return {
          status: health.ok ? "ready" : "unavailable",
          ...(health.ok ? {} : { reason: "probe_failed" as const, message: health.status.error ?? "persistence ping failed" }),
          metadata: {
            backend: health.status.backend,
            state: health.status.state,
            enabled: health.status.enabled,
            database: health.status.database ?? null
          }
        };
      }
    };
  }

  private redisProbe(): PlatformRuntimeDependencyProbe {
    return {
      id: "redis",
      kind: "cache",
      required: false,
      run: async () => {
        if (!this.services.redis) return { status: "disabled", reason: "service_not_attached", message: "Redis service is not attached" };
        const status = await this.services.redis.status();
        if (!status.configured) return { status: "disabled", reason: "not_configured", message: "Redis is not configured" };
        return {
          status: status.ok ? "ready" : "unavailable",
          ...(status.ok ? {} : { reason: "probe_failed" as const, message: status.error ?? "Redis ping failed" }),
          metadata: { configured: true, database: status.database ?? null }
        };
      }
    };
  }

  private vectorStoreProbe(): PlatformRuntimeDependencyProbe {
    return {
      id: "milvus",
      kind: "vector_store",
      required: false,
      run: async () => {
        if (!this.services.vectorStore) return { status: "disabled", reason: "service_not_attached", message: "vector store service is not attached" };
        const status = await this.services.vectorStore.status();
        if (!status.store.configured) return { status: "disabled", reason: "not_configured", message: "vector store is not configured" };
        return {
          status: status.store.ready ? "ready" : "unavailable",
          ...(status.store.ready ? {} : { reason: "probe_failed" as const, message: status.store.error ?? "vector store health probe failed" }),
          metadata: { configured: true, mode: status.store.mode }
        };
      }
    };
  }

  private schedulerProbe(id: SchedulerDependencyId, status: SchedulerStatusLike | undefined): PlatformRuntimeDependencyProbe {
    return {
      id,
      kind: "scheduler",
      required: false,
      run: () => {
        if (!this.schedulerEnabled[id]) {
          return { status: "disabled", reason: "scheduler_disabled", message: "scheduler is disabled by configuration" };
        }
        if (!status) return { status: "unavailable", reason: "service_not_attached", message: "enabled scheduler service is not attached" };
        const staleAfterMs = Math.max(status.intervalMs * 3, 30_000);
        const heartbeatAt = schedulerHeartbeatAt(status);
        const heartbeatAgeMs = heartbeatAt
          ? Math.max(0, this.now().getTime() - heartbeatAt.getTime())
          : undefined;
        const stale = status.started && heartbeatAgeMs !== undefined && heartbeatAgeMs > staleAfterMs;
        const ready = status.started && !status.lastError && !stale;
        return {
          status: ready ? "ready" : "degraded",
          ...(!status.started
            ? { reason: "scheduler_not_started" as const, message: "scheduler is not started" }
            : status.lastError
              ? { reason: "probe_failed" as const, message: status.lastError }
              : stale
                ? {
                    reason: "scheduler_stale" as const,
                    message: `scheduler heartbeat is ${heartbeatAgeMs} ms old; expected within ${staleAfterMs} ms`
                  }
                : {}),
          metadata: {
            started: status.started,
            running: status.running,
            intervalMs: status.intervalMs,
            ticks: status.ticks,
            failures: status.failures ?? status.failedTicks ?? 0,
            ...(status.limit !== undefined ? { limit: status.limit } : {}),
            ...(status.skippedTicks !== undefined ? { skippedTicks: status.skippedTicks } : {}),
            ...(status.completedTicks !== undefined ? { completedTicks: status.completedTicks } : {}),
            ...(status.emptyTicks !== undefined ? { emptyTicks: status.emptyTicks } : {}),
            ...(status.drainedSchedules !== undefined ? { drainedSchedules: status.drainedSchedules } : {}),
            ...(status.completedSchedules !== undefined ? { completedSchedules: status.completedSchedules } : {}),
            ...(status.blockedSchedules !== undefined ? { blockedSchedules: status.blockedSchedules } : {}),
            ...(status.startedAt ? { startedAt: status.startedAt } : {}),
            ...(status.lastStartedAt ? { lastStartedAt: status.lastStartedAt } : {}),
            ...(status.lastFinishedAt ? { lastFinishedAt: status.lastFinishedAt } : {}),
            ...(heartbeatAgeMs !== undefined ? { heartbeatAgeMs, staleAfterMs } : {})
          }
        };
      }
    };
  }

  private async runProbe(probe: PlatformRuntimeDependencyProbe): Promise<PlatformRuntimeDependencyHealth> {
    const startedAt = this.clock();
    const checkedAt = this.now().toISOString();
    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => probe.run()),
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = setTimeout(() => reject(new DependencyProbeTimeoutError(this.timeoutMs)), this.timeoutMs);
          timeoutHandle.unref();
        })
      ]);
      return {
        id: probe.id,
        kind: probe.kind,
        required: probe.required,
        checkedAt,
        latencyMs: Math.max(0, Math.round(this.clock() - startedAt)),
        ...result
      };
    } catch (error) {
      return {
        id: probe.id,
        kind: probe.kind,
        required: probe.required,
        status: "unavailable",
        reason: error instanceof DependencyProbeTimeoutError ? "probe_timed_out" : "probe_error",
        checkedAt,
        latencyMs: Math.max(0, Math.round(this.clock() - startedAt)),
        message: safeErrorMessage(error)
      };
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }
}

function validateAdditionalDependencyProbes(
  probes: PlatformRuntimeDependencyProbe[]
): PlatformRuntimeDependencyProbe[] {
  if (probes.length > MAX_ADDITIONAL_DEPENDENCY_PROBES) {
    throw new Error(`runtime dependency health accepts at most ${MAX_ADDITIONAL_DEPENDENCY_PROBES} additional probes`);
  }
  const ids = new Set<string>();
  for (const probe of probes) {
    if (!probe.id.trim()) throw new Error("runtime dependency probe id is required");
    if (BUILT_IN_DEPENDENCY_IDS.has(probe.id) || ids.has(probe.id)) {
      throw new Error(`runtime dependency probe id ${probe.id} is duplicated`);
    }
    ids.add(probe.id);
  }
  return [...probes];
}

function simulationPendingRecoverySchedulerStatus(
  status: ReturnType<NonNullable<PlatformRuntimeServices["simulationPendingRecoveryScheduler"]>["status"]> | undefined
): SchedulerStatusLike | undefined {
  if (!status) return undefined;
  return {
    started: status.state === "started",
    running: status.timer?.inFlight === true,
    intervalMs: status.intervalMs,
    ticks: status.timer?.lastTickStartedAt ? 1 : 0,
    ...(status.timer?.lastError ? { lastError: status.timer.lastError, failures: 1 } : {}),
    ...(status.timer?.startedAt ? { startedAt: status.timer.startedAt } : {}),
    ...(status.timer?.lastTickStartedAt ? { lastStartedAt: status.timer.lastTickStartedAt } : {}),
    ...(status.timer?.lastTickCompletedAt ? { lastFinishedAt: status.timer.lastTickCompletedAt } : {})
  };
}

function marketplaceReconciliationSchedulerStatus(
  scheduler: PlatformRuntimeServices["marketplaceInstallationReconciliationScheduler"]
): SchedulerStatusLike | undefined {
  if (!scheduler) return undefined;
  const status = scheduler.status();
  return {
    ...status,
    started: status.started ?? scheduler.started(),
    running: status.running ?? false
  };
}

function schedulerHeartbeatAt(status: SchedulerStatusLike): Date | undefined {
  for (const candidate of [status.lastFinishedAt, status.lastStartedAt, status.startedAt]) {
    if (!candidate) continue;
    const parsed = new Date(candidate);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return undefined;
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+(?::[^\s/@]*)?@/giu, "$1****@");
}

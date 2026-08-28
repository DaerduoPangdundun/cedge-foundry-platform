import type {
  SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.js";
import type {
  SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";

export const SIMULATION_WORKER_PENDING_RECOVERY_SCHEDULER_STATUS_KIND =
  "simulation_worker_pending_recovery_scheduler_status";

export interface SimulationWorkerPendingRecoverySchedulerProcessLifecycleStatus {
  registeredSignals: string[];
  source: string;
}

export interface SimulationWorkerPendingRecoverySchedulerStatusSection<T> {
  status: "available" | "unavailable";
  value?: T;
}

export interface SimulationWorkerPendingRecoverySchedulerStatusSnapshot {
  generatedAt: string;
  kind: typeof SIMULATION_WORKER_PENDING_RECOVERY_SCHEDULER_STATUS_KIND;
  processLifecycle: SimulationWorkerPendingRecoverySchedulerStatusSection<SimulationWorkerPendingRecoverySchedulerProcessLifecycleStatus>;
  runtimeTimer: SimulationWorkerPendingRecoverySchedulerStatusSection<SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus>;
  shutdownHook: SimulationWorkerPendingRecoverySchedulerStatusSection<SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus>;
  version: 1;
  warnings: string[];
}

export interface BuildSimulationWorkerPendingRecoverySchedulerStatusInput {
  now: () => string;
  processLifecycleStatus?: SimulationWorkerPendingRecoverySchedulerProcessLifecycleStatus;
  runtimeTimerStatus?: () => SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
  shutdownHookStatus?: () => SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus;
}

export function buildSimulationWorkerPendingRecoverySchedulerStatus(
  input: BuildSimulationWorkerPendingRecoverySchedulerStatusInput
): SimulationWorkerPendingRecoverySchedulerStatusSnapshot {
  const warnings: string[] = [];
  return {
    generatedAt: input.now(),
    kind: SIMULATION_WORKER_PENDING_RECOVERY_SCHEDULER_STATUS_KIND,
    processLifecycle: processLifecycleSection(input.processLifecycleStatus, warnings),
    runtimeTimer: providerSection("runtimeTimer", input.runtimeTimerStatus, cloneRuntimeTimerStatus, warnings),
    shutdownHook: providerSection("shutdownHook", input.shutdownHookStatus, cloneShutdownHookStatus, warnings),
    version: 1,
    warnings: [...warnings]
  };
}

function processLifecycleSection(
  status: SimulationWorkerPendingRecoverySchedulerProcessLifecycleStatus | undefined,
  warnings: string[]
): SimulationWorkerPendingRecoverySchedulerStatusSection<SimulationWorkerPendingRecoverySchedulerProcessLifecycleStatus> {
  if (!status) {
    warnings.push("processLifecycle status provider is unavailable");
    return { status: "unavailable" };
  }
  return {
    status: "available",
    value: {
      registeredSignals: [...status.registeredSignals],
      source: status.source
    }
  };
}

function providerSection<T>(
  name: string,
  provider: (() => T) | undefined,
  clone: (value: T) => T,
  warnings: string[]
): SimulationWorkerPendingRecoverySchedulerStatusSection<T> {
  if (!provider) {
    warnings.push(`${name} status provider is unavailable`);
    return { status: "unavailable" };
  }
  try {
    return {
      status: "available",
      value: clone(provider())
    };
  } catch (error) {
    warnings.push(`${name} status provider failed: ${errorMessage(error)}`);
    return { status: "unavailable" };
  }
}

function cloneRuntimeTimerStatus(
  status: SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus {
  return {
    enabled: status.enabled,
    intervalMs: status.intervalMs,
    state: status.state,
    ...(status.timer ? { timer: { ...status.timer } } : {})
  };
}

function cloneShutdownHookStatus(
  status: SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus
): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus {
  return {
    registered: status.registered,
    registeredAt: status.registeredAt,
    ...(status.shutdownAt ? { shutdownAt: status.shutdownAt } : {}),
    runtimeTimer: cloneRuntimeTimerStatus(status.runtimeTimer)
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

import type {
  SimulationWorkerPendingRecoveryRuntimeTimerWiring,
  SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";

export type SimulationWorkerPendingRecoveryShutdownUnregister = () => void;

export interface SimulationWorkerPendingRecoveryHostLifecycle {
  registerShutdownHook(
    callback: () => SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
  ): SimulationWorkerPendingRecoveryShutdownUnregister;
}

export interface RegisterSimulationWorkerPendingRecoveryRuntimeTimerShutdownHookInput {
  hostLifecycle: SimulationWorkerPendingRecoveryHostLifecycle;
  now: () => string;
  runtimeTimer: Pick<SimulationWorkerPendingRecoveryRuntimeTimerWiring, "status" | "stop">;
}

export interface SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus {
  registered: boolean;
  registeredAt: string;
  shutdownAt?: string;
  runtimeTimer: SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
}

export interface SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookHandle {
  registeredAt: string;
  status(): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus;
  unregister(): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus;
}

export function registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook(
  input: RegisterSimulationWorkerPendingRecoveryRuntimeTimerShutdownHookInput
): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookHandle {
  const registeredAt = input.now();
  let registered = true;
  let shutdownAt: string | undefined;
  let latestRuntimeTimerStatus = input.runtimeTimer.status();
  const unregisterHost = input.hostLifecycle.registerShutdownHook(() => {
    if (!registered) return latestRuntimeTimerStatus;
    registered = false;
    shutdownAt = input.now();
    latestRuntimeTimerStatus = input.runtimeTimer.stop(shutdownAt);
    unregisterHost();
    return latestRuntimeTimerStatus;
  });

  function status(): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus {
    return cleanShutdownHookStatus({
      registered,
      registeredAt,
      shutdownAt,
      runtimeTimer: latestRuntimeTimerStatus
    });
  }

  return {
    registeredAt,
    status,
    unregister() {
      if (registered) {
        registered = false;
        unregisterHost();
        latestRuntimeTimerStatus = input.runtimeTimer.status();
      }
      return status();
    }
  };
}

function cleanShutdownHookStatus(
  status: SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus
): SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus {
  return {
    registered: status.registered,
    registeredAt: status.registeredAt,
    ...(status.shutdownAt ? { shutdownAt: status.shutdownAt } : {}),
    runtimeTimer: {
      ...status.runtimeTimer,
      ...(status.runtimeTimer.timer ? { timer: { ...status.runtimeTimer.timer } } : {})
    }
  };
}

import {
  getSimulationWorkerPendingRecoverySchedulerTimerStatus,
  startSimulationWorkerPendingRecoverySchedulerTimer,
  stopSimulationWorkerPendingRecoverySchedulerTimer,
  type RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer,
  type SimulationWorkerPendingRecoverySchedulerTimerDriver,
  type SimulationWorkerPendingRecoverySchedulerTimerHandle,
  type SimulationWorkerPendingRecoverySchedulerTimerStatus
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

export interface SimulationWorkerPendingRecoveryRuntimeTimerWiringInput {
  enabled?: boolean;
  intervalMs: number;
  now: () => string;
  stateBackedRunner: RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer;
  timerDriver: SimulationWorkerPendingRecoverySchedulerTimerDriver;
}

export interface SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus {
  enabled: boolean;
  intervalMs: number;
  state: "disabled" | "started" | "stopped";
  timer?: SimulationWorkerPendingRecoverySchedulerTimerStatus;
}

export interface SimulationWorkerPendingRecoveryRuntimeTimerWiring {
  start(): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
  status(): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
  stop(stoppedAt?: string): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus;
}

export function createSimulationWorkerPendingRecoveryRuntimeTimerWiring(
  input: SimulationWorkerPendingRecoveryRuntimeTimerWiringInput
): SimulationWorkerPendingRecoveryRuntimeTimerWiring {
  const enabled = input.enabled === true;
  let handle: SimulationWorkerPendingRecoverySchedulerTimerHandle | undefined;
  let stopped = false;

  function status(): SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus {
    if (!enabled) {
      return {
        enabled,
        intervalMs: input.intervalMs,
        state: "disabled"
      };
    }
    if (!handle) {
      return {
        enabled,
        intervalMs: input.intervalMs,
        state: stopped ? "stopped" : "disabled"
      };
    }
    return {
      enabled,
      intervalMs: input.intervalMs,
      state: getSimulationWorkerPendingRecoverySchedulerTimerStatus(handle).stoppedAt ? "stopped" : "started",
      timer: getSimulationWorkerPendingRecoverySchedulerTimerStatus(handle)
    };
  }

  return {
    start() {
      if (!enabled) return status();
      if (!handle || getSimulationWorkerPendingRecoverySchedulerTimerStatus(handle).stoppedAt) {
        stopped = false;
        handle = startSimulationWorkerPendingRecoverySchedulerTimer({
          enabled,
          intervalMs: input.intervalMs,
          now: input.now,
          stateBackedRunner: input.stateBackedRunner,
          timer: input.timerDriver
        });
      }
      return status();
    },
    status,
    stop(stoppedAt) {
      stopped = true;
      if (handle) {
        stopSimulationWorkerPendingRecoverySchedulerTimer(handle, stoppedAt);
      }
      return status();
    }
  };
}

export function startSimulationWorkerPendingRecoveryRuntimeTimer(
  input: SimulationWorkerPendingRecoveryRuntimeTimerWiringInput
): SimulationWorkerPendingRecoveryRuntimeTimerWiring {
  const wiring = createSimulationWorkerPendingRecoveryRuntimeTimerWiring(input);
  wiring.start();
  return wiring;
}

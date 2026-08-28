import type {
  SimulationWorkerPendingRecoverySchedulerTimerDriver,
  SimulationWorkerPendingRecoverySchedulerTimerTaskHandle
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

export interface SimulationWorkerPendingRecoverySchedulerNodeTimerHost {
  clearInterval(handle: unknown): void;
  setInterval(task: () => void, intervalMs: number): unknown;
}

export function createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver(
  host: SimulationWorkerPendingRecoverySchedulerNodeTimerHost = defaultNodeTimerHost
): SimulationWorkerPendingRecoverySchedulerTimerDriver {
  return {
    scheduleRepeatingTask(intervalMs, task) {
      const handle = host.setInterval(task, intervalMs);
      return cancellableNodeTimerTask(host, handle);
    }
  };
}

const defaultNodeTimerHost: SimulationWorkerPendingRecoverySchedulerNodeTimerHost = {
  clearInterval(handle) {
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>);
  },
  setInterval(task, intervalMs) {
    return globalThis.setInterval(task, intervalMs);
  }
};

function cancellableNodeTimerTask(
  host: SimulationWorkerPendingRecoverySchedulerNodeTimerHost,
  handle: unknown
): SimulationWorkerPendingRecoverySchedulerTimerTaskHandle {
  let cancelled = false;
  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      host.clearInterval(handle);
    }
  };
}

import type {
  SimulationWorkerPendingRecoveryHostLifecycle,
  SimulationWorkerPendingRecoveryShutdownUnregister
} from "./simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.js";

export const DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_PROCESS_SIGNALS = [
  "SIGTERM",
  "SIGINT"
] as const;

export type SimulationWorkerPendingRecoveryProcessSignal =
  typeof DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_PROCESS_SIGNALS[number] | string;

export interface SimulationWorkerPendingRecoveryProcessLike {
  off(signal: SimulationWorkerPendingRecoveryProcessSignal, listener: () => void): void;
  on(signal: SimulationWorkerPendingRecoveryProcessSignal, listener: () => void): void;
}

export interface CreateSimulationWorkerPendingRecoveryProcessSignalLifecycleInput {
  processLike: SimulationWorkerPendingRecoveryProcessLike;
  signals?: SimulationWorkerPendingRecoveryProcessSignal[];
}

export function createSimulationWorkerPendingRecoveryProcessSignalLifecycle(
  input: CreateSimulationWorkerPendingRecoveryProcessSignalLifecycleInput
): SimulationWorkerPendingRecoveryHostLifecycle {
  const signals = uniqueSignals(input.signals ?? [...DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_PROCESS_SIGNALS]);
  return {
    registerShutdownHook(callback) {
      let registered = true;
      const listener = () => {
        if (!registered) return;
        registered = false;
        unregisterListeners();
        callback();
      };

      function unregisterListeners(): void {
        for (const signal of signals) {
          input.processLike.off(signal, listener);
        }
      }

      for (const signal of signals) {
        input.processLike.on(signal, listener);
      }

      const unregister: SimulationWorkerPendingRecoveryShutdownUnregister = () => {
        if (!registered) return;
        registered = false;
        unregisterListeners();
      };
      return unregister;
    }
  };
}

function uniqueSignals(
  signals: SimulationWorkerPendingRecoveryProcessSignal[]
): SimulationWorkerPendingRecoveryProcessSignal[] {
  return [...new Set(signals)];
}

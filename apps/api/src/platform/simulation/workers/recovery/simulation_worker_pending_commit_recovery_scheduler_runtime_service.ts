import type {
  SimulationWorkerPendingRecoveryRuntimeTimerConfig
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_config.js";
import {
  createSimulationWorkerPendingRecoveryRuntimeTimerWiring,
  type SimulationWorkerPendingRecoveryRuntimeTimerWiring
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.js";
import type {
  RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer,
  SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

export interface CreateSimulationWorkerPendingRecoverySchedulerRuntimeServiceInput {
  config: SimulationWorkerPendingRecoveryRuntimeTimerConfig;
  now: () => string;
  stateBackedRunner: RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer;
  timerDriver: SimulationWorkerPendingRecoverySchedulerTimerDriver;
}

export type SimulationWorkerPendingRecoverySchedulerRuntimeService =
  SimulationWorkerPendingRecoveryRuntimeTimerWiring;

export function createSimulationWorkerPendingRecoverySchedulerRuntimeService(
  input: CreateSimulationWorkerPendingRecoverySchedulerRuntimeServiceInput
): SimulationWorkerPendingRecoverySchedulerRuntimeService {
  return createSimulationWorkerPendingRecoveryRuntimeTimerWiring({
    enabled: input.config.enabled,
    intervalMs: input.config.intervalMs,
    now: input.now,
    stateBackedRunner: input.stateBackedRunner,
    timerDriver: input.timerDriver
  });
}

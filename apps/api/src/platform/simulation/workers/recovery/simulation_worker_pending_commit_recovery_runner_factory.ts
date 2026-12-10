import type {
  RunSimulationWorkerPendingRecoveryCycleInput
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import type {
  SimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.js";
import type {
  SimulationWorkerPendingRecoveryCycleRunner
} from "./simulation_worker_pending_commit_recovery_scheduler_runner.js";
import {
  runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce
} from "./simulation_worker_pending_commit_recovery_scheduler_state_runner.js";
import type {
  SimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";
import type {
  RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";

export type SimulationWorkerPendingRecoveryCycleDependencies =
  Omit<RunSimulationWorkerPendingRecoveryCycleInput, "now">;

export interface CreateSimulationWorkerPendingRecoveryStateBackedRunnerInput {
  cycle: SimulationWorkerPendingRecoveryCycleDependencies;
  enabled: boolean;
  failureObservability?: SimulationWorkerPendingRecoverySchedulerFailureEventSink;
  intervalMs: number;
  runner?: SimulationWorkerPendingRecoveryCycleRunner;
  stateStore: SimulationWorkerPendingRecoverySchedulerStateStore;
}

export function createSimulationWorkerPendingRecoveryStateBackedRunner(
  input: CreateSimulationWorkerPendingRecoveryStateBackedRunnerInput
): RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer {
  return ({ now }) => runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
    cycle: {
      ...input.cycle,
      now
    },
    enabled: input.enabled,
    ...(input.failureObservability ? { failureObservability: input.failureObservability } : {}),
    intervalMs: input.intervalMs,
    now,
    ...(input.runner ? { runner: input.runner } : {}),
    stateStore: input.stateStore
  });
}

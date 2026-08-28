import type {
  SimulationWorkerPendingRecoverySchedulerState
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";

export interface SimulationWorkerPendingRecoverySchedulerFailureEvent {
  error: string;
  kind: "simulation.pending_recovery.scheduler_failure";
  occurredAt: string;
  reason: "cycle_failed";
  schemaVersion: 1;
  state: SimulationWorkerPendingRecoverySchedulerState;
}

export interface BuildSimulationWorkerPendingRecoverySchedulerFailureEventInput {
  error: string;
  occurredAt: string;
  state: SimulationWorkerPendingRecoverySchedulerState;
}

export function buildSimulationWorkerPendingRecoverySchedulerFailureEvent(
  input: BuildSimulationWorkerPendingRecoverySchedulerFailureEventInput
): SimulationWorkerPendingRecoverySchedulerFailureEvent {
  return {
    error: input.error,
    kind: "simulation.pending_recovery.scheduler_failure",
    occurredAt: input.occurredAt,
    reason: "cycle_failed",
    schemaVersion: 1,
    state: clone(input.state)
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

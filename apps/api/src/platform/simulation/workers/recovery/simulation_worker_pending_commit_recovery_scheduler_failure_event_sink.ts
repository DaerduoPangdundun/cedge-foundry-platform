import type {
  SimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";

export interface SimulationWorkerPendingRecoverySchedulerFailureEventSink {
  recordPendingRecoverySchedulerFailureEvent(
    event: SimulationWorkerPendingRecoverySchedulerFailureEvent
  ): Promise<void>;
}

export interface RecordSimulationWorkerPendingRecoverySchedulerFailureEventInput {
  event: SimulationWorkerPendingRecoverySchedulerFailureEvent;
  sink: SimulationWorkerPendingRecoverySchedulerFailureEventSink;
}

export async function recordSimulationWorkerPendingRecoverySchedulerFailureEvent(
  input: RecordSimulationWorkerPendingRecoverySchedulerFailureEventInput
): Promise<SimulationWorkerPendingRecoverySchedulerFailureEvent> {
  await input.sink.recordPendingRecoverySchedulerFailureEvent(input.event);
  return input.event;
}

import type {
  SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";

export interface SimulationWorkerPendingRecoveryCycleEventSink {
  recordPendingRecoveryCycleEvent(event: SimulationWorkerPendingRecoveryCycleEvent): Promise<void>;
}

export interface RecordSimulationWorkerPendingRecoveryCycleEventInput {
  event: SimulationWorkerPendingRecoveryCycleEvent;
  sink: SimulationWorkerPendingRecoveryCycleEventSink;
}

export async function recordSimulationWorkerPendingRecoveryCycleEvent(
  input: RecordSimulationWorkerPendingRecoveryCycleEventInput
): Promise<SimulationWorkerPendingRecoveryCycleEvent> {
  await input.sink.recordPendingRecoveryCycleEvent(input.event);
  return input.event;
}

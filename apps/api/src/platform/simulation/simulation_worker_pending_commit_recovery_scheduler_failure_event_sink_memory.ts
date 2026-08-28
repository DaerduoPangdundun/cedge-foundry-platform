import type {
  SimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";
import type {
  SimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.js";

export interface MemorySimulationWorkerPendingRecoverySchedulerFailureEventSink
  extends SimulationWorkerPendingRecoverySchedulerFailureEventSink {
  clearEvents(): Promise<void>;
  listEvents(): Promise<SimulationWorkerPendingRecoverySchedulerFailureEvent[]>;
}

export function createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink(
  initial: SimulationWorkerPendingRecoverySchedulerFailureEvent[] = []
): MemorySimulationWorkerPendingRecoverySchedulerFailureEventSink {
  const events = initial.map((event) => clone(event));
  return {
    async clearEvents() {
      events.length = 0;
    },
    async listEvents() {
      return events.map((event) => clone(event));
    },
    async recordPendingRecoverySchedulerFailureEvent(event) {
      events.push(clone(event));
    }
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

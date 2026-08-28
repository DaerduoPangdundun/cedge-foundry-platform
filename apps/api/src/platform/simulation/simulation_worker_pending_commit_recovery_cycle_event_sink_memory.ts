import type {
  SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import type {
  SimulationWorkerPendingRecoveryCycleEventSink
} from "./simulation_worker_pending_commit_recovery_cycle_event_sink.js";

export interface MemorySimulationWorkerPendingRecoveryCycleEventSink
  extends SimulationWorkerPendingRecoveryCycleEventSink {
  clearEvents(): Promise<void>;
  listEvents(): Promise<SimulationWorkerPendingRecoveryCycleEvent[]>;
}

export function createMemorySimulationWorkerPendingRecoveryCycleEventSink(
  initial: SimulationWorkerPendingRecoveryCycleEvent[] = []
): MemorySimulationWorkerPendingRecoveryCycleEventSink {
  const events = initial.map((event) => clone(event));
  return {
    async clearEvents() {
      events.length = 0;
    },
    async listEvents() {
      return events.map((event) => clone(event));
    },
    async recordPendingRecoveryCycleEvent(event) {
      events.push(clone(event));
    }
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

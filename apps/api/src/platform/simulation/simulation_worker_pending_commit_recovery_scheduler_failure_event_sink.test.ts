import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoverySchedulerFailureEvent,
  type SimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";
import {
  recordSimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.js";

describe("simulation worker pending recovery scheduler failure event sink", () => {
  it("records failure event through injected sink", async () => {
    const recorded: SimulationWorkerPendingRecoverySchedulerFailureEvent[] = [];
    const event = eventFixture();

    await recordSimulationWorkerPendingRecoverySchedulerFailureEvent({
      event,
      sink: {
        async recordPendingRecoverySchedulerFailureEvent(eventToRecord) {
          recorded.push(eventToRecord);
        }
      }
    });

    assert.deepEqual(recorded, [event]);
  });

  it("returns the same event after recording", async () => {
    const event = eventFixture();
    const recorded = await recordSimulationWorkerPendingRecoverySchedulerFailureEvent({
      event,
      sink: {
        async recordPendingRecoverySchedulerFailureEvent() {}
      }
    });

    assert.equal(recorded, event);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function eventFixture(): SimulationWorkerPendingRecoverySchedulerFailureEvent {
  return buildSimulationWorkerPendingRecoverySchedulerFailureEvent({
    error: "cycle failed",
    occurredAt: T0,
    state: {
      inProgress: false,
      lastError: "cycle failed",
      updatedAt: T0
    }
  });
}

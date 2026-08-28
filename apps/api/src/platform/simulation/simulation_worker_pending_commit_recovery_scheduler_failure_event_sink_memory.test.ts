import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoverySchedulerFailureEvent,
  type SimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";
import {
  createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.js";

describe("memory simulation worker pending recovery scheduler failure event sink", () => {
  it("records events in order", async () => {
    const sink = createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink();
    await sink.recordPendingRecoverySchedulerFailureEvent(eventFixture({ error: "first" }));
    await sink.recordPendingRecoverySchedulerFailureEvent(eventFixture({ error: "second" }));

    const events = await sink.listEvents();
    assert.deepEqual(events.map((event) => event.error), ["first", "second"]);
  });

  it("returns defensive copies from listEvents", async () => {
    const sink = createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink([
      eventFixture({ error: "cycle failed" })
    ]);
    const events = await sink.listEvents();
    events[0].error = "mutated";
    events[0].state.lastError = "mutated";

    const reloaded = await sink.listEvents();
    assert.equal(reloaded[0].error, "cycle failed");
    assert.equal(reloaded[0].state.lastError, "cycle failed");
  });

  it("stores defensive copies of recorded events", async () => {
    const sink = createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink();
    const event = eventFixture({ error: "cycle failed" });
    await sink.recordPendingRecoverySchedulerFailureEvent(event);
    event.error = "mutated";
    event.state.lastError = "mutated";

    const events = await sink.listEvents();
    assert.equal(events[0].error, "cycle failed");
    assert.equal(events[0].state.lastError, "cycle failed");
  });

  it("clears stored events", async () => {
    const sink = createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink([
      eventFixture({ error: "cycle failed" })
    ]);
    await sink.clearEvents();

    assert.deepEqual(await sink.listEvents(), []);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function eventFixture(
  patch: Partial<SimulationWorkerPendingRecoverySchedulerFailureEvent> = {}
): SimulationWorkerPendingRecoverySchedulerFailureEvent {
  return {
    ...buildSimulationWorkerPendingRecoverySchedulerFailureEvent({
      error: "cycle failed",
      occurredAt: T0,
      state: {
        inProgress: false,
        lastError: "cycle failed",
        updatedAt: T0
      }
    }),
    ...patch
  };
}

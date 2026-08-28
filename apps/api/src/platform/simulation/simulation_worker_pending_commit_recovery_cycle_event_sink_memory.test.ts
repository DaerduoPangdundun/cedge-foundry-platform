import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent,
  type SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  createMemorySimulationWorkerPendingRecoveryCycleEventSink
} from "./simulation_worker_pending_commit_recovery_cycle_event_sink_memory.js";
import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";

describe("memory simulation worker pending recovery cycle event sink", () => {
  it("records events in order", async () => {
    const sink = createMemorySimulationWorkerPendingRecoveryCycleEventSink();
    await sink.recordPendingRecoveryCycleEvent(eventFixture({ cycleId: "cycle-one" }));
    await sink.recordPendingRecoveryCycleEvent(eventFixture({ cycleId: "cycle-two" }));

    const events = await sink.listEvents();
    assert.deepEqual(events.map((event) => event.cycleId), ["cycle-one", "cycle-two"]);
  });

  it("returns defensive copies from listEvents", async () => {
    const sink = createMemorySimulationWorkerPendingRecoveryCycleEventSink([
      eventFixture({ cycleId: "cycle-one" })
    ]);
    const events = await sink.listEvents();
    events[0].reasons.push("mutated");
    events[0].summary.dueCount = 99;

    const reloaded = await sink.listEvents();
    assert.deepEqual(reloaded[0].reasons, []);
    assert.equal(reloaded[0].summary.dueCount, 0);
  });

  it("stores defensive copies of recorded events", async () => {
    const sink = createMemorySimulationWorkerPendingRecoveryCycleEventSink();
    const event = eventFixture({ cycleId: "cycle-one" });
    await sink.recordPendingRecoveryCycleEvent(event);
    event.reasons.push("mutated");
    event.summary.dueCount = 99;

    const events = await sink.listEvents();
    assert.deepEqual(events[0].reasons, []);
    assert.equal(events[0].summary.dueCount, 0);
  });

  it("clears stored events", async () => {
    const sink = createMemorySimulationWorkerPendingRecoveryCycleEventSink([
      eventFixture({ cycleId: "cycle-one" })
    ]);
    await sink.clearEvents();

    assert.deepEqual(await sink.listEvents(), []);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function eventFixture(
  patch: Partial<SimulationWorkerPendingRecoveryCycleEvent> = {}
): SimulationWorkerPendingRecoveryCycleEvent {
  return {
    ...buildSimulationWorkerPendingRecoveryCycleEvent({
      occurredAt: T0,
      summary: summaryFixture()
    }),
    ...patch
  };
}

function summaryFixture(): SimulationWorkerPendingRecoveryCycleSummary {
  return {
    diagnosticCount: 0,
    diagnosticSeverityCounts: { error: 0, info: 0, warning: 0 },
    dueCount: 0,
    executedCount: 0,
    executionSkippedByLimit: 0,
    plannedCount: 0,
    plannedWorkCount: 0,
    planSkippedByLimit: 0,
    reloadReadyCount: 0,
    reloadSkippedCount: 0,
    retryApplicationCounts: {
      applied: 0,
      deadLetter: 0,
      noRetry: 0,
      retryLater: 0,
      skipped: 0
    },
    terminalRetryStateCounts: {
      completed: 0,
      deadLetter: 0,
      retryWait: 0,
      skipped: 0
    }
  };
}

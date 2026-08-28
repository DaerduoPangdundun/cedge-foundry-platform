import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent,
  type SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  recordSimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event_sink.js";
import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";

describe("simulation worker pending recovery cycle event sink", () => {
  it("records cycle event through injected sink", async () => {
    const recorded: SimulationWorkerPendingRecoveryCycleEvent[] = [];
    const event = eventFixture();

    await recordSimulationWorkerPendingRecoveryCycleEvent({
      event,
      sink: {
        async recordPendingRecoveryCycleEvent(eventToRecord) {
          recorded.push(eventToRecord);
        }
      }
    });

    assert.deepEqual(recorded, [event]);
  });

  it("returns the same event after recording", async () => {
    const event = eventFixture();
    const recorded = await recordSimulationWorkerPendingRecoveryCycleEvent({
      event,
      sink: {
        async recordPendingRecoveryCycleEvent() {
          // Intentionally empty; this sink only proves the boundary call.
        }
      }
    });

    assert.equal(recorded, event);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function eventFixture(): SimulationWorkerPendingRecoveryCycleEvent {
  return buildSimulationWorkerPendingRecoveryCycleEvent({
    occurredAt: T0,
    summary: summaryFixture()
  });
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

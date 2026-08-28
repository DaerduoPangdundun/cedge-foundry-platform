import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";

describe("simulation worker pending recovery scheduler failure event", () => {
  it("wraps failed scheduler state in a stable event", () => {
    const event = buildSimulationWorkerPendingRecoverySchedulerFailureEvent({
      error: "cycle failed",
      occurredAt: T0,
      state: {
        inProgress: false,
        lastCompletedAt: T0,
        lastError: "cycle failed",
        lastStartedAt: T0,
        updatedAt: T0
      }
    });

    assert.deepEqual(event, {
      error: "cycle failed",
      kind: "simulation.pending_recovery.scheduler_failure",
      occurredAt: T0,
      reason: "cycle_failed",
      schemaVersion: 1,
      state: {
        inProgress: false,
        lastCompletedAt: T0,
        lastError: "cycle failed",
        lastStartedAt: T0,
        updatedAt: T0
      }
    });
  });

  it("returns a defensive state copy", () => {
    const state = {
      inProgress: false,
      lastError: "cycle failed",
      updatedAt: T0
    };
    const event = buildSimulationWorkerPendingRecoverySchedulerFailureEvent({
      error: "cycle failed",
      occurredAt: T0,
      state
    });
    state.lastError = "mutated";

    assert.equal(event.state.lastError, "cycle failed");
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

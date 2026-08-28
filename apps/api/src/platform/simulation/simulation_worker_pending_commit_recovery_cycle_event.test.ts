import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";

describe("simulation worker pending recovery cycle event", () => {
  it("builds idle event for empty cycle summary", () => {
    const event = buildSimulationWorkerPendingRecoveryCycleEvent({
      occurredAt: T0,
      summary: summaryFixture()
    });

    assert.equal(event.kind, "simulation.pending_recovery.cycle");
    assert.equal(event.schemaVersion, 1);
    assert.equal(event.occurredAt, T0);
    assert.equal(event.status, "idle");
    assert.deepEqual(event.reasons, []);
  });

  it("builds completed event for clean completed summary", () => {
    const summary = summaryFixture({
      dueCount: 1,
      executedCount: 1,
      plannedCount: 1,
      plannedWorkCount: 1,
      reloadReadyCount: 1,
      retryApplicationCounts: {
        ...summaryFixture().retryApplicationCounts,
        applied: 1,
        noRetry: 1
      },
      terminalRetryStateCounts: {
        ...summaryFixture().terminalRetryStateCounts,
        completed: 1
      }
    });
    const event = buildSimulationWorkerPendingRecoveryCycleEvent({
      cycleId: "cycle-one",
      occurredAt: T0,
      summary
    });

    assert.equal(event.cycleId, "cycle-one");
    assert.equal(event.status, "completed");
    assert.deepEqual(event.reasons, []);
    assert.equal(event.summary, summary);
  });

  it("builds warning event for warnings, retries, skips, or limits", () => {
    const event = buildSimulationWorkerPendingRecoveryCycleEvent({
      occurredAt: T0,
      summary: summaryFixture({
        diagnosticCount: 1,
        diagnosticSeverityCounts: { error: 0, info: 0, warning: 1 },
        dueCount: 2,
        executionSkippedByLimit: 1,
        planSkippedByLimit: 1,
        reloadSkippedCount: 1,
        retryApplicationCounts: {
          ...summaryFixture().retryApplicationCounts,
          retryLater: 1,
          skipped: 1
        }
      })
    });

    assert.equal(event.status, "warning");
    assert.deepEqual(event.reasons, [
      "diagnostic_warning",
      "retry_later",
      "retry_application_skipped",
      "reload_skipped",
      "plan_skipped_by_limit",
      "execution_skipped_by_limit"
    ]);
  });

  it("builds error event for errors or dead letters", () => {
    const event = buildSimulationWorkerPendingRecoveryCycleEvent({
      occurredAt: T0,
      summary: summaryFixture({
        diagnosticCount: 1,
        diagnosticSeverityCounts: { error: 1, info: 0, warning: 0 },
        dueCount: 1,
        retryApplicationCounts: {
          ...summaryFixture().retryApplicationCounts,
          deadLetter: 1
        },
        terminalRetryStateCounts: {
          ...summaryFixture().terminalRetryStateCounts,
          deadLetter: 1
        }
      })
    });

    assert.equal(event.status, "error");
    assert.deepEqual(event.reasons, ["diagnostic_error", "retry_dead_letter"]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function summaryFixture(
  patch: Partial<SimulationWorkerPendingRecoveryCycleSummary> = {}
): SimulationWorkerPendingRecoveryCycleSummary {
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
    },
    ...patch
  };
}

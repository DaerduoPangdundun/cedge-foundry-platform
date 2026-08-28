import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  RunSimulationWorkerPendingRecoveryCycleInput,
  SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import {
  DEFAULT_SIMULATION_LIMITS
} from "./simulation_limits.js";
import {
  runSimulationWorkerPendingRecoverySchedulerOnce
} from "./simulation_worker_pending_commit_recovery_scheduler_runner.js";
import type {
  SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";

describe("simulation worker pending recovery one-shot scheduler runner", () => {
  it("skips disabled scheduler ticks without invoking the cycle runner", async () => {
    let calls = 0;
    const outcome = await runSimulationWorkerPendingRecoverySchedulerOnce({
      cycle: cycleInputFixture(),
      runner: async () => {
        calls += 1;
        return cycleOutcomeFixture();
      },
      scheduler: {
        enabled: false,
        intervalMs: 1000,
        now: T0
      }
    });

    assert.equal(calls, 0);
    assert.deepEqual(outcome, {
      decision: { kind: "disabled" },
      kind: "skipped"
    });
  });

  it("skips wait decisions without invoking the cycle runner", async () => {
    let calls = 0;
    const outcome = await runSimulationWorkerPendingRecoverySchedulerOnce({
      cycle: cycleInputFixture(),
      runner: async () => {
        calls += 1;
        return cycleOutcomeFixture();
      },
      scheduler: {
        enabled: true,
        intervalMs: 5000,
        lastCompletedAt: T0,
        now: "2026-06-25T00:00:02.000Z"
      }
    });

    assert.equal(calls, 0);
    assert.deepEqual(outcome, {
      decision: {
        kind: "wait",
        nextRunAt: "2026-06-25T00:00:05.000Z",
        remainingMs: 3000
      },
      kind: "skipped"
    });
  });

  it("runs one recovery cycle when the planner returns run_once", async () => {
    const calls: RunSimulationWorkerPendingRecoveryCycleInput[] = [];
    const outcome = await runSimulationWorkerPendingRecoverySchedulerOnce({
      cycle: cycleInputFixture({ now: "2026-06-24T00:00:00.000Z" }),
      runner: async (input) => {
        calls.push(input);
        return cycleOutcomeFixture();
      },
      scheduler: {
        enabled: true,
        intervalMs: 1000,
        now: T0
      }
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].now, T0);
    assert.equal(outcome.kind, "ran");
    assert.deepEqual(outcome.decision, {
      kind: "run_once",
      reason: "never_run"
    });
    assert.deepEqual(outcome.state, {
      lastCompletedAt: T0,
      lastStartedAt: T0
    });
  });

  it("runs when a nonpositive interval requests a manual one-shot pass", async () => {
    let calls = 0;
    const outcome = await runSimulationWorkerPendingRecoverySchedulerOnce({
      cycle: cycleInputFixture(),
      runner: async () => {
        calls += 1;
        return cycleOutcomeFixture();
      },
      scheduler: {
        enabled: true,
        intervalMs: 0,
        lastCompletedAt: T0,
        now: T0
      }
    });

    assert.equal(calls, 1);
    assert.equal(outcome.kind, "ran");
    assert.deepEqual(outcome.decision, {
      kind: "run_once",
      reason: "manual_interval"
    });
  });

  it("propagates cycle runner failures without returning a completed state update", async () => {
    await assert.rejects(
      () => runSimulationWorkerPendingRecoverySchedulerOnce({
        cycle: cycleInputFixture(),
        runner: async () => {
          throw new Error("cycle failed");
        },
        scheduler: {
          enabled: true,
          intervalMs: 1000,
          now: T0
        }
      }),
      /cycle failed/
    );
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function cycleInputFixture(
  patch: Partial<RunSimulationWorkerPendingRecoveryCycleInput> = {}
): RunSimulationWorkerPendingRecoveryCycleInput {
  return {
    baseDelayMs: 1000,
    diagnostics: {
      async recordPendingRecoveryDiagnostics() {}
    },
    dueLimit: 10,
    executeLimit: 10,
    maxAttempts: 3,
    now: T0,
    planLimit: 10,
    recovery: {
      committedAt: T0,
      completedAt: T0,
      limits: DEFAULT_SIMULATION_LIMITS,
      simTime: T0,
      startedAt: T0,
      stores: {
        ledger: {
          async hasState() {
            return false;
          },
          async ledgerCounts() {
            return {
              events: 0,
              intents: 0,
              metrics: 0,
              states: 0,
              ticks: 0
            };
          },
          async commitTick() {
            throw new Error("commitTick should not run in injected scheduler runner tests");
          }
        },
        results: {
          async markResultCommitted() {
            throw new Error("markResultCommitted should not run in injected scheduler runner tests");
          }
        }
      },
      tickId: "tick-one"
    },
    retryStates: {
      async getRetryState() {
        return undefined;
      },
      async listDueRetryStates() {
        return [];
      },
      async putRetryState(state) {
        return state;
      }
    },
    reloadStores: {
      results: {
        async getResult() {
          return null;
        }
      },
      runs: {
        async getRun() {
          return null;
        }
      }
    },
    sources: [],
    ...patch
  };
}

function cycleOutcomeFixture(): SimulationWorkerPendingRecoveryCycleOutcome {
  const summary = summaryFixture();
  return {
    diagnostics: [],
    dueRetryStates: [],
    event: eventFixture(summary),
    execution: {
      executedCount: 0,
      maxConcurrency: 0,
      outcomes: [],
      plannedCount: 0,
      skippedByLimit: 0
    },
    planner: {
      plannedCount: 0,
      reloadSkips: [],
      skippedByLimit: 0,
      workItems: []
    },
    reloadOutcomes: [],
    retryApplications: [],
    summary
  };
}

function eventFixture(summary: SimulationWorkerPendingRecoveryCycleSummary): SimulationWorkerPendingRecoveryCycleEvent {
  return {
    kind: "simulation.pending_recovery.cycle",
    occurredAt: T0,
    reasons: [],
    schemaVersion: 1,
    status: "idle",
    summary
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

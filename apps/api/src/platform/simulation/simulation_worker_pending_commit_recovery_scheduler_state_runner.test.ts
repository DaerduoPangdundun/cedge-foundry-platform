import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  RunSimulationWorkerPendingRecoveryCycleInput,
  SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import type {
  SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";
import {
  runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce
} from "./simulation_worker_pending_commit_recovery_scheduler_state_runner.js";
import {
  createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.js";
import type {
  SimulationWorkerPendingRecoverySchedulerState,
  SimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";
import {
  DEFAULT_SIMULATION_LIMITS
} from "./simulation_limits.js";

describe("simulation worker pending recovery state-backed scheduler runner", () => {
  it("skips disabled scheduler ticks without writing state", async () => {
    const store = recordingStateStore();
    const outcome = await runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
      cycle: cycleInputFixture(),
      enabled: false,
      intervalMs: 1000,
      now: T0,
      runner: async () => cycleOutcomeFixture(),
      stateStore: store
    });

    assert.deepEqual(outcome, {
      decision: { kind: "disabled" },
      kind: "skipped"
    });
    assert.deepEqual(store.writes, []);
  });

  it("uses stored in-progress state to skip as already running", async () => {
    const store = recordingStateStore(stateFixture({
      inProgress: true,
      lastStartedAt: T0
    }));
    const outcome = await runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
      cycle: cycleInputFixture(),
      enabled: true,
      intervalMs: 1000,
      now: T1,
      runner: async () => cycleOutcomeFixture(),
      stateStore: store
    });

    assert.deepEqual(outcome, {
      decision: {
        kind: "already_running",
        startedAt: T0
      },
      kind: "skipped",
      state: stateFixture({
        inProgress: true,
        lastStartedAt: T0
      })
    });
    assert.deepEqual(store.writes, []);
  });

  it("uses stored completion time to skip recent runs as wait", async () => {
    const store = recordingStateStore(stateFixture({
      lastCompletedAt: T0
    }));
    const outcome = await runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
      cycle: cycleInputFixture(),
      enabled: true,
      intervalMs: 5000,
      now: T1,
      runner: async () => cycleOutcomeFixture(),
      stateStore: store
    });

    assert.equal(outcome.kind, "skipped");
    assert.deepEqual(outcome.decision, {
      kind: "wait",
      nextRunAt: "2026-06-25T00:00:05.000Z",
      remainingMs: 4000
    });
    assert.deepEqual(store.writes, []);
  });

  it("writes started before cycle and completed after success", async () => {
    const store = recordingStateStore();
    const calls: string[] = [];
    const outcome = await runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
      cycle: cycleInputFixture({ now: "2026-06-24T00:00:00.000Z" }),
      enabled: true,
      intervalMs: 1000,
      now: T0,
      runner: async (input) => {
        calls.push(`cycle:${input.now}`);
        assert.deepEqual(store.writes[0], {
          inProgress: true,
          lastStartedAt: T0,
          updatedAt: T0
        });
        return cycleOutcomeFixture();
      },
      stateStore: store
    });

    assert.deepEqual(calls, [`cycle:${T0}`]);
    assert.equal(outcome.kind, "ran");
    assert.deepEqual(outcome.state, {
      inProgress: false,
      lastCompletedAt: T0,
      lastStartedAt: T0,
      updatedAt: T0
    });
    assert.deepEqual(store.writes, [
      {
        inProgress: true,
        lastStartedAt: T0,
        updatedAt: T0
      },
      {
        inProgress: false,
        lastCompletedAt: T0,
        lastStartedAt: T0,
        updatedAt: T0
      }
    ]);
  });

  it("writes failed state and rethrows original cycle error", async () => {
    const store = recordingStateStore(stateFixture({
      lastCompletedAt: T0
    }));
    await assert.rejects(
      () => runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
        cycle: cycleInputFixture(),
        enabled: true,
        intervalMs: 0,
        now: T1,
        runner: async () => {
          throw new Error("cycle failed");
        },
        stateStore: store
      }),
      /cycle failed/
    );

    assert.deepEqual(store.writes, [
      {
        inProgress: true,
        lastCompletedAt: T0,
        lastStartedAt: T1,
        updatedAt: T1
      },
      {
        inProgress: false,
        lastCompletedAt: T0,
        lastError: "cycle failed",
        lastStartedAt: T1,
        updatedAt: T1
      }
    ]);
  });

  it("records scheduler failure event without swallowing the original cycle error", async () => {
    const store = recordingStateStore();
    const failureEvents = createMemorySimulationWorkerPendingRecoverySchedulerFailureEventSink();
    await assert.rejects(
      () => runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
        cycle: cycleInputFixture(),
        enabled: true,
        failureObservability: failureEvents,
        intervalMs: 1000,
        now: T1,
        runner: async () => {
          throw new Error("cycle failed");
        },
        stateStore: store
      }),
      /cycle failed/
    );

    const events = await failureEvents.listEvents();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], {
      error: "cycle failed",
      kind: "simulation.pending_recovery.scheduler_failure",
      occurredAt: T1,
      reason: "cycle_failed",
      schemaVersion: 1,
      state: {
        inProgress: false,
        lastError: "cycle failed",
        lastStartedAt: T1,
        updatedAt: T1
      }
    });
  });

  it("does not mask cycle errors when failure observability fails", async () => {
    const store = recordingStateStore();
    await assert.rejects(
      () => runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce({
        cycle: cycleInputFixture(),
        enabled: true,
        failureObservability: {
          async recordPendingRecoverySchedulerFailureEvent() {
            throw new Error("observability failed");
          }
        },
        intervalMs: 1000,
        now: T1,
        runner: async () => {
          throw new Error("cycle failed");
        },
        stateStore: store
      }),
      /cycle failed/
    );
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";

interface RecordingStateStore extends SimulationWorkerPendingRecoverySchedulerStateStore {
  writes: SimulationWorkerPendingRecoverySchedulerState[];
}

function recordingStateStore(
  initial?: SimulationWorkerPendingRecoverySchedulerState
): RecordingStateStore {
  let state = initial ? clone(initial) : undefined;
  const writes: SimulationWorkerPendingRecoverySchedulerState[] = [];
  return {
    writes,
    async getPendingRecoverySchedulerState() {
      return state ? clone(state) : undefined;
    },
    async putPendingRecoverySchedulerState(nextState) {
      state = clone(nextState);
      writes.push(clone(nextState));
      return clone(nextState);
    }
  };
}

function stateFixture(
  patch: Partial<SimulationWorkerPendingRecoverySchedulerState> = {}
): SimulationWorkerPendingRecoverySchedulerState {
  return {
    inProgress: false,
    updatedAt: T0,
    ...patch
  };
}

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
            throw new Error("commitTick should not run in injected state-backed scheduler tests");
          }
        },
        results: {
          async markResultCommitted() {
            throw new Error("markResultCommitted should not run in injected state-backed scheduler tests");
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

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

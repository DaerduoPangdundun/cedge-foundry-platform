import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  RunSimulationWorkerPendingRecoveryCycleInput,
  SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import {
  createSimulationWorkerPendingRecoveryStateBackedRunner,
  type SimulationWorkerPendingRecoveryCycleDependencies
} from "./simulation_worker_pending_commit_recovery_runner_factory.js";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  buildSimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";
import type {
  SimulationWorkerPendingRecoveryStateBackedSchedulerOnceOutcome
} from "./simulation_worker_pending_commit_recovery_scheduler_state_runner.js";
import {
  createMemorySimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";
import {
  DEFAULT_SIMULATION_LIMITS
} from "./simulation_limits.js";

describe("simulation worker pending recovery state-backed runner factory", () => {
  it("creates a timer-facing runner from injected cycle dependencies", async () => {
    const calls: RunSimulationWorkerPendingRecoveryCycleInput[] = [];
    const stateStore = createMemorySimulationWorkerPendingRecoverySchedulerStateStore();
    const stateBackedRunner = createSimulationWorkerPendingRecoveryStateBackedRunner({
      cycle: cycleDependenciesFixture(),
      enabled: true,
      intervalMs: 1000,
      runner: async (input) => {
        calls.push(input);
        return cycleOutcomeFixture(input.now);
      },
      stateStore
    });

    const outcome = await stateBackedRunner({ now: T0 }) as
      SimulationWorkerPendingRecoveryStateBackedSchedulerOnceOutcome;

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.now, T0);
    assert.equal(outcome.kind, "ran");
    assert.deepEqual(await stateStore.getPendingRecoverySchedulerState(), {
      inProgress: false,
      lastCompletedAt: T0,
      lastStartedAt: T0,
      updatedAt: T0
    });
  });

  it("keeps disabled runners inert without touching recovery dependencies", async () => {
    let runnerCalls = 0;
    const stateStore = createMemorySimulationWorkerPendingRecoverySchedulerStateStore();
    const stateBackedRunner = createSimulationWorkerPendingRecoveryStateBackedRunner({
      cycle: cycleDependenciesFixture(),
      enabled: false,
      intervalMs: 1000,
      runner: async (input) => {
        runnerCalls += 1;
        return cycleOutcomeFixture(input.now);
      },
      stateStore
    });

    const outcome = await stateBackedRunner({ now: T0 }) as
      SimulationWorkerPendingRecoveryStateBackedSchedulerOnceOutcome;

    assert.deepEqual(outcome, {
      decision: { kind: "disabled" },
      kind: "skipped"
    });
    assert.equal(runnerCalls, 0);
    assert.equal(await stateStore.getPendingRecoverySchedulerState(), undefined);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function cycleDependenciesFixture(): SimulationWorkerPendingRecoveryCycleDependencies {
  return {
    baseDelayMs: 1000,
    diagnostics: {
      async recordPendingRecoveryDiagnostics() {}
    },
    dueLimit: 10,
    executeLimit: 10,
    maxAttempts: 3,
    maxConcurrency: 1,
    observability: {
      async recordPendingRecoveryCycleEvent() {}
    },
    planLimit: 10,
    recovery: {
      committedAt: T0,
      completedAt: T0,
      limits: DEFAULT_SIMULATION_LIMITS,
      simTime: T0,
      startedAt: T0,
      stores: {
        ledger: {
          async commitTick() {
            throw new Error("commitTick should not run in factory dependency tests");
          },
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
          }
        },
        results: {
          async markResultCommitted() {
            throw new Error("markResultCommitted should not run in factory dependency tests");
          }
        }
      },
      tickId: "tick-factory-test"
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
    sources: []
  };
}

function cycleOutcomeFixture(now: string): SimulationWorkerPendingRecoveryCycleOutcome {
  const outcomeWithoutSummary = {
    diagnostics: [],
    dueRetryStates: [],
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
    retryApplications: []
  };
  const summary = buildSimulationWorkerPendingRecoveryCycleSummary(outcomeWithoutSummary);
  return {
    ...outcomeWithoutSummary,
    event: buildSimulationWorkerPendingRecoveryCycleEvent({
      occurredAt: now,
      summary
    }),
    summary
  };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  RunSimulationWorkerPendingRecoveryCycleInput,
  SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  buildSimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";
import {
  createSimulationWorkerPendingRecoveryRuntimeFromEnv
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.js";
import {
  createMemorySimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";
import {
  SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV,
  SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_env.js";
import type {
  SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";
import type {
  SimulationWorkerPendingRecoveryCycleDependencies
} from "./simulation_worker_pending_commit_recovery_runner_factory.js";
import {
  DEFAULT_SIMULATION_LIMITS
} from "./simulation_limits.js";

describe("simulation worker pending recovery runtime env invocation", () => {
  it("creates a disabled service from missing env without registering a timer", () => {
    const timerDriver = fakeTimerDriver();
    const runtime = createSimulationWorkerPendingRecoveryRuntimeFromEnv({
      cycle: cycleDependenciesFixture(),
      now: clock([T0]),
      stateStore: createMemorySimulationWorkerPendingRecoverySchedulerStateStore(),
      timerDriver
    });

    const status = runtime.service.start();

    assert.deepEqual(runtime.rawConfig, {});
    assert.equal(runtime.config.enabled, false);
    assert.equal(status.state, "disabled");
    assert.equal(timerDriver.tasks.length, 0);
  });

  it("maps env, parses config, and fires the injected cycle through the service", async () => {
    const timerDriver = fakeTimerDriver();
    const calls: RunSimulationWorkerPendingRecoveryCycleInput[] = [];
    const runtime = createSimulationWorkerPendingRecoveryRuntimeFromEnv({
      cycle: cycleDependenciesFixture(),
      env: {
        [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "true",
        [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV]: "2500"
      },
      now: clock([T0, T1, T1]),
      runner: async (input) => {
        calls.push(input);
        return cycleOutcomeFixture(input.now);
      },
      stateStore: createMemorySimulationWorkerPendingRecoverySchedulerStateStore(),
      timerDriver
    });

    const status = runtime.service.start();
    timerDriver.fire(0);
    await flushMicrotasks();

    assert.deepEqual(runtime.rawConfig, {
      enabled: "true",
      intervalMs: "2500"
    });
    assert.equal(runtime.config.enabled, true);
    assert.equal(runtime.config.intervalMs, 2500);
    assert.equal(status.state, "started");
    assert.deepEqual(calls.map((call) => call.now), [T1]);
  });

  it("returns parser warnings and keeps invalid enablement disabled", () => {
    const timerDriver = fakeTimerDriver();
    const runtime = createSimulationWorkerPendingRecoveryRuntimeFromEnv({
      cycle: cycleDependenciesFixture(),
      env: {
        [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "sometimes"
      },
      now: clock([T0]),
      stateStore: createMemorySimulationWorkerPendingRecoverySchedulerStateStore(),
      timerDriver
    });

    assert.deepEqual(runtime.config.warnings, [
      "enabled must be a boolean or a recognized boolean string; defaulted to disabled"
    ]);
    assert.equal(runtime.service.start().state, "disabled");
    assert.equal(timerDriver.tasks.length, 0);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";

interface FakeTimerDriver extends SimulationWorkerPendingRecoverySchedulerTimerDriver {
  fire(index: number): void;
  tasks: Array<() => void>;
}

function fakeTimerDriver(): FakeTimerDriver {
  const tasks: Array<() => void> = [];
  return {
    fire(index) {
      tasks[index]?.();
    },
    scheduleRepeatingTask(_intervalMs, task) {
      tasks.push(task);
      return {
        cancel() {}
      };
    },
    tasks
  };
}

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
            throw new Error("commitTick should not run in runtime invocation tests");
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
            throw new Error("markResultCommitted should not run in runtime invocation tests");
          }
        }
      },
      tickId: "tick-runtime-invocation-test"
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

function clock(values: string[]): () => string {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

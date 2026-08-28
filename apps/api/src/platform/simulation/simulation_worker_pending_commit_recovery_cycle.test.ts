import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun
} from "#shared/simulation";
import type {
  SimulationWorkerPendingCommitRecoveryWorkExecutor
} from "./simulation_worker_pending_commit_batch_executor.js";
import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
import {
  runSimulationWorkerPendingRecoveryCycle
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import type {
  SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  createMemorySimulationWorkerPendingRecoveryCycleEventSink
} from "./simulation_worker_pending_commit_recovery_cycle_event_sink_memory.js";
import {
  createMemorySimulationWorkerPendingRecoveryRetryStateProvider,
  type SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "./simulation_worker_store.js";
import type {
  SimulationStore
} from "./simulation_store.js";
import {
  DEFAULT_SIMULATION_LIMITS
} from "./simulation_limits.js";

describe("simulation worker pending recovery bounded cycle", () => {
  it("runs one bounded recovery cycle from due retry states to retry application", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const retryStates = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ nextRetryAt: T0, status: "retry_wait" })
    ]);
    const outcome = await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates,
        stores: storesFixture()
      }),
      executor: nonExecutingExecutor()
    });
    const stored = await retryStates.getRetryState("result-one");

    assert.equal(outcome.dueRetryStates.length, 1);
    assert.equal(outcome.reloadOutcomes[0].kind, "ready");
    assert.equal(outcome.planner.workItems[0].kind, "wait_for_prior_tick");
    assert.equal(outcome.execution.outcomes[0].kind, "not_executed");
    assert.equal(diagnostics.length, 1);
    assert.equal(outcome.retryApplications[0].kind, "applied");
    assert.equal(outcome.summary.dueCount, outcome.dueRetryStates.length);
    assert.equal(outcome.summary.diagnosticCount, outcome.diagnostics.length);
    assert.equal(outcome.summary.retryApplicationCounts.applied, 1);
    assert.equal(outcome.event.summary, outcome.summary);
    assert.equal(outcome.event.occurredAt, T0);
    assert.equal(outcome.event.status, "warning");
    assert.equal(stored?.status, "retry_wait");
    assert.equal(stored?.attemptCount, 2);
  });

  it("records execution and reload skip diagnostics before retry application", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const retryStates = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ nextRetryAt: T0, resultId: "result-one", status: "retry_wait" }),
      retryStateFixture({ nextRetryAt: T0, resultId: "missing-result", status: "retry_wait" })
    ]);
    const observedDiagnosticCounts: number[] = [];
    const outcome = await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates,
        stores: storesFixture()
      }),
      executor: nonExecutingExecutor(),
      retryPolicy: (input) => {
        observedDiagnosticCounts.push(diagnostics.length);
        if (input.diagnostic.severity === "error") {
          return {
            action: "dead_letter",
            diagnostic: input.diagnostic,
            reason: "non_recoverable"
          };
        }
        return {
          action: "retry_later",
          diagnostic: input.diagnostic,
          nextRetryAt: "2026-06-25T00:02:00.000Z",
          reason: "waiting_for_evidence"
        };
      }
    });

    assert.deepEqual(outcome.diagnostics.map((record) => record.executionKind), ["not_executed", "reload"]);
    assert.equal(diagnostics.length, 2);
    assert.deepEqual(observedDiagnosticCounts, [2, 2]);
  });

  it("returns empty cycle without touching reload or executor when no due work exists", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const outcome = await runSimulationWorkerPendingRecoveryCycle(cycleInputFixture({
      diagnostics,
      retryStates: createMemorySimulationWorkerPendingRecoveryRetryStateProvider(),
      stores: {
        results: {
          async getResult() {
            throw new Error("reload should not be called");
          }
        },
        runs: {
          async getRun() {
            throw new Error("run reload should not be called");
          }
        }
      }
    }));

    assert.equal(outcome.dueRetryStates.length, 0);
    assert.equal(outcome.execution.executedCount, 0);
    assert.equal(outcome.event.status, "idle");
    assert.equal(outcome.event.occurredAt, T0);
    assert.equal(diagnostics.length, 0);
  });

  it("keeps due, plan, and execute limits separate", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const retryStates = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ nextRetryAt: T0, resultId: "result-one", status: "retry_wait" }),
      retryStateFixture({ nextRetryAt: T0, resultId: "result-two", status: "retry_wait" }),
      retryStateFixture({ nextRetryAt: T0, resultId: "result-three", status: "retry_wait" })
    ]);
    const outcome = await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates,
        stores: storesFixture({
          results: new Map([
            ["result-one", resultRecordFixture({ resultId: "result-one", tickIndex: 2 })],
            ["result-two", resultRecordFixture({ resultId: "result-two", tickIndex: 3 })],
            ["result-three", resultRecordFixture({ resultId: "result-three", tickIndex: 4 })]
          ])
        })
      }),
      dueLimit: 3,
      executeLimit: 1,
      planLimit: 2,
      executor: nonExecutingExecutor()
    });

    assert.equal(outcome.dueRetryStates.length, 3);
    assert.equal(outcome.planner.plannedCount, 3);
    assert.equal(outcome.planner.workItems.length, 2);
    assert.equal(outcome.planner.skippedByLimit, 1);
    assert.equal(outcome.execution.executedCount, 1);
    assert.equal(outcome.execution.skippedByLimit, 1);
  });

  it("uses injected executor and stores without registering scheduler or routes", async () => {
    const calls: string[] = [];
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const retryStates = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ nextRetryAt: T0, status: "retry_wait" })
    ]);
    await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates,
        stores: storesFixture({ calls })
      }),
      executor: nonExecutingExecutor(calls)
    });

    assert.deepEqual(calls, ["getResult:result-one", "getRun:run-one", "executor:wait_for_prior_tick"]);
  });

  it("records event when optional observability sink is supplied", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const events: SimulationWorkerPendingRecoveryCycleEvent[] = [];
    const retryStates = createMemorySimulationWorkerPendingRecoveryRetryStateProvider([
      retryStateFixture({ nextRetryAt: T0, status: "retry_wait" })
    ]);
    const outcome = await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates,
        stores: storesFixture()
      }),
      executor: nonExecutingExecutor(),
      observability: {
        async recordPendingRecoveryCycleEvent(event) {
          events.push(event);
        }
      }
    });

    assert.deepEqual(events, [outcome.event]);
  });

  it("still returns event without observability sink", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const outcome = await runSimulationWorkerPendingRecoveryCycle(cycleInputFixture({
      diagnostics,
      retryStates: createMemorySimulationWorkerPendingRecoveryRetryStateProvider(),
      stores: storesFixture()
    }));

    assert.equal(outcome.event.kind, "simulation.pending_recovery.cycle");
    assert.equal(outcome.event.status, "idle");
  });

  it("records event through memory observability sink adapter", async () => {
    const diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[] = [];
    const observability = createMemorySimulationWorkerPendingRecoveryCycleEventSink();
    const outcome = await runSimulationWorkerPendingRecoveryCycle({
      ...cycleInputFixture({
        diagnostics,
        retryStates: createMemorySimulationWorkerPendingRecoveryRetryStateProvider(),
        stores: storesFixture()
      }),
      observability
    });

    const events = await observability.listEvents();
    assert.deepEqual(events, [outcome.event]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function nonExecutingExecutor(calls?: string[]): SimulationWorkerPendingCommitRecoveryWorkExecutor {
  return async ({ work }) => {
    calls?.push(`executor:${work.kind}`);
    if (work.kind === "replay_then_recover" || work.kind === "recover_from_ledger_evidence") {
      throw new Error(`unexpected executable work: ${work.kind}`);
    }
    return {
      kind: "not_executed",
      work
    };
  };
}

function cycleInputFixture(options: {
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[];
  retryStates: ReturnType<typeof createMemorySimulationWorkerPendingRecoveryRetryStateProvider>;
  stores: {
    results: Pick<SimulationWorkerResultStore, "getResult">;
    runs: Pick<SimulationStore, "getRun">;
  };
}): Parameters<typeof runSimulationWorkerPendingRecoveryCycle>[0] {
  return {
    baseDelayMs: 1000,
    diagnostics: {
      async recordPendingRecoveryDiagnostics(records) {
        options.diagnostics.push(...records);
      }
    },
    dueLimit: 10,
    executeLimit: 10,
    maxAttempts: 3,
    now: T0,
    planLimit: 10,
    recovery: recoveryFixture(),
    retryStates: options.retryStates,
    reloadStores: options.stores,
    sources: []
  };
}

function storesFixture(options: Partial<{
  calls: string[];
  results: Map<string, SimulationWorkerResultRecord>;
}> = {}): {
  results: Pick<SimulationWorkerResultStore, "getResult">;
  runs: Pick<SimulationStore, "getRun">;
} {
  const results = options.results ?? new Map([
    ["result-one", resultRecordFixture({ tickIndex: 2 })]
  ]);
  return {
    results: {
      async getResult(resultId) {
        options.calls?.push(`getResult:${resultId}`);
        return results.get(resultId) ?? null;
      }
    },
    runs: {
      async getRun(runId) {
        options.calls?.push(`getRun:${runId}`);
        return runFixture({ currentTick: 0, runId });
      }
    }
  };
}

function recoveryFixture(): Parameters<typeof runSimulationWorkerPendingRecoveryCycle>[0]["recovery"] {
  return {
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
          throw new Error("ledger commit should not be called");
        }
      },
      results: {
        async markResultCommitted() {
          throw new Error("mark committed should not be called");
        }
      }
    },
    tickId: "tick-one"
  };
}

function retryStateFixture(
  patch: Partial<SimulationWorkerPendingRecoveryRetryState> = {}
): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: 1,
    lastDecision: "retry_later",
    lastUpdatedAt: T0,
    nextRetryAt: T0,
    resultId: "result-one",
    status: "retry_wait",
    ...patch
  };
}

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: T0,
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: "sha256:output-one",
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "running",
    updatedAt: T0,
    ...patch
  };
}

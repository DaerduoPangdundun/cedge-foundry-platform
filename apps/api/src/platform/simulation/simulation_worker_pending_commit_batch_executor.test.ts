import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import {
  normalizeSimulationWorkerResultEnvelope
} from "./simulation_worker_contract.js";
import type {
  SimulationWorkerResultRecord
} from "./simulation_worker_store.js";
import type {
  SimulationWorkerServiceCommitLedgerStore,
  SimulationWorkerServiceCommitResultStore
} from "./simulation_worker_service_commit.js";
import {
  executeSimulationWorkerPendingCommitRecoveryBatch
} from "./simulation_worker_pending_commit_batch_executor.js";
import {
  planSimulationWorkerPendingCommitRecoveryBatch,
  planSimulationWorkerPendingCommitRecoveryItem,
  type SimulationWorkerPendingCommitRecoveryWorkItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type {
  ExecuteSimulationWorkerPendingCommitRecoveryWorkInput,
  SimulationWorkerPendingCommitRecoveryExecutionOutcome
} from "./simulation_worker_pending_commit_executor.js";
import type {
  SimulationWorkerOutputReplaySource,
  SimulationWorkerOutputReplaySourceQuery
} from "./simulation_worker_output_replay_source.js";

describe("simulation worker pending commit recovery batch executor", () => {
  it("delegates planned work to the single item executor and preserves outcome order", async () => {
    const calls: string[] = [];
    const raw = rawReplayFixture();
    const result = resultRecordFixture({
      outputHash: normalizeReplay(raw).outputHash
    });

    const outcome = await executeSimulationWorkerPendingCommitRecoveryBatch({
      limit: 2,
      recovery: recoveryInputFixture(calls),
      sources: [sourceFixture("source-one", { replayedResult: raw })],
      workItems: [
        planSimulationWorkerPendingCommitRecoveryItem({
          result,
          run: runFixture({ currentTick: 0 })
        }),
        planSimulationWorkerPendingCommitRecoveryItem({
          result: resultRecordFixture({ resultId: "result-two", tickIndex: 3 }),
          run: runFixture({ currentTick: 0 })
        })
      ]
    });

    assert.deepEqual(outcome.outcomes.map((item) => item.kind), ["recovered", "not_executed"]);
    assert.equal(outcome.executedCount, 2);
    assert.equal(outcome.skippedByLimit, 0);
    assert.deepEqual(calls, ["ledgerCounts", "ledgerCounts", "commitTick", "markResultCommitted"]);
  });

  it("bounds executed work by limit and returns an empty batch for non-positive limits", async () => {
    const calls: string[] = [];
    const workItems = planSimulationWorkerPendingCommitRecoveryBatch({
      items: [
        { result: resultRecordFixture({ resultId: "result-one", tickIndex: 3 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-two", tickIndex: 4 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-three", tickIndex: 5 }), run: runFixture({ currentTick: 0 }) }
      ],
      limit: 3
    });

    const limited = await executeSimulationWorkerPendingCommitRecoveryBatch({
      limit: 2,
      recovery: recoveryInputFixture(calls),
      sources: [],
      workItems
    });
    const empty = await executeSimulationWorkerPendingCommitRecoveryBatch({
      limit: 0,
      recovery: recoveryInputFixture(calls),
      sources: [],
      workItems
    });

    assert.equal(limited.executedCount, 2);
    assert.equal(limited.skippedByLimit, 1);
    assert.equal(empty.executedCount, 0);
    assert.equal(empty.skippedByLimit, 3);
    assert.deepEqual(calls, []);
  });

  it("bounds in-flight executor calls while preserving output order", async () => {
    const workItems = planSimulationWorkerPendingCommitRecoveryBatch({
      items: [
        { result: resultRecordFixture({ resultId: "result-one", tickIndex: 3 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-two", tickIndex: 4 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-three", tickIndex: 5 }), run: runFixture({ currentTick: 0 }) }
      ],
      limit: 3
    });
    let active = 0;
    let maxActive = 0;

    const outcome = await executeSimulationWorkerPendingCommitRecoveryBatch({
      executor: async (input) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        active -= 1;
        return notExecutedOutcome(input.work);
      },
      limit: 3,
      maxConcurrency: 2,
      recovery: recoveryInputFixture([]),
      sources: [],
      workItems
    });

    assert.equal(outcome.maxConcurrency, 2);
    assert.equal(maxActive, 2);
    assert.deepEqual(outcome.outcomes.map((item) => item.work.result.resultId), [
      "result-one",
      "result-two",
      "result-three"
    ]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";

function notExecutedOutcome(
  work: SimulationWorkerPendingCommitRecoveryWorkItem
): SimulationWorkerPendingCommitRecoveryExecutionOutcome {
  if (work.kind === "replay_then_recover" || work.kind === "recover_from_ledger_evidence") {
    throw new Error("test expected non-executable work");
  }
  return {
    kind: "not_executed",
    work
  };
}

function recoveryInputFixture(calls: string[]): ExecuteSimulationWorkerPendingCommitRecoveryWorkInput["recovery"] {
  return {
    committedAt: T3,
    completedAt: T2,
    limits: limitsFixture(),
    simTime: T1,
    startedAt: T1,
    stores: {
      ledger: ledgerStoreFixture(calls),
      results: resultStoreFixture(calls)
    },
    tickId: "tick-one"
  };
}

function sourceFixture(
  sourceId: string,
  options: Partial<{
    kind: "found" | "not_found" | "unavailable";
    reason: string;
    replayedResult: SimulationWorkerResultEnvelope;
  }> = {}
): SimulationWorkerOutputReplaySource & { queries: SimulationWorkerOutputReplaySourceQuery[] } {
  const queries: SimulationWorkerOutputReplaySourceQuery[] = [];
  return {
    async loadWorkerOutput(query) {
      queries.push(query);
      const kind = options.kind ?? "found";
      if (kind === "not_found") {
        return {
          kind,
          sourceId
        };
      }
      if (kind === "unavailable") {
        return {
          kind,
          reason: options.reason,
          sourceId
        };
      }
      return {
        kind,
        replayedResult: options.replayedResult ?? rawReplayFixture(),
        sourceId
      };
    },
    queries
  };
}

function rawReplayFixture(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function normalizeReplay(result: SimulationWorkerResultEnvelope) {
  return normalizeSimulationWorkerResultEnvelope(result, {
    jobId: result.jobId,
    runId: result.runId,
    tickIndex: result.tickIndex
  });
}

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: T1,
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: normalizeReplay(rawReplayFixture()).outputHash,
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
    status: "created",
    updatedAt: T0,
    ...patch
  };
}

function limitsFixture(patch: Partial<SimulationLimits> = {}): SimulationLimits {
  return {
    ...DEFAULT_SIMULATION_LIMITS,
    ...patch
  };
}

function ledgerStoreFixture(calls: string[]): SimulationWorkerServiceCommitLedgerStore {
  return {
    async commitTick() {
      calls.push("commitTick");
    },
    async hasState() {
      calls.push("hasState");
      return false;
    },
    async ledgerCounts() {
      calls.push("ledgerCounts");
      return {
        events: 0,
        intents: 0,
        metrics: 0,
        states: 0,
        ticks: 0
      };
    }
  };
}

function resultStoreFixture(calls: string[]): SimulationWorkerServiceCommitResultStore {
  return {
    async markResultCommitted(resultId, now) {
      calls.push("markResultCommitted");
      return resultRecordFixture({
        committedAt: now,
        resultId,
        status: "committed"
      });
    }
  };
}

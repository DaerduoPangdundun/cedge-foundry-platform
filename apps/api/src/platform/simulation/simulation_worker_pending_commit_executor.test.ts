import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun,
  SimulationTick,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import { SimulationServiceError } from "./simulation_errors.js";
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
  executeSimulationWorkerPendingCommitRecoveryWork
} from "./simulation_worker_pending_commit_executor.js";
import {
  planSimulationWorkerPendingCommitRecoveryItem
} from "./simulation_worker_pending_commit_scheduler.js";
import type {
  SimulationWorkerOutputReplaySource,
  SimulationWorkerOutputReplaySourceQuery
} from "./simulation_worker_output_replay_source.js";

describe("simulation worker pending commit recovery executor", () => {
  it("commits a ready replay through the recovery helper", async () => {
    const calls: string[] = [];
    const raw = rawReplayFixture();
    const result = resultRecordFixture({
      outputHash: normalizeReplay(raw).outputHash
    });

    const outcome = await executeSimulationWorkerPendingCommitRecoveryWork({
      recovery: recoveryInputFixture(calls),
      sources: [sourceFixture("source-one", { replayedResult: raw })],
      work: planSimulationWorkerPendingCommitRecoveryItem({
        result,
        run: runFixture({ currentTick: 0 })
      })
    });

    assert.equal(outcome.kind, "recovered");
    assert.equal(outcome.kind === "recovered" && outcome.replay?.kind, "ready");
    assert.equal(outcome.kind === "recovered" && outcome.recovery.kind, "committed");
    assert.deepEqual(calls, ["ledgerCounts", "ledgerCounts", "commitTick", "markResultCommitted"]);
  });

  it("blocks replay recovery when no source can provide output", async () => {
    const calls: string[] = [];

    const outcome = await executeSimulationWorkerPendingCommitRecoveryWork({
      recovery: recoveryInputFixture(calls),
      sources: [sourceFixture("source-one", { kind: "not_found" })],
      work: planSimulationWorkerPendingCommitRecoveryItem({
        result: resultRecordFixture(),
        run: runFixture({ currentTick: 0 })
      })
    });

    assert.equal(outcome.kind, "replay_blocked");
    assert.equal(outcome.kind === "replay_blocked" && outcome.replay.kind, "not_found");
    assert.deepEqual(calls, []);
  });

  it("marks a past pending result committed through ledger evidence recovery", async () => {
    const calls: string[] = [];
    const result = resultRecordFixture({ tickIndex: 1 });

    const outcome = await executeSimulationWorkerPendingCommitRecoveryWork({
      recovery: recoveryInputFixture(calls),
      sources: [sourceFixture("source-one", { kind: "not_found" })],
      work: planSimulationWorkerPendingCommitRecoveryItem({
        committedTick: committedTickFixture({
          diagnostics: [{
            code: "worker.output_hash",
            message: "output hash",
            outputHash: result.outputHash,
            severity: "info",
            source: "worker"
          }]
        }),
        result,
        run: runFixture({ currentTick: 1 })
      })
    });

    assert.equal(outcome.kind, "recovered");
    assert.equal(outcome.kind === "recovered" && outcome.recovery.kind, "marked_committed");
    assert.deepEqual(calls, ["markResultCommitted"]);
  });

  it("does not call sources or stores for non-executable work items", async () => {
    const calls: string[] = [];
    const source = sourceFixture("source-one", { replayedResult: rawReplayFixture() });

    const outcome = await executeSimulationWorkerPendingCommitRecoveryWork({
      recovery: recoveryInputFixture(calls),
      sources: [source],
      work: planSimulationWorkerPendingCommitRecoveryItem({
        result: resultRecordFixture({ tickIndex: 3 }),
        run: runFixture({ currentTick: 0 })
      })
    });

    assert.equal(outcome.kind, "not_executed");
    assert.equal(outcome.kind === "not_executed" && outcome.work.kind, "wait_for_prior_tick");
    assert.equal(source.queries.length, 0);
    assert.deepEqual(calls, []);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";

function recoveryInputFixture(calls: string[]) {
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

function committedTickFixture(
  patch: Partial<Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">> = {}
): Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> {
  return {
    diagnostics: [],
    runId: "run-one",
    tickIndex: 1,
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
      if (resultId !== "result-one") throw new SimulationServiceError("unexpected result", 409);
      return resultRecordFixture({
        committedAt: now,
        status: "committed"
      });
    }
  };
}

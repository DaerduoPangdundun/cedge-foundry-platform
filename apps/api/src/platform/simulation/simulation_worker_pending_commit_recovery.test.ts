import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { simulationWorkerCommittedOutputHashDiagnostic } from "./simulation_worker_coordinator.js";
import type { SimulationWorkerReadyToCommitDecision } from "./simulation_worker_coordinator.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  recoverSimulationWorkerPendingCommit
} from "./simulation_worker_pending_commit_recovery.js";
import type { SimulationWorkerServiceCommitLedgerStore } from "./simulation_worker_service_commit.js";

describe("simulation worker pending commit recovery", () => {
  it("commits a next tick pending result when replayed ready output is supplied", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult(resultFixture());
    const ledger = ledgerStoreFixture();

    const outcome = await recoverSimulationWorkerPendingCommit(inputFixture({
      readyDecision: readyDecisionFixture(),
      result,
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "committed");
    assert.equal(outcome.result.status, "committed");
    assert.equal(ledger.commits.length, 1);
    assert.equal(outcome.kind === "committed" && outcome.serviceCommit.tick.tickIndex, 1);
  });

  it("requires output replay before retrying a next tick pending result", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult(resultFixture());
    const ledger = ledgerStoreFixture();

    const outcome = await recoverSimulationWorkerPendingCommit(inputFixture({
      result,
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "needs_output_replay");
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.getResult("result-one"))?.status, "pending_commit");
  });

  it("marks a past pending result committed when ledger evidence matches", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult(resultFixture());
    const ledger = ledgerStoreFixture();

    const outcome = await recoverSimulationWorkerPendingCommit(inputFixture({
      committedTick: committedTickFixture("sha256:one"),
      result,
      run: runFixture({ currentTick: 1 }),
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "marked_committed");
    assert.equal(outcome.result.status, "committed");
    assert.equal(ledger.commits.length, 0);
  });

  it("returns conflict for past pending results without matching ledger evidence", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult(resultFixture());
    const ledger = ledgerStoreFixture();

    const missing = await recoverSimulationWorkerPendingCommit(inputFixture({
      result,
      run: runFixture({ currentTick: 1 }),
      stores: {
        ledger,
        results: workerStores.results
      }
    }));
    const mismatch = await recoverSimulationWorkerPendingCommit(inputFixture({
      committedTick: committedTickFixture("sha256:other"),
      result,
      run: runFixture({ currentTick: 1 }),
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(missing.kind, "conflict");
    assert.equal(missing.kind === "conflict" && missing.reason, "past_tick_without_evidence");
    assert.equal(mismatch.kind, "conflict");
    assert.equal(mismatch.kind === "conflict" && mismatch.reason, "hash_mismatch");
    assert.equal(ledger.commits.length, 0);
    assert.equal((await workerStores.results.getResult("result-one"))?.status, "pending_commit");
  });

  it("waits for prior ticks before recovering a future pending result", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult(resultFixture({ tickIndex: 3 }));
    const ledger = ledgerStoreFixture();

    const outcome = await recoverSimulationWorkerPendingCommit(inputFixture({
      result,
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "waiting_for_prior_tick");
    assert.equal(outcome.kind === "waiting_for_prior_tick" && outcome.currentTick, 0);
    assert.equal(ledger.commits.length, 0);
  });

  it("skips non pending ready results", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const result = await workerStores.results.createResult({
      ...resultFixture(),
      decisionKind: "failed_result",
      outputHash: "sha256:failed",
      resultId: "result-failed",
      status: "failed"
    });
    const ledger = ledgerStoreFixture();

    const outcome = await recoverSimulationWorkerPendingCommit(inputFixture({
      result,
      stores: {
        ledger,
        results: workerStores.results
      }
    }));

    assert.equal(outcome.kind, "skipped");
    assert.equal(ledger.commits.length, 0);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";

function inputFixture(
  patch: Partial<Parameters<typeof recoverSimulationWorkerPendingCommit>[0]> = {}
): Parameters<typeof recoverSimulationWorkerPendingCommit>[0] {
  return {
    committedAt: T3,
    completedAt: T2,
    limits: limitsFixture(),
    result: resultFixture(),
    run: runFixture(),
    simTime: T1,
    startedAt: T1,
    stores: {
      ledger: ledgerStoreFixture(),
      results: createMemorySimulationWorkerStores().results
    },
    tickId: "tick-one",
    ...patch
  };
}

function resultFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: T1,
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: "sha256:one",
    resultId: "result-one",
    runId: "run-one",
    status: "pending_commit",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function readyDecisionFixture(
  patch: Partial<SimulationWorkerReadyToCommitDecision> = {}
): SimulationWorkerReadyToCommitDecision {
  return {
    kind: "ready_to_commit",
    outputHash: "sha256:one",
    runId: "run-one",
    runnerOutput: {
      diagnostics: [],
      events: [{ eventType: "worker.event", payload: { ok: true } }],
      metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
      statePatches: [{
        objectId: "zone-one",
        objectTypeId: "city_zone",
        state: { value: 1 }
      }]
    },
    tickIndex: 1,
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

function committedTickFixture(outputHash: string): Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> {
  return {
    diagnostics: [simulationWorkerCommittedOutputHashDiagnostic(outputHash)],
    runId: "run-one",
    tickIndex: 1
  };
}

function limitsFixture(patch: Partial<SimulationLimits> = {}): SimulationLimits {
  return {
    ...DEFAULT_SIMULATION_LIMITS,
    ...patch
  };
}

function ledgerStoreFixture() {
  const commits: unknown[] = [];
  const store: SimulationWorkerServiceCommitLedgerStore & { commits: unknown[] } = {
    async commitTick(commit) {
      commits.push(commit);
    },
    commits,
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
  };
  return store;
}

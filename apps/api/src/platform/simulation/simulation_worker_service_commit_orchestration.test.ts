import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import { SimulationServiceError } from "./simulation_errors.js";
import type { SimulationWorkerCommitHandoff } from "./simulation_worker_commit_handoff.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  commitSimulationWorkerServiceTick,
  type SimulationWorkerServiceCommitLedgerStore,
  type SimulationWorkerServiceCommitResultStore
} from "./simulation_worker_service_commit.js";

describe("simulation worker service commit orchestration", () => {
  it("commits the ledger before marking the worker result committed", async () => {
    const calls: string[] = [];
    const committed = await commitSimulationWorkerServiceTick({
      committedAt: T3,
      completedAt: T2,
      handoff: handoffFixture(),
      ledgerStore: ledgerStoreFixture(calls),
      limits: limitsFixture(),
      resultStore: resultStoreFixture(calls),
      run: runFixture(),
      simTime: T1,
      startedAt: T1,
      tickId: "tick-one"
    });

    assert.deepEqual(calls, ["ledgerCounts", "ledgerCounts", "hasState", "commitTick", "markResultCommitted"]);
    assert.equal(committed.committedResult.status, "committed");
    assert.equal(committed.committedResult.committedAt, T3);
    assert.equal(committed.commit.tick.tickIndex, 1);
  });

  it("does not commit or mark when payload building fails", async () => {
    const calls: string[] = [];

    await assert.rejects(
      () => commitSimulationWorkerServiceTick({
        committedAt: T3,
        completedAt: T2,
        handoff: handoffFixture(),
        ledgerStore: ledgerStoreFixture(calls),
        limits: limitsFixture({ maxEventsPerTick: 0 }),
        resultStore: resultStoreFixture(calls),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        tickId: "tick-one"
      }),
      /simulation tick event limit exceeded/
    );

    assert.deepEqual(calls, []);
  });

  it("does not mark the result when commitTick fails", async () => {
    const calls: string[] = [];

    await assert.rejects(
      () => commitSimulationWorkerServiceTick({
        committedAt: T3,
        completedAt: T2,
        handoff: handoffFixture(),
        ledgerStore: ledgerStoreFixture(calls, { failCommit: true }),
        limits: limitsFixture(),
        resultStore: resultStoreFixture(calls),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        tickId: "tick-one"
      }),
      /commit failed/
    );

    assert.deepEqual(calls, ["ledgerCounts", "ledgerCounts", "hasState", "commitTick"]);
  });

  it("surfaces mark committed failures after a successful ledger commit", async () => {
    const calls: string[] = [];

    await assert.rejects(
      () => commitSimulationWorkerServiceTick({
        committedAt: T3,
        completedAt: T2,
        handoff: handoffFixture(),
        ledgerStore: ledgerStoreFixture(calls),
        limits: limitsFixture(),
        resultStore: resultStoreFixture(calls, { failMark: true }),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        tickId: "tick-one"
      }),
      /mark failed/
    );

    assert.deepEqual(calls, ["ledgerCounts", "ledgerCounts", "hasState", "commitTick", "markResultCommitted"]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";

function handoffFixture(): SimulationWorkerCommitHandoff {
  return {
    expectedCurrentTick: 0,
    jobId: "job-one",
    outputHash: "sha256:one",
    resultId: "result-one",
    runId: "run-one",
    runnerOutput: {
      diagnostics: [{
        code: "worker.output_hash",
        message: "worker result committed",
        outputHash: "sha256:one",
        severity: "info",
        source: "worker"
      }],
      events: [{ eventType: "worker.event", payload: { ok: true } }],
      metrics: [{ metricKey: "worker.metric", metricValue: 7 }],
      statePatches: [{
        objectId: "zone-one",
        objectTypeId: "city_zone",
        state: { population: 7 }
      }]
    },
    tickIndex: 1
  };
}

function runFixture(): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "created",
    updatedAt: T0
  };
}

function limitsFixture(patch: Partial<SimulationLimits> = {}): SimulationLimits {
  return {
    ...DEFAULT_SIMULATION_LIMITS,
    ...patch
  };
}

function ledgerStoreFixture(
  calls: string[],
  options: Partial<{ failCommit: boolean }> = {}
): SimulationWorkerServiceCommitLedgerStore {
  return {
    async commitTick() {
      calls.push("commitTick");
      if (options.failCommit) throw new SimulationServiceError("commit failed", 409);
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

function resultStoreFixture(
  calls: string[],
  options: Partial<{ failMark: boolean }> = {}
): SimulationWorkerServiceCommitResultStore {
  return {
    async markResultCommitted(resultId, now) {
      calls.push("markResultCommitted");
      if (options.failMark) throw new SimulationServiceError("mark failed", 409);
      return resultRecord({
        committedAt: now,
        resultId,
        status: "committed"
      });
    }
  };
}

function resultRecord(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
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

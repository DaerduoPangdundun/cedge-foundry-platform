import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationLimits,
  SimulationRun
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import type { SimulationWorkerCommitHandoff } from "./simulation_worker_commit_handoff.js";
import {
  buildSimulationWorkerServiceTickCommit,
  type SimulationWorkerServiceCommitStore
} from "./simulation_worker_service_commit.js";

describe("simulation worker service commit payload builder", () => {
  it("builds a SimulationTickCommit payload from a worker handoff", async () => {
    const run = runFixture();
    const built = await buildSimulationWorkerServiceTickCommit({
      completedAt: T2,
      handoff: handoffFixture(),
      limits: limitsFixture(),
      run,
      simTime: T1,
      startedAt: T1,
      store: storeFixture(),
      tickId: "tick-one"
    });

    assert.equal(built.commit.expectedCurrentTick, 0);
    assert.equal(built.run.currentTick, 1);
    assert.deepEqual(built.run.ledger, {
      authority: "backend_ledger",
      committedTicks: 1,
      lastCommittedTick: 1,
      updatedAt: T2
    });
    assert.equal(run.currentTick, 0);
    assert.equal(built.tick.diagnostics?.[0]?.outputHash, "sha256:one");
    assert.equal(built.events[0]?.eventType, "worker.event");
    assert.equal(built.metrics[0]?.metricKey, "worker.metric");
    assert.equal(built.states[0]?.objectTypeId, "city_zone");
    assert.equal(built.commit.run, built.run);
    assert.equal(built.commit.tick, built.tick);
  });

  it("increments run ledger summary from existing committed ticks", async () => {
    const built = await buildSimulationWorkerServiceTickCommit({
      completedAt: T2,
      handoff: handoffFixture({
        expectedCurrentTick: 3,
        tickIndex: 4
      }),
      limits: limitsFixture(),
      run: runFixture({ currentTick: 3 }),
      simTime: T1,
      startedAt: T1,
      store: storeFixture({ ticks: 3 }),
      tickId: "tick-four"
    });

    assert.equal(built.run.ledger?.committedTicks, 4);
    assert.equal(built.run.ledger?.lastCommittedTick, 4);
  });

  it("normalizes default event and metric rows when worker output is empty", async () => {
    const built = await buildSimulationWorkerServiceTickCommit({
      completedAt: T2,
      handoff: handoffFixture({
        runnerOutput: {
          diagnostics: [],
          events: [],
          metrics: [],
          statePatches: []
        }
      }),
      limits: limitsFixture(),
      run: runFixture(),
      simTime: T1,
      startedAt: T1,
      store: storeFixture(),
      tickId: "tick-one"
    });

    assert.equal(built.events[0]?.eventType, "simulation.tick");
    assert.equal(built.metrics[0]?.metricKey, "tick.event_count");
  });

  it("rejects per tick output limits before building a commit payload", async () => {
    await assert.rejects(
      () => buildSimulationWorkerServiceTickCommit({
        completedAt: T2,
        handoff: handoffFixture(),
        limits: limitsFixture({ maxEventsPerTick: 0 }),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        store: storeFixture(),
        tickId: "tick-one"
      }),
      /simulation tick event limit exceeded/
    );
  });

  it("rejects run budget overflow before building a commit payload", async () => {
    await assert.rejects(
      () => buildSimulationWorkerServiceTickCommit({
        completedAt: T2,
        handoff: handoffFixture({
          runnerOutput: {
            diagnostics: [],
            events: [],
            metrics: [],
            statePatches: []
          }
        }),
        limits: limitsFixture({ maxEventsPerRun: 1 }),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        store: storeFixture({ events: 1 }),
        tickId: "tick-one"
      }),
      /simulation run event limit exceeded/
    );
  });

  it("rejects run identity or tick cursor mismatches", async () => {
    await assert.rejects(
      () => buildSimulationWorkerServiceTickCommit({
        completedAt: T2,
        handoff: handoffFixture({ runId: "run-two" }),
        limits: limitsFixture(),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        store: storeFixture(),
        tickId: "tick-one"
      }),
      /simulation worker service commit run mismatch/
    );

    await assert.rejects(
      () => buildSimulationWorkerServiceTickCommit({
        completedAt: T2,
        handoff: handoffFixture({ expectedCurrentTick: 1 }),
        limits: limitsFixture(),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        store: storeFixture(),
        tickId: "tick-one"
      }),
      /simulation worker service commit tick mismatch/
    );
  });

  it("uses the shared state builder limit before any commit call exists", async () => {
    const store = storeFixture({ states: 1 });
    assert.equal(Object.prototype.hasOwnProperty.call(store, "commitTick"), false);

    await assert.rejects(
      () => buildSimulationWorkerServiceTickCommit({
        completedAt: T2,
        handoff: handoffFixture(),
        limits: limitsFixture({ maxObjectStatesPerRun: 1 }),
        run: runFixture(),
        simTime: T1,
        startedAt: T1,
        store,
        tickId: "tick-one"
      }),
      /simulation run state limit exceeded/
    );
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";

function handoffFixture(patch: Partial<SimulationWorkerCommitHandoff> = {}): SimulationWorkerCommitHandoff {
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

function storeFixture(
  counts: Partial<{ events: number; intents: number; metrics: number; states: number; ticks: number }> = {}
): SimulationWorkerServiceCommitStore {
  return {
    async hasState() {
      return false;
    },
    async ledgerCounts() {
      return {
        events: counts.events ?? 0,
        intents: counts.intents ?? 0,
        metrics: counts.metrics ?? 0,
        states: counts.states ?? 0,
        ticks: counts.ticks ?? 0
      };
    }
  };
}

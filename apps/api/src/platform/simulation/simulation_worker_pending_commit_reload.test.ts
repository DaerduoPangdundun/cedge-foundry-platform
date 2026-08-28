import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import {
  reloadSimulationWorkerPendingRecoveryBatch,
  reloadSimulationWorkerPendingRecoveryItem
} from "./simulation_worker_pending_commit_reload.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerResultRecord,
  SimulationWorkerResultStore
} from "./simulation_worker_store.js";
import type { SimulationStore } from "./simulation_store.js";

describe("simulation worker pending recovery reload", () => {
  it("loads result and run into a scheduler item", async () => {
    const outcome = await reloadSimulationWorkerPendingRecoveryItem({
      retryState: retryStateFixture(),
      stores: storesFixture()
    });

    assert.equal(outcome.kind, "ready");
    assert.equal(outcome.item.result.resultId, "result-one");
    assert.ok(outcome.item.run);
    assert.equal(outcome.item.run.runId, "run-one");
    assert.equal(outcome.item.committedTick, undefined);
  });

  it("loads committed tick evidence for past or current tick when loader exists", async () => {
    const committedTick = committedTickFixture();

    const outcome = await reloadSimulationWorkerPendingRecoveryItem({
      retryState: retryStateFixture(),
      stores: storesFixture({
        committedTick,
        result: resultRecordFixture({ tickIndex: 1 }),
        run: runFixture({ currentTick: 1 })
      })
    });

    assert.equal(outcome.kind, "ready");
    assert.equal(outcome.kind === "ready" && outcome.item.committedTick, committedTick);
  });

  it("returns missing_result when the worker result cannot be loaded", async () => {
    const outcome = await reloadSimulationWorkerPendingRecoveryItem({
      retryState: retryStateFixture(),
      stores: storesFixture({ result: null })
    });

    assert.equal(outcome.kind, "missing_result");
  });

  it("returns missing_run when run evidence cannot be loaded", async () => {
    const outcome = await reloadSimulationWorkerPendingRecoveryItem({
      retryState: retryStateFixture(),
      stores: storesFixture({ run: null })
    });

    assert.equal(outcome.kind, "missing_run");
    assert.equal(outcome.kind === "missing_run" && outcome.result.resultId, "result-one");
  });

  it("preserves batch order", async () => {
    const outcomes = await reloadSimulationWorkerPendingRecoveryBatch({
      retryStates: [
        retryStateFixture({ resultId: "result-one" }),
        retryStateFixture({ resultId: "missing-result" }),
        retryStateFixture({ resultId: "result-two" })
      ],
      stores: storesFixture({
        results: new Map([
          ["result-one", resultRecordFixture({ resultId: "result-one" })],
          ["result-two", resultRecordFixture({ resultId: "result-two" })]
        ])
      })
    });

    assert.deepEqual(outcomes.map((outcome) => outcome.kind), ["ready", "missing_result", "ready"]);
  });

  it("propagates tenant scope through result, run, and committed tick reloads", async () => {
    const observed: unknown[] = [];
    const scope = { organizationId: "org-a", spaceId: "space-a" };

    const outcome = await reloadSimulationWorkerPendingRecoveryItem({
      retryState: retryStateFixture(),
      scope,
      stores: {
        committedTicks: {
          async getCommittedTick(_runId, _tickIndex, actualScope) {
            observed.push(actualScope);
            return committedTickFixture();
          }
        },
        results: {
          async getResult(_resultId, actualScope) {
            observed.push(actualScope);
            return resultRecordFixture();
          }
        },
        runs: {
          async getRun(_runId, actualScope) {
            observed.push(actualScope);
            return runFixture({ currentTick: 1 });
          }
        }
      }
    });

    assert.equal(outcome.kind, "ready");
    assert.deepEqual(observed, [scope, scope, scope]);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function storesFixture(options: Partial<{
  committedTick: Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">;
  result: SimulationWorkerResultRecord | null;
  results: Map<string, SimulationWorkerResultRecord>;
  run: SimulationRun | null;
}> = {}): {
  committedTicks: { getCommittedTick(runId: string, tickIndex: number): Promise<Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> | undefined> };
  results: Pick<SimulationWorkerResultStore, "getResult">;
  runs: Pick<SimulationStore, "getRun">;
} {
  const results = options.results ?? new Map([
    ["result-one", options.result === undefined ? resultRecordFixture() : options.result]
  ].filter((entry): entry is [string, SimulationWorkerResultRecord] => entry[1] !== null));
  return {
    committedTicks: {
      async getCommittedTick() {
        return options.committedTick;
      }
    },
    results: {
      async getResult(resultId) {
        return results.get(resultId) ?? null;
      }
    },
    runs: {
      async getRun() {
        return options.run === undefined ? runFixture() : options.run;
      }
    }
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

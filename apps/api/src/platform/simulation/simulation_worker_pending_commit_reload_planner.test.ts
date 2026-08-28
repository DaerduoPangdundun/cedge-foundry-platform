import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun
} from "#shared/simulation";
import {
  planSimulationWorkerPendingRecoveryReloadOutcomes
} from "./simulation_worker_pending_commit_reload_planner.js";
import type {
  SimulationWorkerPendingRecoveryRetryState
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerPendingRecoveryReloadOutcome
} from "./simulation_worker_pending_commit_reload.js";
import type {
  SimulationWorkerResultRecord
} from "./simulation_worker_store.js";

describe("simulation worker pending recovery reload-to-planner adapter", () => {
  it("plans ready reload outcomes through the scheduler planner", () => {
    const batch = planSimulationWorkerPendingRecoveryReloadOutcomes({
      limit: 10,
      reloadOutcomes: [
        readyReloadOutcome({ result: resultRecordFixture({ tickIndex: 2 }), run: runFixture({ currentTick: 1 }) }),
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-two", tickIndex: 4 }), run: runFixture({ currentTick: 1 }) })
      ]
    });

    assert.deepEqual(batch.workItems.map((item) => item.kind), ["replay_then_recover", "wait_for_prior_tick"]);
    assert.equal(batch.plannedCount, 2);
    assert.equal(batch.skippedByLimit, 0);
    assert.equal(batch.reloadSkips.length, 0);
  });

  it("preserves ready item order and bounds by limit", () => {
    const batch = planSimulationWorkerPendingRecoveryReloadOutcomes({
      limit: 2,
      reloadOutcomes: [
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-one", tickIndex: 1 }) }),
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-two", tickIndex: 2 }) }),
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-three", tickIndex: 3 }) })
      ]
    });

    assert.deepEqual(batch.workItems.map((item) => item.result.resultId), ["result-one", "result-two"]);
    assert.equal(batch.plannedCount, 3);
    assert.equal(batch.skippedByLimit, 1);
  });

  it("keeps non-ready reload outcomes as reload skips", () => {
    const result = resultRecordFixture();
    const run = runFixture({ runId: "other-run" });
    const batch = planSimulationWorkerPendingRecoveryReloadOutcomes({
      limit: 10,
      reloadOutcomes: [
        { kind: "missing_result", retryState: retryStateFixture({ resultId: "missing-result" }) },
        { kind: "missing_run", result, retryState: retryStateFixture() },
        { kind: "run_mismatch", result, retryState: retryStateFixture(), run }
      ]
    });

    assert.deepEqual(batch.reloadSkips.map((skip) => skip.reason), ["missing_result", "missing_run", "run_mismatch"]);
    assert.equal(batch.reloadSkips[1].reason === "missing_run" && batch.reloadSkips[1].result, result);
    assert.equal(batch.reloadSkips[2].reason === "run_mismatch" && batch.reloadSkips[2].run, run);
    assert.equal(batch.workItems.length, 0);
  });

  it("does not let reload skips consume planner limit", () => {
    const batch = planSimulationWorkerPendingRecoveryReloadOutcomes({
      limit: 1,
      reloadOutcomes: [
        { kind: "missing_result", retryState: retryStateFixture({ resultId: "missing-result" }) },
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-one" }) }),
        { kind: "missing_result", retryState: retryStateFixture({ resultId: "missing-result-two" }) }
      ]
    });

    assert.deepEqual(batch.workItems.map((item) => item.result.resultId), ["result-one"]);
    assert.deepEqual(batch.reloadSkips.map((skip) => skip.reason), ["missing_result", "missing_result"]);
    assert.equal(batch.skippedByLimit, 0);
  });

  it("returns no work for non-positive limit while still reporting reload skips", () => {
    const batch = planSimulationWorkerPendingRecoveryReloadOutcomes({
      limit: 0,
      reloadOutcomes: [
        readyReloadOutcome({ result: resultRecordFixture({ resultId: "result-one" }) }),
        { kind: "missing_result", retryState: retryStateFixture({ resultId: "missing-result" }) }
      ]
    });

    assert.equal(batch.workItems.length, 0);
    assert.equal(batch.reloadSkips.length, 1);
    assert.equal(batch.plannedCount, 1);
    assert.equal(batch.skippedByLimit, 1);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";

function readyReloadOutcome(options: {
  result?: SimulationWorkerResultRecord;
  run?: SimulationRun;
} = {}): SimulationWorkerPendingRecoveryReloadOutcome {
  return {
    item: {
      result: options.result ?? resultRecordFixture(),
      run: options.run ?? runFixture()
    },
    kind: "ready",
    retryState: retryStateFixture({ resultId: options.result?.resultId ?? "result-one" })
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

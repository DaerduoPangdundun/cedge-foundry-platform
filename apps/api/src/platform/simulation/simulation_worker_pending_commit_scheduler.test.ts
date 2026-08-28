import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun,
  SimulationTick
} from "#shared/simulation";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  planSimulationWorkerPendingCommitRecoveryBatch,
  planSimulationWorkerPendingCommitRecoveryItem
} from "./simulation_worker_pending_commit_scheduler.js";

describe("simulation worker pending commit scheduler planner", () => {
  it("schedules the next tick for replay before recovery", () => {
    const work = planSimulationWorkerPendingCommitRecoveryItem({
      result: resultRecordFixture({ tickIndex: 2 }),
      run: runFixture({ currentTick: 1 })
    });

    assert.equal(work.kind, "replay_then_recover");
    assert.equal(work.kind === "replay_then_recover" && work.run.currentTick, 1);
  });

  it("schedules past or current ticks for ledger evidence recovery", () => {
    const committedTick = committedTickFixture({ tickIndex: 2 });

    const work = planSimulationWorkerPendingCommitRecoveryItem({
      committedTick,
      result: resultRecordFixture({ tickIndex: 2 }),
      run: runFixture({ currentTick: 2 })
    });

    assert.equal(work.kind, "recover_from_ledger_evidence");
    assert.equal(work.kind === "recover_from_ledger_evidence" && work.committedTick, committedTick);
  });

  it("waits when the result is ahead of the next recoverable tick", () => {
    const work = planSimulationWorkerPendingCommitRecoveryItem({
      result: resultRecordFixture({ tickIndex: 5 }),
      run: runFixture({ currentTick: 2 })
    });

    assert.equal(work.kind, "wait_for_prior_tick");
    assert.equal(work.kind === "wait_for_prior_tick" && work.currentTick, 2);
  });

  it("makes missing run evidence explicit", () => {
    const work = planSimulationWorkerPendingCommitRecoveryItem({
      result: resultRecordFixture()
    });

    assert.equal(work.kind, "missing_run_evidence");
  });

  it("treats run identity mismatch as a conflict", () => {
    const work = planSimulationWorkerPendingCommitRecoveryItem({
      result: resultRecordFixture({ runId: "run-one" }),
      run: runFixture({ runId: "run-two" })
    });

    assert.equal(work.kind, "conflict");
    assert.equal(work.kind === "conflict" && work.reason, "run_mismatch");
  });

  it("skips records that are no longer pending ready results", () => {
    const work = planSimulationWorkerPendingCommitRecoveryItem({
      result: resultRecordFixture({
        decisionKind: "not_ready",
        status: "not_ready"
      }),
      run: runFixture()
    });

    assert.equal(work.kind, "skip");
    assert.equal(work.kind === "skip" && work.reason, "not_pending_commit");
  });

  it("preserves input order and bounds batch size", () => {
    const work = planSimulationWorkerPendingCommitRecoveryBatch({
      items: [
        { result: resultRecordFixture({ resultId: "result-one", tickIndex: 1 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-two", tickIndex: 2 }), run: runFixture({ currentTick: 0 }) },
        { result: resultRecordFixture({ resultId: "result-three", tickIndex: 3 }), run: runFixture({ currentTick: 0 }) }
      ],
      limit: 2
    });
    const empty = planSimulationWorkerPendingCommitRecoveryBatch({
      items: [{ result: resultRecordFixture(), run: runFixture() }],
      limit: 0
    });

    assert.deepEqual(work.map((item) => item.result.resultId), ["result-one", "result-two"]);
    assert.deepEqual(work.map((item) => item.kind), ["replay_then_recover", "wait_for_prior_tick"]);
    assert.equal(empty.length, 0);
  });
});

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: "2026-06-25T00:01:00.000Z",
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
    createdAt: "2026-06-25T00:00:00.000Z",
    currentTick: 0,
    parameters: {},
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: "2026-06-25T00:00:00.000Z" },
    status: "running",
    updatedAt: "2026-06-25T00:00:00.000Z",
    ...patch
  };
}

function committedTickFixture(
  patch: Partial<Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex">> = {}
): Pick<SimulationTick, "diagnostics" | "runId" | "tickIndex"> {
  return {
    diagnostics: [{
      code: "worker.output_hash",
      message: "output hash",
      outputHash: "sha256:output-one",
      severity: "info",
      source: "worker"
    }],
    runId: "run-one",
    tickIndex: 1,
    ...patch
  };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import {
  normalizeSimulationWorkerResultEnvelope,
  type NormalizedSimulationWorkerResultEnvelope
} from "./simulation_worker_contract.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  resolveSimulationWorkerOutputReplay
} from "./simulation_worker_output_replay.js";

describe("simulation worker output replay adapter", () => {
  it("returns a ready decision for matching pending output replay on the next tick", () => {
    const replayedResult = replayedResultFixture();
    const outcome = resolveSimulationWorkerOutputReplay({
      replayedResult,
      result: resultRecordFixture({ outputHash: replayedResult.outputHash }),
      run: runFixture()
    });

    assert.equal(outcome.kind, "ready");
    assert.equal(outcome.kind === "ready" && outcome.decision.outputHash, replayedResult.outputHash);
  });

  it("returns mismatch when replay evidence does not match the pending result", () => {
    const replayedResult = replayedResultFixture();

    assert.equal(mismatchReason(resultRecordFixture({ jobId: "job-two", outputHash: replayedResult.outputHash }), replayedResult), "job_mismatch");
    assert.equal(mismatchReason(resultRecordFixture({ runId: "run-two", outputHash: replayedResult.outputHash }), replayedResult), "run_mismatch");
    assert.equal(mismatchReason(resultRecordFixture({ outputHash: replayedResult.outputHash, tickIndex: 2 }), replayedResult), "tick_mismatch");
    assert.equal(mismatchReason(resultRecordFixture({ outputHash: "sha256:other" }), replayedResult), "output_hash_mismatch");
  });

  it("returns not_ready for replayed output that is not the next tick", () => {
    const replayedResult = replayedResultFixture({ tickIndex: 2 });
    const outcome = resolveSimulationWorkerOutputReplay({
      replayedResult,
      result: resultRecordFixture({
        outputHash: replayedResult.outputHash,
        tickIndex: 2
      }),
      run: runFixture()
    });

    assert.equal(outcome.kind, "not_ready");
    assert.equal(outcome.kind === "not_ready" && outcome.decision.kind, "not_ready");
  });

  it("returns not_ready for failed replayed output", () => {
    const replayedResult = replayedResultFixture({
      events: [],
      metrics: [],
      statePatches: [],
      status: "failed"
    });
    const outcome = resolveSimulationWorkerOutputReplay({
      replayedResult,
      result: resultRecordFixture({ outputHash: replayedResult.outputHash }),
      run: runFixture()
    });

    assert.equal(outcome.kind, "not_ready");
    assert.equal(outcome.kind === "not_ready" && outcome.decision.kind, "failed_result");
  });

  it("skips non pending result records", () => {
    const replayedResult = replayedResultFixture();
    const outcome = resolveSimulationWorkerOutputReplay({
      replayedResult,
      result: resultRecordFixture({
        outputHash: replayedResult.outputHash,
        status: "committed"
      }),
      run: runFixture()
    });

    assert.equal(outcome.kind, "skipped");
  });
});

function mismatchReason(
  result: SimulationWorkerResultRecord,
  replayedResult: NormalizedSimulationWorkerResultEnvelope
): string | undefined {
  const outcome = resolveSimulationWorkerOutputReplay({
    replayedResult,
    result,
    run: runFixture()
  });
  return outcome.kind === "mismatch" ? outcome.reason : undefined;
}

function replayedResultFixture(
  patch: Partial<Parameters<typeof normalizeSimulationWorkerResultEnvelope>[0]> = {}
): NormalizedSimulationWorkerResultEnvelope {
  return normalizeSimulationWorkerResultEnvelope({
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 1 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  }, {
    jobId: patch.jobId ?? "job-one",
    runId: patch.runId ?? "run-one",
    tickIndex: patch.tickIndex ?? 1
  });
}

function resultRecordFixture(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: "2026-06-25T00:01:00.000Z",
    decisionKind: "ready_to_commit",
    diagnostics: [],
    jobId: "job-one",
    outputHash: replayedResultFixture().outputHash,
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

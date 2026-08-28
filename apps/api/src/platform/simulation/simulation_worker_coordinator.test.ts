import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun, SimulationTick, SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  decideSimulationWorkerResult,
  simulationWorkerCommittedOutputHashDiagnostic
} from "./simulation_worker_coordinator.js";
import { normalizeSimulationWorkerResultEnvelope } from "./simulation_worker_contract.js";

describe("simulation worker coordinator decision helper", () => {
  it("marks the next completed worker tick as ready to commit", () => {
    const result = normalizedWorkerResult();
    const decision = decideSimulationWorkerResult({
      result,
      run: runFixture({ currentTick: 0 })
    });

    assert.equal(decision.kind, "ready_to_commit");
    assert.equal(decision.outputHash, result.outputHash);
    assert.equal(decision.kind === "ready_to_commit" ? decision.runnerOutput.events[0]?.eventType : undefined, "worker.event");
  });

  it("treats a past tick with the same committed outputHash as already committed", () => {
    const result = normalizedWorkerResult();
    const decision = decideSimulationWorkerResult({
      committedTick: committedTickFixture(result.outputHash),
      result,
      run: runFixture({ currentTick: 1 })
    });

    assert.deepEqual(decision, {
      kind: "already_committed",
      outputHash: result.outputHash,
      runId: "run-one",
      tickIndex: 1
    });
  });

  it("treats a past tick with a different committed outputHash as conflict", () => {
    const result = normalizedWorkerResult();
    const decision = decideSimulationWorkerResult({
      committedTick: committedTickFixture("sha256:other"),
      result,
      run: runFixture({ currentTick: 1 })
    });

    assert.deepEqual(decision, {
      kind: "conflict",
      committedOutputHash: "sha256:other",
      outputHash: result.outputHash,
      reason: "hash_mismatch",
      runId: "run-one",
      tickIndex: 1
    });
  });

  it("treats a past tick without committed hash evidence as conflict", () => {
    const result = normalizedWorkerResult();
    const decision = decideSimulationWorkerResult({
      committedTick: committedTickFixture(undefined),
      result,
      run: runFixture({ currentTick: 1 })
    });

    assert.equal(decision.kind, "conflict");
    assert.equal(decision.kind === "conflict" ? decision.reason : undefined, "past_tick_without_evidence");
  });

  it("ignores committed hash evidence from a different tick", () => {
    const result = normalizedWorkerResult();
    const decision = decideSimulationWorkerResult({
      committedTick: {
        ...committedTickFixture(result.outputHash),
        tickIndex: 2
      },
      result,
      run: runFixture({ currentTick: 1 })
    });

    assert.equal(decision.kind, "conflict");
    assert.equal(decision.kind === "conflict" ? decision.reason : undefined, "past_tick_without_evidence");
  });

  it("marks future worker ticks as not ready", () => {
    const result = normalizedWorkerResult({ tickIndex: 3 });
    const decision = decideSimulationWorkerResult({
      result,
      run: runFixture({ currentTick: 1 })
    });

    assert.deepEqual(decision, {
      kind: "not_ready",
      currentTick: 1,
      outputHash: result.outputHash,
      reason: "future_tick",
      runId: "run-one",
      tickIndex: 3
    });
  });

  it("keeps failed worker results out of the commit-ready path", () => {
    const result = normalizedWorkerResult({
      diagnostics: ["worker failed"],
      events: [],
      status: "failed"
    });
    const decision = decideSimulationWorkerResult({
      result,
      run: runFixture({ currentTick: 0 })
    });

    assert.equal(decision.kind, "failed_result");
    assert.deepEqual(decision.kind === "failed_result" ? decision.runnerOutput.events : undefined, []);
    assert.equal(decision.kind === "failed_result" ? decision.runnerOutput.diagnostics.length : undefined, 1);
  });
});

function normalizedWorkerResult(patch: Partial<SimulationWorkerResultEnvelope> = {}) {
  return normalizeSimulationWorkerResultEnvelope(workerResult(patch), {
    jobId: patch.jobId ?? "job-one",
    runId: patch.runId ?? "run-one",
    tickIndex: patch.tickIndex ?? 1
  });
}

function workerResult(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
  return {
    jobId: "job-one",
    runId: "run-one",
    tickIndex: 1,
    status: "completed",
    workerVersion: "worker-v1",
    events: [{ eventType: "worker.event" }],
    metrics: [],
    statePatches: [],
    diagnostics: [],
    ...patch
  };
}

function committedTickFixture(outputHash: string | undefined): Pick<SimulationTick, "runId" | "tickIndex" | "diagnostics"> {
  return {
    runId: "run-one",
    tickIndex: 1,
    diagnostics: outputHash === undefined ? [] : [simulationWorkerCommittedOutputHashDiagnostic(outputHash)]
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): Pick<SimulationRun, "runId" | "currentTick"> {
  return {
    runId: "run-one",
    currentTick: 0,
    ...patch
  };
}

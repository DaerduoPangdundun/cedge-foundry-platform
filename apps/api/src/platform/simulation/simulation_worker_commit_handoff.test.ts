import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import type { SimulationWorkerReadyToCommitDecision } from "./simulation_worker_coordinator.js";
import type { SimulationWorkerResultRecord } from "./simulation_worker_store.js";
import {
  prepareSimulationWorkerCommitHandoff,
  simulationWorkerRunnerOutputWithCommitEvidence
} from "./simulation_worker_commit_handoff.js";

describe("simulation worker commit handoff", () => {
  it("creates a transient handoff for a pending ready result", () => {
    const decision = readyDecision();
    const handoff = prepareSimulationWorkerCommitHandoff({
      decision,
      result: resultRecord(),
      run: runFixture()
    });

    assert.equal(handoff.expectedCurrentTick, 0);
    assert.equal(handoff.resultId, "result-one");
    assert.equal(handoff.jobId, "job-one");
    assert.equal(handoff.outputHash, "sha256:one");
    assert.equal(handoff.runnerOutput.events[0]?.eventType, "worker.event");
    assert.equal(handoff.runnerOutput.diagnostics.length, 1);
    assert.equal(decision.runnerOutput.diagnostics.length, 0);
  });

  it("does not duplicate existing output hash diagnostics", () => {
    const output = simulationWorkerRunnerOutputWithCommitEvidence({
      diagnostics: [{
        code: "worker.output_hash",
        message: "worker result committed",
        outputHash: "sha256:one",
        severity: "info",
        source: "worker"
      }],
      events: [],
      metrics: [],
      statePatches: []
    }, "sha256:one");

    assert.equal(output.diagnostics.length, 1);
  });

  it("appends the requested evidence when a different diagnostic hash exists", () => {
    const output = simulationWorkerRunnerOutputWithCommitEvidence({
      diagnostics: [{
        code: "worker.output_hash",
        message: "other worker result committed",
        outputHash: "sha256:other",
        severity: "info",
        source: "worker"
      }],
      events: [],
      metrics: [],
      statePatches: []
    }, "sha256:one");

    assert.equal(output.diagnostics.length, 2);
    assert.equal(output.diagnostics.some((diagnostic) => {
      return typeof diagnostic === "object" && diagnostic.outputHash === "sha256:one";
    }), true);
  });

  it("rejects non pending commit results", () => {
    assert.throws(
      () => prepareSimulationWorkerCommitHandoff({
        decision: readyDecision(),
        result: resultRecord({ status: "committed" }),
        run: runFixture()
      }),
      /simulation worker result is not pending commit/
    );
  });

  it("rejects identity mismatches before building a handoff", () => {
    assert.throws(
      () => prepareSimulationWorkerCommitHandoff({
        decision: readyDecision({ runId: "run-two" }),
        result: resultRecord(),
        run: runFixture()
      }),
      /simulation worker commit handoff identity mismatch/
    );

    assert.throws(
      () => prepareSimulationWorkerCommitHandoff({
        decision: readyDecision({ outputHash: "sha256:two" }),
        result: resultRecord(),
        run: runFixture()
      }),
      /simulation worker commit handoff output hash mismatch/
    );
  });

  it("rejects stale or future ticks", () => {
    assert.throws(
      () => prepareSimulationWorkerCommitHandoff({
        decision: readyDecision(),
        result: resultRecord(),
        run: runFixture({ currentTick: 1 })
      }),
      /simulation worker commit handoff is not next tick/
    );

    assert.throws(
      () => prepareSimulationWorkerCommitHandoff({
        decision: readyDecision({ tickIndex: 3 }),
        result: resultRecord({ tickIndex: 3 }),
        run: runFixture()
      }),
      /simulation worker commit handoff is not next tick/
    );
  });
});

function resultRecord(patch: Partial<SimulationWorkerResultRecord> = {}): SimulationWorkerResultRecord {
  return {
    createdAt: "2026-06-25T00:00:00.000Z",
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

function readyDecision(
  patch: Partial<Pick<SimulationWorkerReadyToCommitDecision, "outputHash" | "runId" | "tickIndex">> = {}
): SimulationWorkerReadyToCommitDecision {
  return {
    kind: "ready_to_commit",
    outputHash: patch.outputHash ?? "sha256:one",
    runId: patch.runId ?? "run-one",
    runnerOutput: {
      diagnostics: [],
      events: [{ eventType: "worker.event" }],
      metrics: [],
      statePatches: []
    },
    tickIndex: patch.tickIndex ?? 1
  };
}

function runFixture(patch: Partial<Pick<SimulationRun, "currentTick" | "runId">> = {}): Pick<SimulationRun, "currentTick" | "runId"> {
  return {
    currentTick: 0,
    runId: "run-one",
    ...patch
  };
}

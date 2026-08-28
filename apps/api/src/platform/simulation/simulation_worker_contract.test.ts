import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  normalizeSimulationWorkerResultEnvelope,
  simulationWorkerResultToTickRunnerOutput
} from "./simulation_worker_contract.js";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";

describe("simulation worker result envelope contract", () => {
  it("computes the same outputHash for the same logical output with different object key order", () => {
    const left = normalizeSimulationWorkerResultEnvelope(workerResult({
      events: [{
        eventType: "worker.event",
        payload: {
          z: 2,
          a: 1
        }
      }],
      diagnostics: ["first worker attempt"],
      durationMs: 10
    }), expectation());
    const right = normalizeSimulationWorkerResultEnvelope(workerResult({
      jobId: "job-two",
      events: [{
        eventType: "worker.event",
        payload: {
          a: 1,
          z: 2
        }
      }],
      diagnostics: ["retry with different diagnostics"],
      durationMs: 20
    }), expectation({ jobId: "job-two" }));

    assert.equal(left.outputHash, right.outputHash);
  });

  it("rejects a supplied outputHash that does not match the canonical output", () => {
    assertWorkerContractError(
      () => normalizeSimulationWorkerResultEnvelope(workerResult({
        outputHash: "sha256:not-the-output"
      }), expectation()),
      "simulation worker output hash mismatch"
    );
  });

  it("rejects run or tick mismatches before output conversion", () => {
    assertWorkerContractError(
      () => normalizeSimulationWorkerResultEnvelope(workerResult({
        runId: "other-run"
      }), expectation()),
      "simulation worker result tick mismatch"
    );
    assertWorkerContractError(
      () => normalizeSimulationWorkerResultEnvelope(workerResult({
        tickIndex: 2
      }), expectation()),
      "simulation worker result tick mismatch"
    );
  });

  it("rejects failed worker results that include ledger output", () => {
    assertWorkerContractError(
      () => normalizeSimulationWorkerResultEnvelope(workerResult({
        status: "failed",
        events: [{ eventType: "worker.should_not_commit" }]
      }), expectation()),
      "failed simulation worker result cannot include ledger output"
    );
  });

  it("converts completed worker results to runner output with hash evidence", () => {
    const result = normalizeSimulationWorkerResultEnvelope(workerResult({
      inputHash: "sha256:input",
      diagnostics: ["worker completed"],
      events: [{ eventType: "worker.event" }],
      metrics: [{ metricKey: "worker.metric", metricValue: 2 }],
      statePatches: [{
        objectId: "node-one",
        objectTypeId: "pipeline_node",
        state: { value: 2 }
      }],
      durationMs: 12
    }), expectation());

    const output = simulationWorkerResultToTickRunnerOutput(result);

    assert.deepEqual(output.events.map((event) => event.eventType), ["worker.event"]);
    assert.deepEqual(output.metrics.map((metric) => metric.metricKey), ["worker.metric"]);
    assert.deepEqual(output.statePatches.map((state) => state.objectId), ["node-one"]);
    assert.equal(typeof output.diagnostics[0], "object");
    assert.equal(typeof output.diagnostics[0] === "object" ? output.diagnostics[0].workerVersion : undefined, "worker-v1");
    assert.equal(typeof output.diagnostics[0] === "object" ? output.diagnostics[0].outputHash : undefined, result.outputHash);
  });
});

function assertWorkerContractError(run: () => unknown, message: string): void {
  assert.throws(
    run,
    (error: unknown) => {
      assert.ok(error instanceof SimulationServiceError);
      assert.equal(error.status, 409);
      assert.equal(error.message, message);
      return true;
    }
  );
}

function expectation(patch: Partial<{ jobId: string; runId: string; tickIndex: number }> = {}) {
  return {
    jobId: "job-one",
    runId: "run-one",
    tickIndex: 1,
    ...patch
  };
}

function workerResult(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
  return {
    jobId: "job-one",
    runId: "run-one",
    tickIndex: 1,
    status: "completed",
    workerVersion: "worker-v1",
    events: [],
    metrics: [],
    statePatches: [],
    diagnostics: [],
    ...patch
  };
}

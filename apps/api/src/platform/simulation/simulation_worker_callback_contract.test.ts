import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  callbackExpectationFromRouteParams,
  normalizeSimulationWorkerCallbackRequest
} from "./simulation_worker_callback_contract.js";

describe("simulation worker callback request contract", () => {
  it("normalizes path params into a worker result expectation", () => {
    const expectation = callbackExpectationFromRouteParams({
      jobId: " job-one ",
      runId: " run-one ",
      tickIndex: "1"
    });

    assert.deepEqual(expectation, {
      jobId: "job-one",
      runId: "run-one",
      tickIndex: 1
    });
  });

  it("normalizes the worker result body and computes outputHash", () => {
    const callback = normalizeSimulationWorkerCallbackRequest({
      actor: " worker-runtime ",
      body: workerResult(),
      leaseOwner: " worker-one ",
      leaseToken: " lease-token ",
      params: {
        jobId: "job-one",
        runId: "run-one",
        tickIndex: 1
      },
      receivedAt: "2026-06-25T00:00:00.000Z"
    });

    assert.equal(callback.actor, "worker-runtime");
    assert.equal(callback.leaseOwner, "worker-one");
    assert.equal(callback.leaseToken, "lease-token");
    assert.equal(callback.result.jobId, "job-one");
    assert.equal(callback.result.runId, "run-one");
    assert.equal(callback.result.tickIndex, 1);
    assert.match(callback.result.outputHash, /^sha256:[a-f0-9]{64}$/);
    assert.equal(Object.prototype.hasOwnProperty.call(callback, "commitTick"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(callback, "resultStore"), false);
  });

  it("rejects invalid callback path params before route registration exists", () => {
    assert.throws(
      () => callbackExpectationFromRouteParams({
        jobId: "",
        runId: "run-one",
        tickIndex: 1
      }),
      /simulation worker callback jobId is required/
    );

    assert.throws(
      () => callbackExpectationFromRouteParams({
        jobId: "job-one",
        runId: "run-one",
        tickIndex: "0"
      }),
      /simulation worker callback tickIndex must be a positive integer/
    );
  });

  it("rejects worker result job run or tick mismatches", () => {
    assert.throws(
      () => normalizeSimulationWorkerCallbackRequest({
        body: workerResult({ jobId: "job-two" }),
        params: {
          jobId: "job-one",
          runId: "run-one",
          tickIndex: 1
        },
        receivedAt: "2026-06-25T00:00:00.000Z"
      }),
      /simulation worker result job mismatch/
    );

    assert.throws(
      () => normalizeSimulationWorkerCallbackRequest({
        body: workerResult({ tickIndex: 2 }),
        params: {
          jobId: "job-one",
          runId: "run-one",
          tickIndex: 1
        },
        receivedAt: "2026-06-25T00:00:00.000Z"
      }),
      /simulation worker result tick mismatch/
    );
  });

  it("rejects supplied output hash mismatches", () => {
    assert.throws(
      () => normalizeSimulationWorkerCallbackRequest({
        body: workerResult({ outputHash: "sha256:wrong" }),
        params: {
          jobId: "job-one",
          runId: "run-one",
          tickIndex: 1
        },
        receivedAt: "2026-06-25T00:00:00.000Z"
      }),
      /simulation worker output hash mismatch/
    );
  });

  it("keeps failed result output constraints from the worker envelope contract", () => {
    assert.throws(
      () => normalizeSimulationWorkerCallbackRequest({
        body: workerResult({
          diagnostics: ["failed"],
          events: [{ eventType: "should.not.commit" }],
          status: "failed"
        }),
        params: {
          jobId: "job-one",
          runId: "run-one",
          tickIndex: 1
        },
        receivedAt: "2026-06-25T00:00:00.000Z"
      }),
      /failed simulation worker result cannot include ledger output/
    );
  });
});

function workerResult(patch: Partial<SimulationWorkerResultEnvelope> = {}): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { value: 1 } }],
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
  };
}

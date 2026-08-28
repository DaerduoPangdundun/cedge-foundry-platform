import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  matchSimulationWorkerCallbackRoute,
  simulationWorkerCallbackProjectScope
} from "./simulation_worker_callback_route_contract.js";

describe("simulation worker callback route contract", () => {
  it("matches the future callback path as a write-scoped simulation route", () => {
    const match = matchSimulationWorkerCallbackRoute("POST", url(
      "/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one&resourceId=resource-one&resourceType=simulation-sandbox"
    ));

    assert.deepEqual(match?.params, {
      jobId: "job-one",
      runId: "run-one",
      tickIndex: "1"
    });
    assert.equal(match?.accessMode, "write");
    assert.equal(match?.area, "simulation");
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
    assert.equal(Object.prototype.hasOwnProperty.call(match ?? {}, "commitTick"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(match ?? {}, "simulation"), false);
  });

  it("returns null for unrelated simulation paths", () => {
    assert.equal(matchSimulationWorkerCallbackRoute("POST", url("/api/simulation-runs/run-one/ticks")), null);
    assert.equal(matchSimulationWorkerCallbackRoute("POST", url("/api/simulations/capabilities")), null);
  });

  it("rejects non-POST requests with route error mapping", () => {
    assert.throws(
      () => matchSimulationWorkerCallbackRoute("GET", url("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result")),
      /simulation worker callback requires POST/
    );
    try {
      matchSimulationWorkerCallbackRoute("GET", url("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result"));
      assert.fail("expected route error");
    } catch (error) {
      assert.equal(routeErrorStatus(error), 405);
      assert.deepEqual(routeErrorBody(error), { error: "simulation worker callback requires POST" });
    }
  });

  it("keeps authenticated callbacks on the same projectId gate as simulation writes", () => {
    assert.deepEqual(
      simulationWorkerCallbackProjectScope(url("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one"), true),
      { projectId: "project-one" }
    );

    assert.throws(
      () => simulationWorkerCallbackProjectScope(url("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result"), true),
      /simulation write access requires projectId/
    );
  });

  it("does not require projectId before auth is attached", () => {
    assert.deepEqual(
      simulationWorkerCallbackProjectScope(url("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result"), false),
      {}
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { matchSimulationWorkerJobEnqueueRoute } from "./simulation_worker_job_enqueue_route_contract.js";

describe("simulation worker job enqueue route contract", () => {
  it("matches the run-scoped worker job enqueue route as write-scoped simulation access", () => {
    const match = matchSimulationWorkerJobEnqueueRoute("POST", url(
      "/api/simulation-runs/run-one/worker-jobs/enqueue?projectId=project-one&resourceId=resource-one&resourceType=simulation-sandbox"
    ));

    assert.equal(match?.accessMode, "write");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.params.runId, "run-one");
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
  });

  it("returns null for unrelated simulation paths", () => {
    assert.equal(matchSimulationWorkerJobEnqueueRoute("POST", url("/api/simulation-runs/run-one/worker-jobs")), null);
    assert.equal(matchSimulationWorkerJobEnqueueRoute("POST", url("/api/simulation-workers/jobs/claim")), null);
  });

  it("rejects non-POST requests with route error mapping", () => {
    try {
      matchSimulationWorkerJobEnqueueRoute("GET", url("/api/simulation-runs/run-one/worker-jobs/enqueue"));
      assert.fail("expected route error");
    } catch (error) {
      assert.equal(routeErrorStatus(error), 405);
      assert.deepEqual(routeErrorBody(error), { error: "simulation worker job enqueue requires POST" });
    }
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

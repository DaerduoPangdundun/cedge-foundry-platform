import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { matchSimulationWorkerClaimRoute } from "./simulation_worker_claim_route_contract.js";

describe("simulation worker claim route contract", () => {
  it("matches the worker claim route as write-scoped simulation access", () => {
    const match = matchSimulationWorkerClaimRoute("POST", url(
      "/api/simulation-workers/jobs/claim?projectId=project-one&resourceId=resource-one&resourceType=simulation-sandbox"
    ));

    assert.equal(match?.accessMode, "write");
    assert.equal(match?.area, "simulation");
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
  });

  it("returns null for unrelated worker paths", () => {
    assert.equal(matchSimulationWorkerClaimRoute("POST", url("/api/simulation-workers/jobs")), null);
    assert.equal(matchSimulationWorkerClaimRoute("POST", url("/api/simulations/capabilities")), null);
  });

  it("rejects non-POST requests with route error mapping", () => {
    try {
      matchSimulationWorkerClaimRoute("GET", url("/api/simulation-workers/jobs/claim"));
      assert.fail("expected route error");
    } catch (error) {
      assert.equal(routeErrorStatus(error), 405);
      assert.deepEqual(routeErrorBody(error), { error: "simulation worker claim requires POST" });
    }
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

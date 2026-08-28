import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSimulationWorkerJobQueryRoute } from "./simulation_worker_job_query_route_contract.js";

describe("simulation worker job query route contract", () => {
  it("matches the run-scoped worker job list route as read-scoped simulation access", () => {
    const match = matchSimulationWorkerJobQueryRoute("GET", url(
      "/api/simulation-runs/run-one/worker-jobs?projectId=project-one&resourceId=resource-one&resourceType=simulation-sandbox"
    ));

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "list");
    assert.deepEqual(match?.params, { runId: "run-one" });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
  });

  it("matches the run-scoped worker job get route", () => {
    const match = matchSimulationWorkerJobQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/worker-jobs/job-one?projectId=project-one")
    );

    assert.equal(match?.kind, "get");
    assert.deepEqual(match?.params, {
      jobId: "job-one",
      runId: "run-one"
    });
  });

  it("returns null for unrelated simulation paths", () => {
    assert.equal(matchSimulationWorkerJobQueryRoute("GET", url("/api/simulation-runs/run-one")), null);
    assert.equal(matchSimulationWorkerJobQueryRoute("GET", url("/api/simulation-workers/jobs/claim")), null);
  });

  it("ignores non-GET requests so sibling worker routes can own them", () => {
    assert.equal(matchSimulationWorkerJobQueryRoute("POST", url("/api/simulation-runs/run-one/worker-jobs")), null);
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

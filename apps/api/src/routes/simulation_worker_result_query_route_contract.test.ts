import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSimulationWorkerResultQueryRoute } from "./simulation_worker_result_query_route_contract.js";

describe("simulation worker result query route contract", () => {
  it("matches the job-scoped worker result list route as read-scoped simulation access", () => {
    const match = matchSimulationWorkerResultQueryRoute("GET", url(
      "/api/simulation-runs/run-one/worker-jobs/job-one/results?projectId=project-one&resourceId=resource-one&resourceType=simulation-sandbox"
    ));

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "list_job");
    assert.deepEqual(match?.params, {
      jobId: "job-one",
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
  });

  it("matches the tick-scoped worker result list route", () => {
    const match = matchSimulationWorkerResultQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/ticks/1/worker-results?projectId=project-one")
    );

    assert.equal(match?.kind, "list_tick");
    assert.deepEqual(match?.params, {
      runId: "run-one",
      tickIndex: 1
    });
  });

  it("matches the run-scoped worker result get route", () => {
    const match = matchSimulationWorkerResultQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/worker-results/result-one?projectId=project-one")
    );

    assert.equal(match?.kind, "get");
    assert.deepEqual(match?.params, {
      resultId: "result-one",
      runId: "run-one"
    });
  });

  it("returns null for unrelated simulation paths and non-GET requests", () => {
    assert.equal(matchSimulationWorkerResultQueryRoute("GET", url("/api/simulation-runs/run-one")), null);
    assert.equal(
      matchSimulationWorkerResultQueryRoute("POST", url("/api/simulation-runs/run-one/worker-jobs/job-one/results")),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

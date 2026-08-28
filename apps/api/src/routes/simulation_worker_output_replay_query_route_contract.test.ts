import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationWorkerOutputReplayQueryRoute
} from "./simulation_worker_output_replay_query_route_contract.js";

describe("simulation worker output replay query route contract", () => {
  it("matches the run-scoped worker output replay evidence route as read-scoped simulation access", () => {
    const match = matchSimulationWorkerOutputReplayQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/worker-results/result-one/output-replay?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "get");
    assert.deepEqual(match?.params, {
      resultId: "result-one",
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one"
    });
  });

  it("returns null for unrelated paths and non-GET requests", () => {
    assert.equal(
      matchSimulationWorkerOutputReplayQueryRoute("GET", url("/api/simulation-runs/run-one/worker-results/result-one")),
      null
    );
    assert.equal(
      matchSimulationWorkerOutputReplayQueryRoute(
        "POST",
        url("/api/simulation-runs/run-one/worker-results/result-one/output-replay")
      ),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

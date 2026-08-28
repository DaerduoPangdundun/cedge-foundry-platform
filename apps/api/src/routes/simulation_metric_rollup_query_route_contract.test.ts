import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationMetricRollupQueryRoute
} from "./simulation_metric_rollup_query_route_contract.js";

describe("simulation metric rollup query route contract", () => {
  it("matches the run-scoped metric rollup route as read-scoped simulation access", () => {
    const match = matchSimulationMetricRollupQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/metrics/rollup?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "rollup");
    assert.deepEqual(match?.params, {
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one"
    });
  });

  it("returns null for unrelated paths and non-GET requests", () => {
    assert.equal(
      matchSimulationMetricRollupQueryRoute("GET", url("/api/simulation-runs/run-one/metrics")),
      null
    );
    assert.equal(
      matchSimulationMetricRollupQueryRoute("POST", url("/api/simulation-runs/run-one/metrics/rollup")),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

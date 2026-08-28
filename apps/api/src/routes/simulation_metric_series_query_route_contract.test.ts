import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationMetricSeriesQueryRoute
} from "./simulation_metric_series_query_route_contract.js";

describe("simulation metric series query route contract", () => {
  it("matches the run-scoped metric series route as read-scoped simulation access", () => {
    const match = matchSimulationMetricSeriesQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/metric-series?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "series");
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
      matchSimulationMetricSeriesQueryRoute("GET", url("/api/simulation-runs/run-one/metrics/rollup")),
      null
    );
    assert.equal(
      matchSimulationMetricSeriesQueryRoute("POST", url("/api/simulation-runs/run-one/metric-series")),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

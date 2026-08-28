import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationSpatialRegionsQueryRoute
} from "./simulation_spatial_regions_query_route_contract.js";

describe("simulation spatial regions query route contract", () => {
  it("matches the run-scoped semantic regions query route as read-scoped simulation access", () => {
    const match = matchSimulationSpatialRegionsQueryRoute(
      "GET",
      url("/api/simulation-runs/run-one/spatial/regions?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "spatial_regions");
    assert.deepEqual(match?.params, {
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one"
    });
  });

  it("returns null for member paths and non-GET requests", () => {
    assert.equal(
      matchSimulationSpatialRegionsQueryRoute(
        "GET",
        url("/api/simulation-runs/run-one/spatial/regions/north/members")
      ),
      null
    );
    assert.equal(
      matchSimulationSpatialRegionsQueryRoute("POST", url("/api/simulation-runs/run-one/spatial/regions")),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

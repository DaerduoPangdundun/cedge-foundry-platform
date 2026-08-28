import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationSpatialRegionMembershipRoute
} from "./simulation_spatial_region_membership_route_contract.js";

describe("simulation spatial region membership route contract", () => {
  it("matches the run-scoped semantic region membership route as read-scoped simulation access", () => {
    const match = matchSimulationSpatialRegionMembershipRoute(
      "GET",
      url("/api/simulation-runs/run-one/spatial/regions/north/members?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "region_membership");
    assert.deepEqual(match?.params, {
      regionId: "north",
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one"
    });
  });

  it("returns null for unrelated spatial paths and non-GET requests", () => {
    assert.equal(
      matchSimulationSpatialRegionMembershipRoute("GET", url("/api/simulation-runs/run-one/spatial/regions/north")),
      null
    );
    assert.equal(
      matchSimulationSpatialRegionMembershipRoute(
        "POST",
        url("/api/simulation-runs/run-one/spatial/regions/north/members")
      ),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}

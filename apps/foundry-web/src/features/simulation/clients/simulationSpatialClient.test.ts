import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationSpatialRegionMembership,
  loadSimulationSpatialRegions,
  simulationSpatialRegionMembershipPath,
  simulationSpatialRegionsPath
} from "./simulationSpatialClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationSpatialClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the semantic region membership path with encoded path and query parameters", () => {
    expect(simulationSpatialRegionMembershipPath("run one", "north region", {
      limit: 100,
      objectTypeId: "city zone"
    })).toBe(
      "/api/simulation-runs/run%20one/spatial/regions/north%20region/members?objectTypeId=city+zone&limit=100"
    );
  });

  it("builds the semantic regions path with encoded path and query parameters", () => {
    expect(simulationSpatialRegionsPath("run one", {
      limit: 100,
      objectTypeId: "city zone"
    })).toBe(
      "/api/simulation-runs/run%20one/spatial/regions?objectTypeId=city+zone&limit=100"
    );
  });

  it("loads a shared typed semantic region membership result through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_spatial_region_membership",
        limit: 1000,
        members: [{
          objectId: "zone-north",
          objectTypeId: "city_zone",
          regionId: "north",
          tickIndex: 1,
          zoneId: "zone-north"
        }],
        regionId: "north",
        runId: "run-spatial",
        sourceStateCount: 1,
        sourceTruncated: false
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationSpatialRegionMembership(
      createProjectScopedSimulationUrl("project-one"),
      "run-spatial",
      "north"
    );

    expect(result.kind).toBe("simulation_spatial_region_membership");
    expect(result.members[0]?.objectId).toBe("zone-north");
    expect(result.sourceStateCount).toBe(1);
    expect(result.sourceTruncated).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-spatial/spatial/regions/north/members?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("loads a shared typed semantic regions result through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_spatial_regions",
        limit: 1000,
        regions: [{
          memberCount: 1,
          objectTypeIds: ["city_zone"],
          regionId: "north",
          zoneIds: ["zone-north"]
        }],
        runId: "run-spatial",
        sourceStateCount: 1,
        sourceTruncated: false
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationSpatialRegions(
      createProjectScopedSimulationUrl("project-one"),
      "run-spatial"
    );

    expect(result.kind).toBe("simulation_spatial_regions");
    expect(result.regions[0]?.regionId).toBe("north");
    expect(result.sourceStateCount).toBe(1);
    expect(result.sourceTruncated).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-spatial/spatial/regions?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects non-spatial membership responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_metric_rollup",
        points: []
      })
    })));

    await expect(loadSimulationSpatialRegionMembership(
      createProjectScopedSimulationUrl("project-one"),
      "run-spatial",
      "north"
    )).rejects.toThrow("simulation spatial client received invalid response");
  });

  it("rejects non-spatial region list responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_spatial_region_membership",
        members: []
      })
    })));

    await expect(loadSimulationSpatialRegions(
      createProjectScopedSimulationUrl("project-one"),
      "run-spatial"
    )).rejects.toThrow("simulation spatial client received invalid response");
  });
});

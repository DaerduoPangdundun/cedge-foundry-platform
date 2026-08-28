import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationObjectState } from "#shared/simulation";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  createSimulationSemanticSpatialQueryService,
  MAX_SIMULATION_SPATIAL_REGION_LIMIT
} from "./simulation_semantic_spatial_query_service.js";

describe("simulation semantic spatial query service", () => {
  it("derives region membership from bounded current simulation state", async () => {
    const store = stateStoreFixture([
      stateFixture({ objectId: "zone-a", objectTypeId: "city_zone", state: { regionId: "north", zoneId: "a" } }),
      stateFixture({ objectId: "vehicle-a", objectTypeId: "vehicle", state: { locationRef: { regionId: "north" } } }),
      stateFixture({ objectId: "zone-b", objectTypeId: "city_zone", state: { regionId: "south" } })
    ]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    const result = await service.regionMembership({
      limit: 50000,
      regionId: "north",
      runId: "run-one"
    });

    assert.equal(store.calls[0]?.limit, MAX_SIMULATION_SPATIAL_REGION_LIMIT + 1);
    assert.equal(result.sourceStateCount, 3);
    assert.equal(result.sourceTruncated, false);
    assert.deepEqual(result.members.map((member) => ({
      objectId: member.objectId,
      objectTypeId: member.objectTypeId,
      regionId: member.regionId,
      zoneId: member.zoneId
    })), [
      { objectId: "zone-a", objectTypeId: "city_zone", regionId: "north", zoneId: "a" },
      { objectId: "vehicle-a", objectTypeId: "vehicle", regionId: "north", zoneId: undefined }
    ]);
  });

  it("reports source truncation without deriving members from the sentinel state", async () => {
    const store = stateStoreFixture([
      stateFixture({ objectId: "zone-a", objectTypeId: "city_zone", state: { regionId: "north" } }),
      stateFixture({ objectId: "zone-b", objectTypeId: "city_zone", state: { regionId: "north" } }),
      stateFixture({ objectId: "zone-c", objectTypeId: "city_zone", state: { regionId: "north" } })
    ]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    const result = await service.regionMembership({
      limit: 2,
      regionId: "north",
      runId: "run-one"
    });

    assert.equal(store.calls[0]?.limit, 3);
    assert.equal(result.sourceStateCount, 2);
    assert.equal(result.sourceTruncated, true);
    assert.deepEqual(result.members.map((member) => member.objectId), ["zone-a", "zone-b"]);
  });

  it("summarizes semantic regions from bounded current simulation state", async () => {
    const store = stateStoreFixture([
      stateFixture({ objectId: "zone-a", objectTypeId: "city_zone", state: { regionId: "north", zoneId: "a" } }),
      stateFixture({ objectId: "vehicle-a", objectTypeId: "vehicle", state: { locationRef: { regionId: "north" } } }),
      stateFixture({ objectId: "zone-b", objectTypeId: "city_zone", state: { location: { regionId: "south" }, zoneId: "b" } }),
      stateFixture({ objectId: "sensor-a", objectTypeId: "sensor", state: { status: "online" } })
    ]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    const result = await service.regions({
      limit: 4,
      runId: "run-one"
    });

    assert.equal(store.calls[0]?.limit, 5);
    assert.equal(result.kind, "simulation_spatial_regions");
    assert.equal(result.sourceStateCount, 4);
    assert.equal(result.sourceTruncated, false);
    assert.deepEqual(result.regions, [{
      memberCount: 2,
      objectTypeIds: ["city_zone", "vehicle"],
      regionId: "north",
      zoneIds: ["a"]
    }, {
      memberCount: 1,
      objectTypeIds: ["city_zone"],
      regionId: "south",
      zoneIds: ["b"]
    }]);
  });

  it("reports region source truncation without deriving summaries from the sentinel state", async () => {
    const store = stateStoreFixture([
      stateFixture({ objectId: "zone-a", objectTypeId: "city_zone", state: { regionId: "north" } }),
      stateFixture({ objectId: "zone-b", objectTypeId: "city_zone", state: { regionId: "south" } }),
      stateFixture({ objectId: "zone-c", objectTypeId: "city_zone", state: { regionId: "west" } })
    ]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    const result = await service.regions({
      limit: 2,
      runId: "run-one"
    });

    assert.equal(result.sourceStateCount, 2);
    assert.equal(result.sourceTruncated, true);
    assert.deepEqual(result.regions.map((region) => region.regionId), ["north", "south"]);
  });

  it("passes object type filters through without mutating returned state", async () => {
    const state = stateFixture({
      objectId: "zone-a",
      objectTypeId: "city_zone",
      state: { regionId: "north" }
    });
    const store = stateStoreFixture([state]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    await service.regionMembership({
      objectTypeId: "city_zone",
      regionId: "north",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.deepEqual(store.calls[0]?.query, {
      objectTypeId: "city_zone"
    });
    assert.deepEqual(state.state, { regionId: "north" });
  });

  it("rejects invalid input before reading state", async () => {
    const store = stateStoreFixture([]);
    const service = createSimulationSemanticSpatialQueryService({ states: store });

    await assert.rejects(
      () => service.regionMembership({
        limit: 0,
        regionId: "north",
        runId: "run-one"
      }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    await assert.rejects(
      () => service.regionMembership({
        regionId: "",
        runId: "run-one"
      }),
      (error) => error instanceof SimulationServiceError && error.status === 400
    );
    assert.equal(store.calls.length, 0);
  });
});

function stateStoreFixture(states: SimulationObjectState[]) {
  const calls: Array<{ limit: number; query: unknown; runId: string; scope: unknown }> = [];
  return {
    calls,
    async listState(runId: string, query: unknown, limit: number, scope: unknown) {
      calls.push({ limit, query, runId, scope });
      return states.slice(0, limit).map((state) => JSON.parse(JSON.stringify(state)) as SimulationObjectState);
    }
  };
}

function stateFixture(patch: Partial<SimulationObjectState> = {}): SimulationObjectState {
  return {
    derivedMetrics: {},
    objectId: "zone-one",
    objectTypeId: "city_zone",
    runId: "run-one",
    state: {},
    tickIndex: 1,
    updatedAt: "2026-06-26T00:00:00.000Z",
    ...patch
  };
}

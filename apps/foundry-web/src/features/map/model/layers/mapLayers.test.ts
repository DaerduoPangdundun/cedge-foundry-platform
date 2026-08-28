import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState } from "../shared/mapTypes";
import {
  canSelectMapLayerObjects,
  mapLayerDisplayObjectCount,
  mapLayerObjectSetFilterExpression,
  mapLayerScopedFilterExpression,
  moveMapLayer
} from "./mapLayers";

function layer(id: string): MapLayerState {
  return {
    id: `layer-${id}`,
    name: id,
    objectType: { id } as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}

describe("map layer ordering", () => {
  it("allows selecting locked layer objects from the Layers panel", () => {
    const locked = {
      ...layer("A"),
      locked: true,
      points: [{ objectId: "object-1" }] as MapLayerState["points"]
    };
    expect(canSelectMapLayerObjects(locked)).toBe(true);
    expect(canSelectMapLayerObjects({ ...locked, visible: false })).toBe(false);
  });

  it("shows system tile coverage instead of zero deferred browser records", () => {
    const tiled = {
      ...layer("Vessel"),
      objectTileProviderStatus: "ready" as const,
      objectTileProvider: {
        coverage: { spatialObjects: 12_500 }
      } as MapLayerState["objectTileProvider"]
    };
    expect(mapLayerDisplayObjectCount(tiled)).toBe(12_500);
  });

  it("moves a layer to the target layer position", () => {
    expect(moveMapLayer(
      [layer("A"), layer("B"), layer("C")],
      "layer-C",
      "layer-A"
    ).map((candidate) => candidate.objectType.id)).toEqual(["C", "A", "B"]);
  });

  it("preserves identity when the requested move is invalid", () => {
    const layers = [layer("A"), layer("B")];
    expect(moveMapLayer(layers, "missing", "layer-A")).toBe(layers);
    expect(moveMapLayer(layers, "layer-A", "layer-A")).toBe(layers);
  });

  it("builds exact ObjectSet membership for explicit and all-object layers", () => {
    const explicit = {
      ...layer("Vessel"),
      records: [
        { objectId: "vessel-one" },
        { objectId: "vessel-two" }
      ] as MapLayerState["records"]
    };
    expect(mapLayerObjectSetFilterExpression(explicit)).toEqual({
      kind: "object_ids",
      objectIds: ["vessel-one", "vessel-two"]
    });
    expect(mapLayerObjectSetFilterExpression({
      ...explicit,
      membershipMode: "all",
      excludedObjectIds: ["vessel-two"]
    })).toEqual({
      kind: "not",
      clause: { kind: "object_ids", objectIds: ["vessel-two"] }
    });
    expect(mapLayerObjectSetFilterExpression({
      ...explicit,
      membershipMode: "all",
      excludedObjectIds: []
    })).toBeUndefined();
  });

  it("combines exact layer membership with another ObjectSet predicate", () => {
    const explicit = {
      ...layer("Vessel"),
      records: [{ objectId: "vessel-one" }] as MapLayerState["records"]
    };
    expect(mapLayerScopedFilterExpression(explicit, {
      kind: "property",
      propertyId: "status",
      operator: "equals",
      value: "ACTIVE"
    })).toEqual({
      kind: "group",
      operator: "and",
      clauses: [
        { kind: "object_ids", objectIds: ["vessel-one"] },
        {
          kind: "property",
          propertyId: "status",
          operator: "equals",
          value: "ACTIVE"
        }
      ]
    });
    expect(mapLayerScopedFilterExpression({
      ...explicit,
      membershipMode: "all",
      excludedObjectIds: []
    })).toBeUndefined();
  });
});


import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState } from "../../model/shared/mapTypes";
import { mapVisibleTileSelections } from "./useMapVisibleTileObjectRecords";

describe("visible Object Tile output discovery", () => {
  it("discovers rendered tile identities while keeping locked layers in the visible output", () => {
    const layers = [layer("visible", false), layer("locked", true)];
    const selections = mapVisibleTileSelections(layers, [
      tileHit("visible", "one"),
      tileHit("visible", "one"),
      tileHit("locked", "two")
    ]);
    expect(selections.map((selection) => [selection.layerId, selection.objectId])).toEqual([
      ["visible", "one"],
      ["locked", "two"]
    ]);
  });

  it("excludes a hidden local layer before hydration", () => {
    expect(mapVisibleTileSelections(
      [layer("visible", false), layer("hidden", false)],
      [tileHit("visible", "one"), tileHit("hidden", "two")],
      new Set(["hidden"])
    ).map((selection) => selection.objectId)).toEqual(["one"]);
  });
});

function layer(id: string, locked: boolean): MapLayerState {
  return {
    id,
    name: id,
    objectType: { id: "Vessel" } as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked,
    color: "#137cbd",
    style: defaultMapLayerStyle
  };
}

function tileHit(layerId: string, objectId: string) {
  return {
    properties: {
      objectTypeId: "Vessel",
      objectId,
      bindingId: "position"
    },
    geometry: {
      type: "Point",
      coordinates: [103.8, 1.3]
    },
    layer: {
      metadata: {
        platformMapLayerId: layerId,
        platformObjectTile: true
      }
    }
  };
}

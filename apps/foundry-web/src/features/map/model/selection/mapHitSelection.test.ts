import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapLayerState
} from "../shared/mapTypes";
import { mapHitSelection } from "./mapHitSelection";

describe("Map rendered hit selection", () => {
  it("collects and deduplicates every selectable object and annotation under a cursor", () => {
    const layers = [
      layer("visible", false),
      layer("locked", true)
    ];
    const selection = mapHitSelection(layers, [{
      id: "note",
      shape: "text",
      coordinates: [[103.8, 1.3]],
      title: "",
      notes: ""
    }], [
      { properties: { layerId: "visible", objectId: "one", bindingId: "location" } },
      { properties: { layerId: "visible", objectId: "one", bindingId: "location" } },
      { properties: { layerId: "locked", objectId: "one", bindingId: "location" } },
      { properties: { annotationId: "note" } },
      { properties: { annotationId: "missing" } },
      { properties: { resultId: "related-object" } },
      { properties: { mapOverlayObject: true, objectId: "weather-one" } },
      { properties: { layerId: "visible", objectId: "one", filtered: true } }
    ]);
    expect(selection.objects.map((item) => item.objectId)).toEqual(["one"]);
    expect(selection.annotations).toEqual(["note"]);
    expect(selection.external).toBe(true);
  });

  it("selects tile-backed geoshapes at a derived anchor and marks their loading source", () => {
    const selection = mapHitSelection([layer("visible", false)], [], [{
      properties: {
        objectTypeId: "Vessel",
        objectId: "area-one",
        bindingId: "operating-area",
        displayName: "Area one"
      },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [103.7, 1.2],
          [103.9, 1.2],
          [103.9, 1.4],
          [103.7, 1.2]
        ]]
      },
      layer: {
        metadata: {
          platformMapLayerId: "visible",
          platformObjectTile: true
        }
      }
    }]);
    expect(selection.objects).toEqual([expect.objectContaining({
      objectId: "area-one",
      bindingId: "operating-area",
      renderSource: "tile"
    })]);
    expect(selection.objects[0]?.point.longitude).toBeCloseTo(103.8);
    expect(selection.objects[0]?.point.latitude).toBeCloseTo(1.3);
  });
});

function layer(id: string, locked: boolean): MapLayerState {
  return {
    id,
    name: id,
    objectType: { id: "Vessel" } as MapLayerState["objectType"],
    records: [],
    points: [{
      id: `${id}:one`,
      objectTypeId: "Vessel",
      objectId: "one",
      displayName: "One",
      bindingId: "location",
      longitude: 103.8,
      latitude: 1.3
    }],
    excludedObjectIds: [],
    visible: true,
    locked,
    color: "#2d72d2",
    style: defaultMapLayerStyle,
    status: "ready"
  };
}

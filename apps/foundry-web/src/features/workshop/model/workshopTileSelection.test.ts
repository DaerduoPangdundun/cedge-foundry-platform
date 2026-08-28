import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerState, type MapSelection } from "../../map/model/shared/mapTypes";
import {
  workshopApplyHydratedTileSelectionOutputs,
  updateWorkshopTileSelections,
  validWorkshopTileSelections,
  workshopHydratedTileOutputs,
  workshopHydratedTileOutputBatches,
  workshopTileHitSelections,
  workshopTileSelectionKey
} from "./workshopTileSelection";

describe("Workshop governed tile selection", () => {
  it("accepts only current Workshop object-tile hits and never trusts membership records as hydration", () => {
    const current = layer();
    const hit = {
      properties: {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        bindingId: "position",
        displayName: "Untrusted tile label"
      },
      geometry: { type: "Point", coordinates: [103.8, 1.3] },
      layer: { metadata: { platformMapLayerId: "vessels", platformObjectTile: true } }
    };
    const selections = workshopTileHitSelections(current ? [current] : [], [
      hit,
      { ...hit, layer: { metadata: { platformMapLayerId: "other", platformObjectTile: true } } },
      { ...hit, layer: { metadata: { platformMapLayerId: "vessels" } } },
      { ...hit, properties: { ...hit.properties, bindingId: "unrendered-binding" } }
    ], "project-one");
    expect(selections).toHaveLength(1);
    expect(selections[0]).toMatchObject({
      layerId: "vessels",
      objectId: "vessel-one",
      renderSource: "tile"
    });
    expect(selections[0]?.record).toBeUndefined();
    expect(workshopTileHitSelections([current], [hit], undefined)).toEqual([]);
  });

  it("preserves single/additive toggle semantics and removes hidden or invalid layers", () => {
    const first = selection("one");
    const second = selection("two");
    expect(updateWorkshopTileSelections([first], second, false)).toEqual([second]);
    expect(updateWorkshopTileSelections([first], second, true)).toEqual([first, second]);
    expect(updateWorkshopTileSelections([first, second], first, true)).toEqual([second]);
    expect(validWorkshopTileSelections([first], [layer()], new Set(["vessels"]))).toEqual([]);
    expect(validWorkshopTileSelections([first], [], new Set())).toEqual([]);
  });

  it("accepts a governed Geoshape tile hit only for the rendered shape binding", () => {
    const shapeLayer = layer();
    shapeLayer.style = {
      ...shapeLayer.style,
      displays: [{
        id: "zone-shape",
        type: "geoshape",
        visible: true,
        shapeBindingId: "zone-shape",
        width: 2,
        strokeStyle: "solid",
        fill: true,
        zoom: { min: 0, max: 24 },
        loadingMethod: "tile"
      }]
    };
    const hit = {
      properties: {
        objectTypeId: "Vessel",
        objectId: "zone-one",
        bindingId: "zone-shape",
        displayName: "Zone one"
      },
      geometry: {
        type: "Polygon",
        coordinates: [[[103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.2]]]
      },
      layer: { metadata: { platformMapLayerId: "vessels", platformObjectTile: true } }
    };
    expect(workshopTileHitSelections([shapeLayer], [hit], "project-one")).toEqual([
      expect.objectContaining({
        bindingId: "zone-shape",
        objectId: "zone-one",
        renderSource: "tile"
      })
    ]);
    expect(workshopTileHitSelections([shapeLayer], [{
      ...hit,
      properties: { ...hit.properties, bindingId: "other-shape" }
    }], "project-one")).toEqual([]);
  });

  it("emits output only after a governed record is hydrated", () => {
    const pending = new Map([[workshopTileSelectionKey(selection("one")), true]]);
    expect(workshopHydratedTileOutputs([selection("one")], pending)).toEqual([]);
    const hydrated = {
      ...selection("one"),
      record: {
        objectTypeId: "Vessel",
        objectId: "one",
        displayName: "Hydrated vessel",
        properties: { status: "active" }
      }
    };
    expect(workshopHydratedTileOutputs([hydrated], pending)).toEqual([{
      selection: hydrated,
      additive: true
    }]);
    const second = {
      ...hydrated,
      objectId: "two",
      record: { ...hydrated.record, objectId: "two" },
      point: { ...hydrated.point, objectId: "two" }
    };
    const batchedPending = new Map([
      [workshopTileSelectionKey(hydrated), true],
      [workshopTileSelectionKey(second), true]
    ]);
    expect(workshopHydratedTileOutputBatches(
      [hydrated, second],
      batchedPending
    )).toEqual([{
      layerId: "vessels",
      outputs: [
        { selection: hydrated, additive: true },
        { selection: second, additive: true }
      ]
    }]);
    const runtimeRecords = ["one", "two"].map((id) => ({
      id,
      objectTypeId: "Vessel",
      title: `Projected ${id}`,
      properties: {},
      createdAt: ""
    }));
    const hydratedRuntimeOutputs = ["one", "two"].map((id) => ({
      record: {
        ...runtimeRecords.find((record) => record.id === id)!,
        title: `Hydrated ${id}`
      },
      additive: true
    }));
    expect(workshopApplyHydratedTileSelectionOutputs(
      runtimeRecords,
      new Set(),
      hydratedRuntimeOutputs
    ).map((record) => record.title)).toEqual(["Hydrated one", "Hydrated two"]);
  });
});

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: { id: "Vessel" } as MapLayerState["objectType"],
    records: [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Projected record",
      properties: { partial: true }
    }],
    points: [],
    excludedObjectIds: [],
    membershipMode: "explicit",
    status: "ready",
    visible: true,
    locked: false,
    color: "#137cbd",
    style: {
      ...defaultMapLayerStyle,
      displays: defaultMapLayerStyle.displays.map((display) => (
        display.type === "circle" || display.type === "icon"
          ? { ...display, geometrySource: { type: "geopoint" as const, bindingId: "position" } }
          : display
      ))
    }
  };
}

function selection(objectId: string): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId: "position",
    layerId: "vessels",
    renderSource: "tile",
    point: {
      id: `tile:${objectId}`,
      objectTypeId: "Vessel",
      objectId,
      displayName: objectId,
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    }
  };
}

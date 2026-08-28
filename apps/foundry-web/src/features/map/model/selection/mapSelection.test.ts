import { describe, expect, it } from "vitest";
import {
  defaultMapLayerStyle,
  type MapLayerState,
  type MapPointDisplay,
  type MapSelection
} from "../shared/mapTypes";
import {
  invertMapSelection,
  mapSelectionSupportsSearchAround,
  mapSelectionsSupportSearchAround,
  mapSelectionsSupportFiltering,
  mapSelectionsSupportShapeCreation,
  mergeMapSelectionBatch,
  moveSelectionsToExistingLayer,
  moveSelectionsToNewLayer,
  removeSelectionsFromMapLayers,
  selectAllMapItems,
  selectAllMapItemsOfCurrentType,
  selectMapItemsByKeys,
  selectMapItemsIntersectingDrawings,
  selectMapItemsIntersectingMixedSelection,
  selectMapItemsIntersectingSelections,
  selectMapLayerItems,
  updateMapSelections
} from "./mapSelection";
import { mapObjectPoints } from "../data/mapData";

function selection(objectId: string): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId: "location",
    point: {
      id: `Vessel:${objectId}:location`,
      objectTypeId: "Vessel",
      objectId,
      displayName: objectId,
      bindingId: "location",
      latitude: 1.3,
      longitude: 103.8
    }
  };
}

describe("map selection", () => {
  it("keeps Search Around on Object-rendered selections and disables Tile selections", () => {
    expect(mapSelectionSupportsSearchAround(selection("object"))).toBe(true);
    expect(mapSelectionSupportsSearchAround({
      ...selection("tile"),
      renderSource: "tile"
    })).toBe(false);
    expect(mapSelectionSupportsSearchAround(undefined)).toBe(false);
    expect(mapSelectionsSupportSearchAround([selection("one"), selection("two")])).toBe(true);
    expect(mapSelectionsSupportSearchAround([
      selection("one"),
      { ...selection("tile"), renderSource: "tile" }
    ])).toBe(false);
    expect(mapSelectionsSupportSearchAround([])).toBe(false);
  });

  it("keeps filtering and shape creation on full objects, not Tile selections", () => {
    const objectSelection = selection("object");
    const tileSelection = { ...selection("tile"), renderSource: "tile" as const };
    expect(mapSelectionsSupportFiltering([objectSelection])).toBe(true);
    expect(mapSelectionsSupportShapeCreation([objectSelection])).toBe(true);
    expect(mapSelectionsSupportFiltering([objectSelection, tileSelection])).toBe(false);
    expect(mapSelectionsSupportShapeCreation([tileSelection])).toBe(false);
    expect(mapSelectionsSupportFiltering([])).toBe(false);
    expect(mapSelectionsSupportShapeCreation([])).toBe(false);
  });

  it("replaces, adds, and toggles selections using the platform modifier behavior", () => {
    const first = selection("one");
    const second = selection("two");
    expect(updateMapSelections([first], second, false)).toEqual([second]);
    expect(updateMapSelections([first], second, true)).toEqual([first, second]);
    expect(updateMapSelections([first, second], first, true)).toEqual([second]);
  });

  it("removes selected objects from display and records the persisted exclusion", () => {
    const layer: MapLayerState = {
      id: "layer-vessels",
      name: "Vessels",
      objectType: { id: "Vessel" } as MapLayerState["objectType"],
      records: [
        { objectTypeId: "Vessel", objectId: "one", properties: {} },
        { objectTypeId: "Vessel", objectId: "two", properties: {} }
      ],
      points: [selection("one").point, selection("two").point],
      excludedObjectIds: [],
      status: "ready",
      visible: true,
      locked: false,
      color: "#2d72d2",
      style: defaultMapLayerStyle
    };
    const [updated] = removeSelectionsFromMapLayers([layer], [selection("one")]);
    expect(updated?.records.map((record) => record.objectId)).toEqual(["two"]);
    expect(updated?.points.map((point) => point.objectId)).toEqual(["two"]);
    expect(updated?.excludedObjectIds).toEqual(["one"]);
  });

  it("moves selected objects into an existing layer of the same object type", () => {
    const source = layer("source", ["one", "two"]);
    const target = layer("target", ["three"]);
    const updated = moveSelectionsToExistingLayer(
      [source, target],
      [selection("one")],
      target.id
    );
    expect(updated[0]?.points.map((point) => point.objectId)).toEqual(["two"]);
    expect(updated[0]?.excludedObjectIds).toEqual(["one"]);
    expect(updated[1]?.points.map((point) => point.objectId)).toEqual(["three", "one"]);
  });

  it("creates a new independently styled layer for the selected objects", () => {
    const source = layer("source", ["one", "two"]);
    const updated = moveSelectionsToNewLayer([source], [selection("two")], {
      id: "selection-layer",
      name: "Selected vessels",
      color: "#00a396",
      style: {
        ...defaultMapLayerStyle,
        opacity: 0.8,
        displays: [{
          ...(defaultMapLayerStyle.displays[0] as MapPointDisplay),
          radius: 9
        }]
      }
    });
    expect(updated).toHaveLength(2);
    expect(updated[0]?.id).toBe("selection-layer");
    expect(updated[0]?.points.map((point) => point.objectId)).toEqual(["two"]);
    expect(updated[1]?.points.map((point) => point.objectId)).toEqual(["one"]);
    expect(updated[1]?.excludedObjectIds).toEqual(["two"]);
  });

  it("selects all visible items and inverts the current selection", () => {
    const visible = layer("visible", ["one", "two"]);
    const hidden = { ...layer("hidden", ["three"]), visible: false };
    expect(selectAllMapItems([visible, hidden]).map((item) => item.objectId)).toEqual([
      "one",
      "two"
    ]);
    expect(invertMapSelection([visible, hidden], [selection("one")]).map(
      (item) => item.objectId
    )).toEqual(["two"]);
    const filtered = new Set(["Vessel:two:location"]);
    expect(selectAllMapItems([visible, hidden], filtered).map(
      (item) => item.objectId
    )).toEqual(["one"]);
    expect(invertMapSelection([visible, hidden], [], filtered).map(
      (item) => item.objectId
    )).toEqual(["one"]);
  });

  it("selects all visible items matching the single selected object type", () => {
    const vessels = layer("vessels", ["one", "two"]);
    const ports = {
      ...layer("ports", ["port-one"]),
      objectType: { id: "Port" } as MapLayerState["objectType"],
      records: [{
        objectTypeId: "Port",
        objectId: "port-one",
        properties: {}
      }],
      points: [{
        ...selection("port-one").point,
        id: "Port:port-one:location",
        objectTypeId: "Port"
      }]
    };
    expect(selectAllMapItemsOfCurrentType([vessels, ports], [selection("one")]).map(
      (item) => item.objectId
    )).toEqual(["one", "two"]);
  });

  it("selects a ready visible layer by its configured layer identity", () => {
    const first = layer("first", ["one", "two"]);
    const second = layer("second", ["three"]);

    expect(selectMapLayerItems([first, second], "second").map(
      (selected) => selected.objectId
    )).toEqual(["three"]);
    expect(selectMapLayerItems([
      first,
      { ...second, visible: false }
    ], "second")).toEqual([]);
    expect(selectMapLayerItems([
      first,
      { ...second, locked: true }
    ], "second").map((selected) => selected.objectId)).toEqual(["three"]);
  });

  it("selects queried keys and merges an additive box selection", () => {
    const source = layer("source", ["one", "two", "three"]);
    const keys = new Set([
      "Vessel:two:location",
      "Vessel:three:location",
      "Vessel:missing:location"
    ]);
    const batch = selectMapItemsByKeys([source], keys);

    expect(batch.map((selected) => selected.objectId)).toEqual(["two", "three"]);
    expect(mergeMapSelectionBatch([selection("one")], batch, true).map(
      (selected) => selected.objectId
    )).toEqual(["one", "two", "three"]);
    expect(mergeMapSelectionBatch([selection("one")], batch, false).map(
      (selected) => selected.objectId
    )).toEqual(["two", "three"]);
  });

  it("selects visible unlocked map items intersecting one or more drawings", () => {
    const source = layer("source", ["inside", "outside"]);
    source.points[0] = {
      ...source.points[0]!,
      longitude: 103.8,
      latitude: 1.3
    };
    source.points[1] = {
      ...source.points[1]!,
      longitude: 104.8,
      latitude: 2.3
    };

    expect(selectMapItemsIntersectingDrawings([source], [{
      id: "selection-area",
      shape: "rectangle",
      coordinates: [[103.7, 1.2], [103.9, 1.4]]
    }]).map((selected) => selected.objectId)).toEqual(["inside"]);
    expect(selectMapItemsIntersectingDrawings([
      { ...source, locked: true }
    ], [{
      id: "selection-area",
      shape: "rectangle",
      coordinates: [[103.7, 1.2], [103.9, 1.4]]
    }])).toEqual([]);
  });

  it("selects shape-only objects by geometry instead of their center anchor", () => {
    const source = layer("source", ["zone-one"]);
    source.objectType = {
      ...source.objectType,
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    };
    source.records = [{
      objectTypeId: "PortZone",
      objectId: "zone-one",
      properties: {
        boundary: {
          type: "Polygon",
          coordinates: [
            [[103.7, 1.1], [104.1, 1.1], [104.1, 1.5], [103.7, 1.5], [103.7, 1.1]],
            [[103.8, 1.2], [104, 1.2], [104, 1.4], [103.8, 1.4], [103.8, 1.2]]
          ]
        }
      }
    }];
    source.points = [{
      id: "PortZone:zone-one:boundary-shape",
      objectTypeId: "PortZone",
      objectId: "zone-one",
      displayName: "Zone one",
      bindingId: "boundary-shape",
      longitude: 103.9,
      latitude: 1.3
    }];

    expect(selectMapItemsIntersectingDrawings([source], [{
      id: "inside-hole",
      shape: "rectangle",
      coordinates: [[103.85, 1.25], [103.95, 1.35]]
    }])).toEqual([]);
    expect(selectMapItemsIntersectingDrawings([source], [{
      id: "crossing-solid-area",
      shape: "line",
      coordinates: [[103.65, 1.15], [103.75, 1.15]]
    }]).map((selected) => selected.objectId)).toEqual(["zone-one"]);
  });

  it("selects a track when its published path crosses a drawing", () => {
    const objectType = {
      id: "VesselTrack",
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    } as unknown as MapLayerState["objectType"];
    const record = {
      objectTypeId: "VesselTrack",
      objectId: "track-one",
      properties: {},
      timeSeries: {
        properties: {
          latitudeSeries: [
            { timestamp: "2026-01-01T00:00:00.000Z", value: 1.3 },
            { timestamp: "2026-01-01T01:00:00.000Z", value: 1.3 }
          ],
          longitudeSeries: [
            { timestamp: "2026-01-01T00:00:00.000Z", value: 103.7 },
            { timestamp: "2026-01-01T01:00:00.000Z", value: 103.9 }
          ]
        }
      }
    };
    const trackLayer: MapLayerState = {
      ...layer("track-layer", []),
      objectType,
      records: [record],
      points: mapObjectPoints([record], objectType)
    };
    expect(selectMapItemsIntersectingDrawings([trackLayer], [{
      id: "crossing-track",
      shape: "rectangle",
      coordinates: [[103.79, 1.25], [103.81, 1.35]]
    }]).map((selected) => selected.objectId)).toEqual(["track-one"]);
  });

  it("selects unlocked objects colocated with the current selection", () => {
    const source = layer("source", ["selected", "intersecting", "elsewhere"]);
    source.points[0] = {
      ...source.points[0]!,
      longitude: 103.8,
      latitude: 1.3
    };
    source.points[1] = {
      ...source.points[1]!,
      longitude: 103.8,
      latitude: 1.3
    };
    source.points[2] = {
      ...source.points[2]!,
      longitude: 103.9,
      latitude: 1.4
    };

    expect(selectMapItemsIntersectingSelections(
      [source],
      [selectionAt(source, "selected")]
    ).map((selected) => selected.objectId)).toEqual(["selected", "intersecting"]);
    expect(selectMapItemsIntersectingSelections(
      [{ ...source, locked: true }],
      [selectionAt(source, "selected")]
    )).toEqual([]);
  });

  it("selects objects intersecting a mixed object and annotation selection", () => {
    const source = layer("source", ["object-area", "annotation-area", "outside"]);
    source.points[0] = { ...source.points[0]!, longitude: 103.8, latitude: 1.3 };
    source.points[1] = { ...source.points[1]!, longitude: 104.8, latitude: 2.3 };
    source.points[2] = { ...source.points[2]!, longitude: 105.8, latitude: 3.3 };
    expect(selectMapItemsIntersectingMixedSelection(
      [source],
      [selectionAt(source, "object-area")],
      [{
        id: "area",
        shape: "rectangle",
        coordinates: [[104.7, 2.2], [104.9, 2.4]],
        title: "",
        notes: ""
      }]
    ).map((selected) => selected.objectId)).toEqual([
      "object-area",
      "annotation-area"
    ]);
  });
});

function selectionAt(layerState: MapLayerState, objectId: string): MapSelection {
  const point = layerState.points.find((candidate) => candidate.objectId === objectId)!;
  return {
    objectTypeId: point.objectTypeId,
    objectId: point.objectId,
    displayName: point.displayName,
    bindingId: point.bindingId,
    point
  };
}

function layer(id: string, objectIds: string[]): MapLayerState {
  return {
    id,
    name: id,
    objectType: { id: "Vessel" } as MapLayerState["objectType"],
    records: objectIds.map((objectId) => ({
      objectTypeId: "Vessel",
      objectId,
      properties: {}
    })),
    points: objectIds.map((objectId) => selection(objectId).point),
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: defaultMapLayerStyle
  };
}


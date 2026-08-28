import { describe, expect, it } from "vitest";
import type { PlacedWidget, WorkshopRuntimeObject } from "../workshopTypes";
import type { ObjectType } from "../../../shared/types";
import {
  workshopLocalMapLayerRuntimes,
  workshopLocalMapLayerVisible,
  workshopLocalMapGeoshapes,
  workshopLocalMapPoints,
  workshopLocalMapVisibleRecords
} from "./localMapRuntime";

const vessel: WorkshopRuntimeObject = {
  id: "vessel-1",
  objectTypeId: "Vessel",
  title: "Vessel 1",
  properties: {
    longitude: "103.91",
    latitude: "1.25",
    name: "JOLLY ROVER"
  },
  createdAt: "2026-07-30T00:00:00.000Z"
};

describe("Workshop local Map runtime", () => {
  it("resolves configured layers from their own ObjectSet variables and scalar visibility bindings", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{
        id: "vessels",
        name: "Active vessels",
        inputObjectSetVariableId: "active-vessels",
        selectedObjectsVariableId: "selected-vessels",
        visibleObjectsVariableId: "visible-vessels",
        visibilityBinding: "text-widget:show-vessels",
        locked: true,
        displays: [{
          id: "position",
          kind: "point",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          labelPropertyId: "name",
          color: "#0f9960",
          size: 18,
          geometrySource: { type: "geopoint", bindingId: "position" },
          loadingMethod: "auto"
        }]
      }]
    };
    const runtimes = workshopLocalMapLayerRuntimes({
      objectVariables: [{
        id: "active-vessels",
        objectTypeId: "Vessel",
        name: "Vessels"
      }, {
        id: "selected-vessels",
        objectTypeId: "Vessel",
        name: "Selected vessels"
      }],
      outputObjectSets: {
        "active-vessels": [vessel],
        "selected-vessels": [vessel]
      },
      placedWidgets: [
        widget,
        {
          id: "show-vessels",
          kind: "textInput",
          sectionId: "main",
          textInputValue: "true"
        }
      ],
      widget
    });

    expect(runtimes).toHaveLength(1);
    expect(runtimes[0]).toMatchObject({
      id: "vessels",
      visible: true,
      locked: true,
      color: "#0f9960",
      records: [vessel],
      tileMembership: "unavailable"
    });
    expect(runtimes[0]?.selectedObjectIds.has("vessel-1")).toBe(true);
    expect(workshopLocalMapPoints(runtimes, widget, undefined, [vesselObjectType()])).toEqual([expect.objectContaining({
      objectId: "vessel-1",
      title: "JOLLY ROVER",
      layerId: "vessels",
      displayId: "position",
      color: "#0f9960",
      size: 18,
      locked: true,
      position: [103.91, 1.25]
    })]);
  });

  it("permits tile membership only for a proven complete Saved ObjectSet", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{ id: "vessels", inputObjectSetVariableId: "vessels" }]
    };
    const build = (returned: number, total: number) => workshopLocalMapLayerRuntimes({
      objectVariables: [{
        id: "vessels",
        objectTypeId: "Vessel",
        name: "Vessels",
        savedObjectSetId: "saved-vessels"
      }],
      outputObjectSets: { vessels: [vessel] },
      runtimeObjectSetMetadata: {
        vessels: {
          state: "ready",
          returned,
          total,
          totalMode: "exact",
          membershipVersion: "v1",
          savedAt: "2026-08-02T00:00:00.000Z"
        }
      },
      placedWidgets: [widget],
      widget
    })[0]?.tileMembership;
    expect(build(1, 1)).toBe("complete_explicit");
    expect(build(1, 2)).toBe("unavailable");
  });

  it("keeps explicit Tile fail-closed until the governed Workshop tile runtime is mounted", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{
        id: "vessels",
        inputObjectSetVariableId: "vessels",
        displays: [{
          id: "position",
          kind: "point",
          geometrySource: { type: "geopoint", bindingId: "position" },
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          loadingMethod: "tile"
        }]
      }]
    };
    const layers = workshopLocalMapLayerRuntimes({
      objectVariables: [{ id: "vessels", objectTypeId: "Vessel", name: "Vessels" }],
      outputObjectSets: { vessels: [vessel] },
      placedWidgets: [widget],
      widget
    });
    expect(workshopLocalMapPoints(layers, widget)).toEqual([]);
  });

  it("fails closed when a configured visibility binding is missing or invalid", () => {
    expect(workshopLocalMapLayerVisible(
      {
        id: "vessels",
        inputObjectSetVariableId: "vessels",
        visibilityBinding: "text-widget:missing",
        visible: true
      },
      {},
      []
    )).toBe(false);
  });

  it("renders configured Geoshape properties without fabricating point coordinates", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{
        id: "zones",
        inputObjectSetVariableId: "zones",
        displays: [{
          id: "zone-shape",
          kind: "geoshape",
          geoshapePropertyId: "shape",
          color: "#d9822b",
          size: 12
        }]
      }]
    };
    const zone: WorkshopRuntimeObject = {
      ...vessel,
      id: "zone-1",
      objectTypeId: "Zone",
      title: "Response zone",
      properties: {
        shape: JSON.stringify({
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [[[103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.2]]]
          }
        })
      }
    };
    const layers = workshopLocalMapLayerRuntimes({
      objectVariables: [{ id: "zones", objectTypeId: "Zone", name: "Zones" }],
      outputObjectSets: { zones: [zone] },
      placedWidgets: [widget],
      widget
    });

    expect(workshopLocalMapPoints(layers, widget)).toEqual([]);
    expect(workshopLocalMapGeoshapes(layers)[0]).toMatchObject({
      objectId: "zone-1",
      layerId: "zones",
      displayId: "zone-shape",
      color: "#d9822b",
      geometry: { type: "Polygon" }
    });
  });

  it("derives canonical Point coordinates from the selected binding and ignores legacy mismatches", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{
        id: "vessels",
        inputObjectSetVariableId: "vessels",
        displays: [{
          id: "secondary",
          kind: "point",
          geometrySource: { type: "geopoint", bindingId: "secondary" },
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude"
        }]
      }]
    };
    const record = {
      ...vessel,
      properties: {
        ...vessel.properties,
        secondaryLongitude: "104.2",
        secondaryLatitude: "1.8"
      }
    };
    const layers = workshopLocalMapLayerRuntimes({
      objectVariables: [{ id: "vessels", objectTypeId: "Vessel", name: "Vessels" }],
      outputObjectSets: { vessels: [record] },
      placedWidgets: [widget],
      widget
    });
    const canonical = vesselObjectType();
    canonical.spatial!.pointBindings.push({
      bindingId: "secondary",
      longitudePropertyId: "secondaryLongitude",
      latitudePropertyId: "secondaryLatitude"
    });
    expect(workshopLocalMapPoints(layers, widget, undefined, [canonical])).toEqual([
      expect.objectContaining({ position: [104.2, 1.8] })
    ]);
    expect(workshopLocalMapPoints(layers, widget, undefined, [])).toEqual([]);
  });

  it("filters Point and Geoshape object rendering and visible outputs by geometry zoom", () => {
    const widget: PlacedWidget = {
      id: "map",
      kind: "map",
      sectionId: "main",
      mapObjectLayers: [{
        id: "objects",
        inputObjectSetVariableId: "objects",
        displays: [{
          id: "position",
          kind: "point",
          geometrySource: { type: "geopoint", bindingId: "position" },
          zoom: { min: 4, max: 8 }
        }, {
          id: "shape",
          kind: "geoshape",
          geometrySource: { type: "geoshape", bindingId: "zone-shape" },
          zoom: { min: 10, max: 14 }
        }]
      }]
    };
    const record: WorkshopRuntimeObject = {
      ...vessel,
      properties: {
        ...vessel.properties,
        shape: JSON.stringify({
          type: "Polygon",
          coordinates: [[[103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.2]]]
        })
      }
    };
    const layers = workshopLocalMapLayerRuntimes({
      objectVariables: [{ id: "objects", objectTypeId: "Vessel", name: "Objects" }],
      outputObjectSets: { objects: [record] },
      placedWidgets: [widget],
      widget
    });
    const canonical = vesselObjectType();
    canonical.spatial!.shapeBindings = [{ bindingId: "zone-shape", propertyId: "shape" }];
    const points = workshopLocalMapPoints(layers, widget, undefined, [canonical], 6);
    const hiddenShapes = workshopLocalMapGeoshapes(layers, [canonical], 6);
    expect(points).toHaveLength(1);
    expect(hiddenShapes).toEqual([]);
    expect(workshopLocalMapVisibleRecords(layers[0]!, points, hiddenShapes)).toEqual([record]);
    expect(workshopLocalMapPoints(layers, widget, undefined, [canonical], 9)).toEqual([]);
    expect(workshopLocalMapGeoshapes(layers, [canonical], 9)).toEqual([]);
    expect(workshopLocalMapVisibleRecords(layers[0]!, [], [])).toEqual([]);
    expect(workshopLocalMapGeoshapes(layers, [canonical], 10)).toHaveLength(1);
    const invalidSourceLayers = [{
      ...layers[0]!,
      displays: [{
        ...layers[0]!.displays[1]!,
        geometrySource: { type: "geoshape" as const, bindingId: "missing" },
        geoshapePropertyId: "shape"
      }]
    }];
    expect(workshopLocalMapGeoshapes(invalidSourceLayers, [canonical], 10)).toEqual([]);
  });
});

function vesselObjectType(): ObjectType {
  return {
    id: "Vessel",
    label: { default: "Vessel" },
    description: { default: "" },
    category: "entity",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [],
    tools: [],
    spatial: {
      pointBindings: [{
        bindingId: "position",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude"
      }]
    }
  } as ObjectType;
}

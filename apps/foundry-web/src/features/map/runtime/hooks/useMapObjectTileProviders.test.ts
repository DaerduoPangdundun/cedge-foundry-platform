import { describe, expect, it } from "vitest";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  mapObjectTileBindingIds,
  mapObjectTileProviderRefreshDelayMs
} from "./useMapObjectTileProviders";

describe("mapObjectTileBindingIds", () => {
  it("publishes only the selected point geometry and used shape bindings", () => {
    expect(mapObjectTileBindingIds(layer())).toEqual([
      "object-only-area",
      "operating-area",
      "position-b"
    ]);
  });

  it("publishes eligible bindings while Object is selected so Tile remains selectable", () => {
    const value = layer();
    value.style.displays = value.style.displays?.map((display) => ({
      ...display,
      loadingMethod: "object"
    }));
    expect(mapObjectTileBindingIds(value)).toEqual([
      "object-only-area",
      "operating-area",
      "position-b"
    ]);
  });

  it("does not request providers for geometry without Searchable eligibility", () => {
    const value = layer();
    for (const binding of value.objectType.spatial!.pointBindings) {
      binding.searchable = false;
    }
    for (const binding of value.objectType.spatial!.shapeBindings ?? []) {
      binding.searchable = false;
    }
    expect(mapObjectTileBindingIds(value)).toEqual([]);
  });

  it("refreshes from the shortest server-governed tile cache interval", () => {
    const slow = layer();
    slow.objectTileProvider = tileProvider(30);
    const fast = layer();
    fast.id = "fast-vessels";
    fast.objectTileProvider = tileProvider(12);
    expect(mapObjectTileProviderRefreshDelayMs([slow, fast])).toBe(12_000);
    expect(mapObjectTileProviderRefreshDelayMs([layer()])).toBeNull();
  });
});

function tileProvider(refreshAfterSeconds: number): NonNullable<MapLayerState["objectTileProvider"]> {
  return {
    providerId: "provider-vessels",
    objectSetId: "set-vessels",
    objectSetGeneratedAt: "2026-07-28T00:00:00.000Z",
    objectTypeId: "Vessel",
    bindingIds: ["position-b"],
    sourceId: "object-tiles-provider-vessels",
    sourceLayer: "objects",
    urlTemplate: "/api/object-tiles/set-vessels/bindings/{z}/{x}/{y}.mvt?objectSetVersion=2026-07-28T00%3A00%3A00.000Z",
    minZoom: 0,
    maxZoom: 22,
    featureLimit: 20_000,
    refreshAfterSeconds,
    coverage: {
      objectSetMembers: 1_125,
      indexedObjects: 1_125,
      spatialObjects: 1_125,
      spatialFeatures: 1_125,
      state: "available"
    }
  };
}

function layer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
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
          bindingId: "position-b",
          longitudePropertyId: "longitudeB",
          latitudePropertyId: "latitudeB",
          searchable: true
        }, {
          bindingId: "position-a",
          longitudePropertyId: "longitudeA",
          latitudePropertyId: "latitudeA",
          searchable: true
        }],
        shapeBindings: [{
          bindingId: "operating-area",
          propertyId: "geometry",
          searchable: true
        }, {
          bindingId: "object-only-area",
          propertyId: "secondaryGeometry",
          searchable: true
        }]
      }
    },
    records: [],
    points: [],
    excludedObjectIds: [],
    visible: true,
    locked: false,
    color: "#2d72d2",
    style: {
      opacity: 0.9,
      color: { mode: "fixed" },
      displays: [{
        id: "point",
        type: "circle",
        visible: true,
        radius: 7,
        loadingMethod: "auto"
      }, {
        id: "shape",
        type: "geoshape",
        visible: true,
        shapeBindingId: "operating-area",
        width: 2,
        strokeStyle: "solid",
        fill: true,
        loadingMethod: "tile"
      }, {
        id: "object-shape",
        type: "geoshape",
        visible: true,
        shapeBindingId: "object-only-area",
        width: 2,
        strokeStyle: "solid",
        fill: true,
        loadingMethod: "object"
      }]
    },
    status: "ready"
  };
}

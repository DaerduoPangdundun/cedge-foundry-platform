import { describe, expect, it, vi } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  defaultMapLayerStyle,
  type MapLayerState
} from "../../model/shared/mapTypes";
import { loadAllMapFilteredObjectRecords } from "./mapObjectRecordService";
import {
  loadMapTileShapeSelections,
  MAP_SHAPE_SELECTION_CONCURRENCY
} from "./mapShapeSelectionService";

describe("Map tile shape selection service", () => {
  it("queries the governed ObjectSet with the layer and displayed-binding scope", async () => {
    const loadRecords = vi.fn<typeof loadAllMapFilteredObjectRecords>(
      async () => [record()]
    );
    const selections = await loadMapTileShapeSelections(
      [tileLayer()],
      {
        id: "shape",
        shape: "rectangle",
        coordinates: [[103.7, 1.2], [103.9, 1.4]]
      },
      { projectId: "project-one" },
      undefined,
      loadRecords
    );

    expect(loadRecords).toHaveBeenCalledWith(
      "Vessel",
      { projectId: "project-one" },
      expect.objectContaining({ kind: "group", operator: "and" }),
      undefined
    );
    const filter = loadRecords.mock.calls[0]?.[2];
    expect(JSON.stringify(filter)).toContain('"longitudePropertyId":"longitude"');
    expect(JSON.stringify(filter)).not.toContain("destinationLongitude");
    expect(selections).toEqual([expect.objectContaining({
      bindingId: "position",
      objectId: "vessel-1",
      renderSource: "tile"
    })]);
  });

  it("does not query locked tile layers", async () => {
    const loadRecords = vi.fn<typeof loadAllMapFilteredObjectRecords>(
      async () => [record()]
    );
    expect(await loadMapTileShapeSelections(
      [{ ...tileLayer(), locked: true }],
      { id: "shape", shape: "point", coordinates: [[103.8, 1.3]] },
      { projectId: "project-one" },
      undefined,
      loadRecords
    )).toEqual([]);
    expect(loadRecords).not.toHaveBeenCalled();
  });

  it("bounds layer queries when a drawing spans many tile layers", async () => {
    let active = 0;
    let peak = 0;
    const loadRecords = vi.fn<typeof loadAllMapFilteredObjectRecords>(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return [record()];
    });
    const layers = Array.from(
      { length: MAP_SHAPE_SELECTION_CONCURRENCY * 2 + 1 },
      (_, index) => ({ ...tileLayer(), id: `vessels-${index}` })
    );

    await loadMapTileShapeSelections(
      layers,
      {
        id: "shape",
        shape: "rectangle",
        coordinates: [[103.7, 1.2], [103.9, 1.4]]
      },
      { projectId: "project-one" },
      undefined,
      loadRecords
    );

    expect(peak).toBe(MAP_SHAPE_SELECTION_CONCURRENCY);
    expect(loadRecords).toHaveBeenCalledTimes(layers.length);
  });
});

function tileLayer(): MapLayerState {
  return {
    id: "vessels",
    name: "Vessels",
    objectType: {
      id: "Vessel",
      properties: [],
      spatial: {
        pointBindings: [{
          bindingId: "position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          searchable: true
        }, {
          bindingId: "destination",
          longitudePropertyId: "destinationLongitude",
          latitudePropertyId: "destinationLatitude",
          searchable: true
        }],
        shapeBindings: [],
        trackBindings: []
      }
    } as unknown as MapLayerState["objectType"],
    records: [],
    points: [],
    excludedObjectIds: ["vessel-excluded"],
    membershipMode: "all",
    status: "ready",
    visible: true,
    locked: false,
    color: "#00a396",
    style: {
      ...defaultMapLayerStyle,
      displays: [{
        id: "vessel-position",
        type: "circle",
        visible: true,
        loadingMethod: "tile",
        radius: 6,
        geometrySource: { type: "geopoint", bindingId: "position" }
      }, {
        id: "vessel-destination",
        type: "circle",
        visible: false,
        loadingMethod: "tile",
        radius: 6,
        geometrySource: { type: "geopoint", bindingId: "destination" }
      }]
    },
    objectTileProviderStatus: "ready",
    objectTileAutoThreshold: 100,
    objectTileProvider: {
      providerId: "provider-one",
      objectSetId: "set-one",
      objectSetGeneratedAt: "2026-07-29T00:00:00.000Z",
      objectTypeId: "Vessel",
      bindingIds: ["position"],
      sourceId: "source-one",
      sourceLayer: "objects",
      urlTemplate: "/tiles/{z}/{x}/{y}.mvt",
      minZoom: 0,
      maxZoom: 14,
      featureLimit: 20_000,
      refreshAfterSeconds: 60,
      coverage: {
        objectSetMembers: 1_000,
        indexedObjects: 1_000,
        spatialObjects: 1_000,
        spatialFeatures: 1_000,
        state: "available"
      }
    }
  };
}

function record(): PlatformObjectRecord {
  return {
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    properties: {
      longitude: 103.8,
      latitude: 1.3,
      destinationLongitude: 104,
      destinationLatitude: 1.5
    },
    spatial: { pointBindings: [], shapeBindings: [], trackBindings: [] }
  };
}

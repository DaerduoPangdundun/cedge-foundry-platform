import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultMapSettings } from "../../model/settings/mapSettings";
import type { ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import {
  loadAllMapObjectRecords,
  loadMapObjectRecord
} from "./mapObjectRecordService";
import {
  moveMapToRestoredState,
  restoreMapResourceLayers
} from "./mapResourceRestoration";
import { MAP_RUNTIME_QUERY_CONCURRENCY } from "./mapRuntimeQueryScheduler";

vi.mock("./mapObjectRecordService", () => ({
  loadMapObjectRecord: vi.fn(),
  loadAllMapObjectRecords: vi.fn()
}));

const objectType = {
  id: "vessel",
  name: "Vessel",
  spatial: {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      searchable: true
    }],
    trackBindings: [],
    shapeBindings: []
  }
} as unknown as ObjectType;

describe("map resource restoration", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retains a saved layer backed by a validated project draft object type", async () => {
    const layers = await restoreMapResourceLayers({
      catalog: {
        canonicalObjectTypes: [],
        draftObjectTypes: [objectType]
      } as unknown as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "Draft vessels",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1, longitude: 103, zoom: 8 },
        layers: [{
          id: "draft-vessels",
          objectTypeId: "vessel",
          visible: true,
          locked: false,
          color: "#137CBD"
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-1" },
      signal: new AbortController().signal
    });

    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({
      id: "draft-vessels",
      objectType: { id: "vessel" },
      objectRecordsStatus: "idle",
      status: "loading",
      records: [],
      style: { displays: [{ loadingMethod: "object" }] },
      previewMode: "validated_draft"
    });
    expect(loadAllMapObjectRecords).not.toHaveBeenCalled();
  });

  it("loads every included object by exact ID", async () => {
    vi.mocked(loadMapObjectRecord).mockImplementation(async (_type, objectId) => ({
      ok: true,
      kind: "object_record",
      generatedAt: "",
      record: {
        objectTypeId: "vessel",
        objectId,
        properties: { longitude: 103, latitude: 1 }
      }
    }));
    const layers = await restoreMapResourceLayers({
      catalog: { canonicalObjectTypes: [objectType] } as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "Vessels",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1, longitude: 103, zoom: 8 },
        layers: [{
          id: "vessels",
          objectTypeId: "vessel",
          visible: true,
          locked: false,
          color: "#137CBD",
          includedObjectIds: ["vessel-501", "vessel-900"]
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-1" },
      signal: new AbortController().signal
    });

    expect(loadMapObjectRecord).toHaveBeenCalledTimes(2);
    expect(loadAllMapObjectRecords).not.toHaveBeenCalled();
    expect(layers[0]?.records.map((record) => record.objectId)).toEqual([
      "vessel-501",
      "vessel-900"
    ]);
  });

  it("bounds explicit object hydration while preserving saved order", async () => {
    let active = 0;
    let peak = 0;
    vi.mocked(loadMapObjectRecord).mockImplementation(async (_type, objectId) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return {
        ok: true,
        kind: "object_record",
        generatedAt: "",
        record: {
          objectTypeId: "vessel",
          objectId,
          properties: { longitude: 103, latitude: 1 }
        }
      };
    });
    const includedObjectIds = Array.from(
      { length: MAP_RUNTIME_QUERY_CONCURRENCY * 2 + 1 },
      (_, index) => `vessel-${index}`
    );
    const layers = await restoreMapResourceLayers({
      catalog: { canonicalObjectTypes: [objectType] } as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "Vessels",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1, longitude: 103, zoom: 8 },
        layers: [{
          id: "vessels",
          objectTypeId: "vessel",
          visible: true,
          locked: false,
          color: "#137CBD",
          includedObjectIds
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-1" },
      signal: new AbortController().signal
    });

    expect(peak).toBe(MAP_RUNTIME_QUERY_CONCURRENCY);
    expect(layers[0]?.records.map((record) => record.objectId)).toEqual(includedObjectIds);
  });

  it("restores ontology GeoPoint layers without legacy spatial metadata", async () => {
    const ontologyGeopointType = {
      id: "NeaTwoHourWeatherForecastArea",
      name: "NEA two-hour forecast area",
      properties: [{
        id: "areaGeoPoint",
        name: "Area GeoPoint",
        type: "GeoPoint"
      }]
    } as unknown as ObjectType;
    vi.mocked(loadMapObjectRecord).mockResolvedValue({
      ok: true,
      kind: "object_record",
      generatedAt: "",
      record: {
        objectTypeId: ontologyGeopointType.id,
        objectId: "forecast-yishun",
        properties: { areaGeoPoint: "1.418,103.839" }
      }
    });

    const layers = await restoreMapResourceLayers({
      catalog: {
        canonicalObjectTypes: [ontologyGeopointType]
      } as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "NEA forecast areas",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1.35, longitude: 103.82, zoom: 10 },
        layers: [{
          id: "nea-forecast-areas",
          objectTypeId: ontologyGeopointType.id,
          visible: true,
          locked: false,
          color: "#137CBD",
          includedObjectIds: ["forecast-yishun"]
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-singapore" },
      signal: new AbortController().signal
    });

    expect(layers).toHaveLength(1);
    expect(layers[0]?.points).toEqual([expect.objectContaining({
      bindingId: "ontology-geopoint:areaGeoPoint",
      latitude: 1.418,
      longitude: 103.839
    })]);
  });

  it("defers a complete Auto layer until system tile coverage is resolved", async () => {
    vi.mocked(loadAllMapObjectRecords).mockResolvedValue([
      {
        objectTypeId: "vessel",
        objectId: "vessel-501",
        properties: { longitude: 103, latitude: 1 }
      },
      {
        objectTypeId: "vessel",
        objectId: "vessel-900",
        properties: { longitude: 104, latitude: 2 }
      }
    ]);

    const layers = await restoreMapResourceLayers({
      catalog: { canonicalObjectTypes: [objectType] } as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "Vessels",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1, longitude: 103, zoom: 8 },
        layers: [{
          id: "vessels",
          objectTypeId: "vessel",
          visible: true,
          locked: false,
          color: "#137CBD"
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-1" },
      signal: new AbortController().signal
    });

    expect(loadAllMapObjectRecords).not.toHaveBeenCalled();
    expect(layers[0]?.membershipMode).toBe("all");
    expect(layers[0]).toMatchObject({
      records: [],
      points: [],
      objectRecordsStatus: "idle",
      status: "loading"
    });
  });

  it("preserves explicit Object loading and restores complete records", async () => {
    vi.mocked(loadAllMapObjectRecords).mockResolvedValue([{
      objectTypeId: "vessel",
      objectId: "vessel-501",
      properties: { longitude: 103, latitude: 1 }
    }]);
    const layers = await restoreMapResourceLayers({
      catalog: { canonicalObjectTypes: [objectType] } as OntologyCatalogResponse,
      fallbackError: "failed",
      layerName: () => "Vessels",
      persisted: {
        schemaVersion: 3,
        viewport: { latitude: 1, longitude: 103, zoom: 8 },
        layers: [{
          id: "vessels",
          objectTypeId: "vessel",
          visible: true,
          locked: false,
          color: "#137CBD",
          style: {
            opacity: 1,
            color: { mode: "fixed" },
            displays: [{
              id: "points",
              type: "circle",
              visible: true,
              radius: 7,
              loadingMethod: "object"
            }]
          }
        }],
        drawings: [],
        annotations: [],
        settings: defaultMapSettings
      },
      projectScope: { projectId: "project-1" },
      signal: new AbortController().signal
    });

    expect(loadAllMapObjectRecords).toHaveBeenCalledTimes(1);
    expect(layers[0]).toMatchObject({
      objectRecordsStatus: "ready",
      status: "ready",
      style: {
        displays: [{ loadingMethod: "object" }]
      }
    });
    expect(layers[0]?.records).toHaveLength(1);
  });

  it("fits generated template objects when requested", () => {
    const map = { fitBounds: vi.fn(), jumpTo: vi.fn() };
    moveMapToRestoredState(
      map as never,
      { latitude: 0, longitude: 0, zoom: 2 },
      [{
        id: "vessels",
        name: "Vessels",
        objectType,
        records: [],
        points: [
          {
            id: "one",
            objectId: "one",
            objectTypeId: "vessel",
            displayName: "One",
            bindingId: "position",
            longitude: 103,
            latitude: 1
          },
          {
            id: "two",
            objectId: "two",
            objectTypeId: "vessel",
            displayName: "Two",
            bindingId: "position",
            longitude: 104,
            latitude: 2
          }
        ],
        excludedObjectIds: [],
        status: "ready",
        visible: true,
        locked: false,
        color: "#137CBD",
        style: { opacity: 1, displays: [] }
      }],
      true
    );
    expect(map.fitBounds).toHaveBeenCalledWith(
      [[103, 1], [104, 2]],
      { padding: 48, maxZoom: 15 }
    );
    expect(map.jumpTo).not.toHaveBeenCalled();
  });
});

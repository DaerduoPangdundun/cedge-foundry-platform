import type { PlatformObjectRecord } from "#shared/objects";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectType } from "../../../../shared/types";
const serviceMocks = vi.hoisted(() => ({
  loadMapOntologyCatalog: vi.fn(),
  loadMapNumericPropertyDomain: vi.fn(),
  loadMapResource: vi.fn(),
  loadMapResourceFiles: vi.fn(),
  loadMapResourceFileText: vi.fn(),
  loadMapSavedObjectSetPage: vi.fn(),
  loadAllMapFilteredObjectRecords: vi.fn(),
  queryMapObjectRecordPage: vi.fn()
}));
vi.mock("../services/mapService", () => serviceMocks);
vi.mock("../services/mapObjectRecordService", () => serviceMocks);
vi.mock("../services/mapResourceService", () => serviceMocks);
import {
  objectOverlayFeatureCollection,
  resolveMapObjectOverlay
} from "./mapObjectOverlayResolver";

const objectType = {
  id: "Vessel",
  label: "Vessel",
  description: "",
  properties: [],
  dataSources: [],
  developmentStatus: "active",
  spatial: {
    pointBindings: [{
      bindingId: "current-position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    }],
    shapeBindings: [{
      bindingId: "operating-area",
      propertyId: "area"
    }]
  }
} as unknown as ObjectType;

const record: PlatformObjectRecord = {
  objectTypeId: "Vessel",
  objectId: "IMO-123",
  displayName: "Jolly Rover",
  properties: {
    longitude: 103.8,
    latitude: 1.25,
    area: {
      type: "Polygon",
      coordinates: [[
        [103.7, 1.2],
        [103.9, 1.2],
        [103.9, 1.3],
        [103.7, 1.2]
      ]]
    }
  }
};

describe("object map layer resolver", () => {
  beforeEach(() => {
    Object.values(serviceMocks).forEach((mock) => mock.mockReset());
  });

  it("projects the configured geopoint binding into GeoJSON", () => {
    expect(objectOverlayFeatureCollection([record], objectType, {
      type: "object",
      objectTypeId: "Vessel",
      geometryBindingId: "current-position",
      geometryType: "point"
    })).toMatchObject({
      type: "FeatureCollection",
      features: [{
        properties: {
          bindingId: "current-position",
          mapOverlayObject: true,
          objectId: "IMO-123",
          displayName: "Jolly Rover"
        },
        geometry: {
          type: "Point",
          coordinates: [103.8, 1.25]
        }
      }]
    });
  });

  it("projects only the configured geoshape binding", () => {
    expect(objectOverlayFeatureCollection([record], objectType, {
      type: "object",
      objectTypeId: "Vessel",
      geometryBindingId: "operating-area",
      geometryType: "shape"
    })).toMatchObject({
      features: [{
        geometry: { type: "Polygon" }
      }]
    });
  });

  it("validates and resolves a project GeoJSON file", async () => {
    serviceMocks.loadMapResource.mockResolvedValue({
      resource: { status: "active" }
    });
    serviceMocks.loadMapResourceFiles.mockResolvedValue({
      items: [{
        fileId: "ports",
        fileName: "ports.geojson",
        sizeBytes: 128
      }]
    });
    serviceMocks.loadMapResourceFileText.mockResolvedValue(
      '{"type":"FeatureCollection","features":[]}'
    );
    const resolved = await resolveMapObjectOverlay({
      projectId: "project-one",
      resourceId: "layer-one",
      name: "Ports",
      tags: [],
      source: {
        type: "project-file",
        projectId: "project-one",
        resourceId: "dataset-one",
        fileId: "ports",
        fileName: "ports.geojson"
      },
      displays: [{
        id: "ports",
        type: "circle",
        color: "#137cbd",
        radius: 6,
        opacity: 1,
        minZoom: 0,
        maxZoom: 24
      }]
    });
    expect(resolved.source).toEqual({
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
  });

  it("drains Saved ObjectSet membership pages before projecting", async () => {
    serviceMocks.loadMapOntologyCatalog.mockResolvedValue({
      canonicalObjectTypes: [objectType]
    });
    serviceMocks.loadMapSavedObjectSetPage
      .mockResolvedValueOnce({
        objectSet: {
          objectTypeId: "Vessel",
          objectIdsHasMore: true,
          nextObjectIdsCursor: "next"
        },
        records: [record]
      })
      .mockResolvedValueOnce({
        objectSet: {
          objectTypeId: "Vessel",
          objectIdsHasMore: false
        },
        records: [{ ...record, objectId: "IMO-456" }]
      });
    const resolved = await resolveMapObjectOverlay({
      projectId: "project-one",
      resourceId: "layer-one",
      name: "Saved vessels",
      tags: [],
      source: {
        type: "saved-object-set",
        objectSetId: "saved-vessels",
        objectTypeId: "Vessel",
        geometryBindingId: "current-position",
        geometryType: "point"
      },
      displays: [{
        id: "vessels",
        type: "circle",
        color: "#137cbd",
        radius: 6,
        opacity: 1,
        minZoom: 0,
        maxZoom: 24
      }]
    });
    expect(serviceMocks.loadMapSavedObjectSetPage).toHaveBeenNthCalledWith(
      2,
      "project-one",
      "saved-vessels",
      "next",
      undefined
    );
    expect(resolved.source.type).toBe("geojson");
    if (resolved.source.type !== "geojson" || typeof resolved.source.data === "string") {
      throw new Error("expected resolved inline GeoJSON");
    }
    expect(resolved.source.data.features).toHaveLength(2);
    expect(resolved.objectSelection).toMatchObject({
      bindingId: "current-position",
      objectTypeId: "Vessel",
      records: [{ objectId: "IMO-123" }, { objectId: "IMO-456" }]
    });
  });

  it("loads object-property display domains from system aggregation", async () => {
    serviceMocks.loadMapOntologyCatalog.mockResolvedValue({
      canonicalObjectTypes: [{
        ...objectType,
        properties: [
          { id: "longitude", type: "double" },
          { id: "latitude", type: "double" },
          { id: "traffic", type: "double" }
        ]
      }]
    });
    serviceMocks.loadAllMapFilteredObjectRecords.mockResolvedValue([
      { ...record, properties: { ...record.properties, traffic: 12 } }
    ]);
    serviceMocks.loadMapNumericPropertyDomain.mockResolvedValue([0, 20]);

    const resolved = await resolveMapObjectOverlay({
      projectId: "project-one",
      resourceId: "layer-properties",
      name: "Traffic",
      tags: [],
      source: {
        type: "object-properties",
        objectTypeId: "Vessel",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude",
        colorPropertyId: "traffic"
      },
      displays: []
    });

    expect(serviceMocks.loadMapNumericPropertyDomain).toHaveBeenCalledWith(
      "Vessel",
      "traffic",
      { projectId: "project-one" },
      undefined,
      undefined
    );
    expect(resolved.source.type).toBe("mapbox");
  });
});

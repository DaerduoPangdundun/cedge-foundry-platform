import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import type { ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import {
  mapFindResults,
  mapLayerRuntimeId,
  mapObjectLineSegments,
  mapObjectPoints,
  mapPointIntersectsDrawing,
  mapRecordsIntersectDrawing,
  mapRelatedLinks,
  spatialMapObjectTypes,
  spatialSystemSearchObjectTypes
} from "./mapData";

const spatialType = {
  id: "VesselPosition",
  label: { default: "Vessel position" },
  description: { default: "" },
  category: "custom",
  primaryKey: "id",
  displayField: "name",
  dataSources: [],
  properties: [],
  spatial: {
    pointBindings: [{
      bindingId: "reported-position",
      longitudePropertyId: "reportedLongitude",
      latitudePropertyId: "reportedLatitude"
    }]
  },
  tools: []
} as ObjectType;

describe("Map ontology data model", () => {
  it("builds line segments only from two declared geopoint bindings on the same object", () => {
    const objectType = {
      ...spatialType,
      spatial: {
        pointBindings: [
          ...spatialType.spatial!.pointBindings,
          {
            bindingId: "destination",
            longitudePropertyId: "destinationLongitude",
            latitudePropertyId: "destinationLatitude"
          }
        ]
      }
    };
    const segments = mapObjectLineSegments([{
      objectTypeId: objectType.id,
      objectId: "voyage-1",
      displayName: "Singapore to Batam",
      properties: {
        reportedLongitude: 103.8,
        reportedLatitude: 1.3,
        destinationLongitude: 104.05,
        destinationLatitude: 1.12
      }
    }], objectType, "reported-position", "destination");
    expect(segments).toEqual([expect.objectContaining({
      objectId: "voyage-1",
      sourceBindingId: "reported-position",
      targetBindingId: "destination",
      coordinates: [[103.8, 1.3], [104.05, 1.12]]
    })]);
    expect(mapObjectLineSegments([], objectType, "reported-position", "reported-position")).toEqual([]);
  });

  it("exposes canonical and project draft object types with declared spatial bindings", () => {
    const nonSpatialType = { ...spatialType, id: "Vessel", spatial: undefined };
    const ontologyGeopointType = {
      ...spatialType,
      id: "WeatherForecastArea",
      properties: [{ id: "areaGeoPoint", label: "Area GeoPoint", type: "geopoint" }],
      spatial: undefined
    };
    const shapeType = {
      ...spatialType,
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    };
    const catalog = {
      canonicalObjectTypes: [nonSpatialType, spatialType, shapeType, ontologyGeopointType],
      draftObjectTypes: [{ ...spatialType, id: "DraftPosition" }]
    } as OntologyCatalogResponse;

    expect(spatialMapObjectTypes(catalog).map((objectType) => objectType.id)).toEqual([
      "VesselPosition",
      "PortZone",
      "WeatherForecastArea",
      "DraftPosition"
    ]);
    expect(spatialSystemSearchObjectTypes(catalog).map((objectType) => objectType.id)).toEqual([
      "VesselPosition",
      "PortZone"
    ]);
  });

  it("projects official Ontology GeoPoint values in latitude,longitude order", () => {
    const objectType = {
      ...spatialType,
      id: "WeatherForecastArea",
      properties: [{ id: "areaGeoPoint", label: "Area GeoPoint", type: "geopoint" }],
      spatial: undefined
    } as ObjectType;
    const records: PlatformObjectRecord[] = [{
      objectTypeId: objectType.id,
      objectId: "area-ang-mo-kio",
      displayName: "Ang Mo Kio",
      properties: { areaGeoPoint: "1.375,103.839" }
    }, {
      objectTypeId: objectType.id,
      objectId: "area-invalid",
      properties: { areaGeoPoint: "103.839,1.375" }
    }];

    expect(mapObjectPoints(records, objectType)).toEqual([{
      id: "WeatherForecastArea:area-ang-mo-kio:ontology-geopoint:areaGeoPoint",
      objectId: "area-ang-mo-kio",
      objectTypeId: "WeatherForecastArea",
      displayName: "Ang Mo Kio",
      bindingId: "ontology-geopoint:areaGeoPoint",
      longitude: 103.839,
      latitude: 1.375
    }]);
  });

  it("projects records through declared bindings and rejects invalid coordinates", () => {
    const records: PlatformObjectRecord[] = [
      {
        objectTypeId: "VesselPosition",
        objectId: "position-one",
        displayName: "Position one",
        properties: { reportedLongitude: "103.82", reportedLatitude: 1.27 }
      },
      {
        objectTypeId: "VesselPosition",
        objectId: "position-invalid",
        properties: { reportedLongitude: 220, reportedLatitude: 1.2 }
      }
    ];

    expect(mapObjectPoints(records, spatialType)).toEqual([{
      id: "VesselPosition:position-one:reported-position",
      objectId: "position-one",
      objectTypeId: "VesselPosition",
      displayName: "Position one",
      bindingId: "reported-position",
      longitude: 103.82,
      latitude: 1.27
    }]);
  });

  it("projects a selection anchor for shape-only objects", () => {
    const shapeType = {
      ...spatialType,
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    };
    const [anchor] = mapObjectPoints([{
      objectTypeId: "PortZone",
      objectId: "zone-one",
      properties: {
        boundary: {
          type: "Polygon",
          coordinates: [[
            [103.8, 1.2],
            [104, 1.2],
            [104, 1.4],
            [103.8, 1.2]
          ]]
        }
      }
    }], shapeType);
    expect(anchor).toMatchObject({
      objectId: "zone-one",
      bindingId: "boundary-shape"
    });
    expect(anchor?.longitude).toBeCloseTo(103.9);
    expect(anchor?.latitude).toBeCloseTo(1.3);
  });

  it("projects the latest published position for track-only objects", () => {
    const trackType = {
      ...spatialType,
      id: "VesselTrack",
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    } as ObjectType;
    const [anchor] = mapObjectPoints([{
      objectTypeId: "VesselTrack",
      objectId: "track-one",
      displayName: "Track one",
      properties: {},
      timeSeries: {
        properties: {
          latitudeSeries: [
            { timestamp: "2026-01-01T00:00:00.000Z", value: 1.3 },
            { timestamp: "2026-01-01T01:00:00.000Z", value: 1.4 }
          ],
          longitudeSeries: [
            { timestamp: "2026-01-01T00:00:00.000Z", value: 103.8 },
            { timestamp: "2026-01-01T01:00:00.000Z", value: 103.9 }
          ]
        }
      }
    }], trackType);
    expect(anchor).toMatchObject({
      objectId: "track-one",
      bindingId: "reported-track",
      longitude: 103.9,
      latitude: 1.4
    });
  });

  it("creates stable collision-resistant runtime ids", () => {
    expect(mapLayerRuntimeId("Vessel Position", "source")).toBe(mapLayerRuntimeId("Vessel Position", "source"));
    expect(mapLayerRuntimeId("Vessel Position", "source")).not.toBe(mapLayerRuntimeId("Vessel-Position", "source"));
  });

  it("returns only searchable records with declared coordinates", () => {
    const catalog = {
      canonicalObjectTypes: [spatialType],
      draftObjectTypes: [],
      links: []
    } as unknown as OntologyCatalogResponse;
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "VesselPosition",
      objectId: "position-one",
      displayName: "Position one",
      properties: { reportedLongitude: 103.82, reportedLatitude: 1.27 }
    }, {
      objectTypeId: "Unknown",
      objectId: "unknown-one",
      properties: {}
    }];

    expect(mapFindResults(records, catalog).map((result) => result.point.objectId)).toEqual(["position-one"]);
  });

  it("derives traversable links and direction from the live catalog", () => {
    const vesselType = { ...spatialType, id: "Vessel", name: "Vessel" };
    const portType = { ...spatialType, id: "Port", name: "Port" };
    const catalog = {
      canonicalObjectTypes: [vesselType, portType],
      draftObjectTypes: [],
      links: [{
        id: "VesselArrivesAtPort",
        label: "Arrives at",
        description: "",
        from: "Vessel",
        to: "Port",
        cardinality: "many_to_one",
        dataSources: [],
        resolverTools: [],
        implemented: true
      }]
    } as unknown as OntologyCatalogResponse;

    expect(mapRelatedLinks(catalog, "Vessel")).toMatchObject([{
      direction: "outgoing",
      targetObjectType: { id: "Port" },
      link: { id: "VesselArrivesAtPort" }
    }]);
    expect(mapRelatedLinks(catalog, "Port")).toMatchObject([{
      direction: "incoming",
      targetObjectType: { id: "Vessel" }
    }]);
  });

  it("exposes validated draft relationships without treating them as published implementations", () => {
    const subsetType = { ...spatialType, id: "HongKongSchoolSubset", name: "School subset" };
    const schoolType = { ...spatialType, id: "HongKongSchool", name: "School" };
    const catalog = {
      canonicalObjectTypes: [],
      draftObjectTypes: [subsetType, schoolType],
      links: [],
      draftLinks: [{
        id: "subset-school-master",
        label: "School master",
        description: "Validated draft relationship",
        from: "HongKongSchoolSubset",
        to: "HongKongSchool",
        joinMethod: "property",
        cardinality: "many_to_one",
        sourceProperty: "schoolId",
        targetProperty: "schoolId",
        dataSources: [],
        resolverTools: [],
        implemented: false
      }]
    } as unknown as OntologyCatalogResponse;

    expect(mapRelatedLinks(catalog, "HongKongSchoolSubset")).toMatchObject([{
      direction: "outgoing",
      targetObjectType: { id: "HongKongSchool" },
      link: { id: "subset-school-master", implemented: false }
    }]);
  });
});

describe("Map spatial drawing predicates", () => {
  it("matches points inside polygons, rectangles, and circles", () => {
    expect(mapPointIntersectsDrawing([103.85, 1.35], {
      id: "polygon",
      shape: "polygon",
      coordinates: [[103.8, 1.3], [103.9, 1.3], [103.9, 1.4], [103.8, 1.4]]
    })).toBe(true);
    expect(mapPointIntersectsDrawing([104, 1.35], {
      id: "rectangle",
      shape: "rectangle",
      coordinates: [[103.8, 1.3], [103.9, 1.4]]
    })).toBe(false);
    expect(mapPointIntersectsDrawing([103.805, 1.3], {
      id: "circle",
      shape: "circle",
      coordinates: [[103.8, 1.3], [103.81, 1.3]]
    })).toBe(true);
  });

  it("uses bounded tolerances for point and line searches", () => {
    expect(mapPointIntersectsDrawing([103.805, 1.3], {
      id: "point",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    })).toBe(true);
    expect(mapPointIntersectsDrawing([103.85, 1.305], {
      id: "line",
      shape: "line",
      coordinates: [[103.8, 1.3], [103.9, 1.3]]
    })).toBe(true);
  });

  it("filters shape records by their geometry instead of their center anchor", () => {
    const shapeType = {
      ...spatialType,
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    };
    const shapeRecords: PlatformObjectRecord[] = [{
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
    expect(mapRecordsIntersectDrawing(shapeRecords, shapeType, {
      id: "inside-hole",
      shape: "rectangle",
      coordinates: [[103.85, 1.25], [103.95, 1.35]]
    })).toEqual([]);
    expect(mapRecordsIntersectDrawing(shapeRecords, shapeType, {
      id: "solid-area",
      shape: "rectangle",
      coordinates: [[103.72, 1.12], [103.78, 1.18]]
    }).map((record) => record.objectId)).toEqual(["zone-one"]);
  });

  it("filters track records by the published path, not only the latest position", () => {
    const trackType = {
      ...spatialType,
      id: "VesselTrack",
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    } as ObjectType;
    const records: PlatformObjectRecord[] = [{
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
    }];
    expect(mapRecordsIntersectDrawing(records, trackType, {
      id: "crossing-track",
      shape: "rectangle",
      coordinates: [[103.79, 1.25], [103.81, 1.35]]
    }).map((record) => record.objectId)).toEqual(["track-one"]);
  });
});

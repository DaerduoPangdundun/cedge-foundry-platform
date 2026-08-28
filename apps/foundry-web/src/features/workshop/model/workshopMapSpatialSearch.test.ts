import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import {
  workshopMapMergeSpatialSearchLayer,
  workshopMapSearchAroundLayers,
  workshopMapSpatialSearchFilterExpression,
  workshopMapSpatialSearchLayer
} from "./workshopMapSpatialSearch";

const objectType = {
  id: "Vessel",
  label: { default: "Vessel" },
  description: { default: "" },
  category: "test",
  primaryKey: "id",
  displayField: "name",
  dataSources: [],
  properties: [],
  tools: [],
  spatial: {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" as const }
    }],
    shapeBindings: [],
    trackBindings: [{
      bindingId: "reported-track",
      latitudeTimeSeriesPropertyId: "trackLatitude",
      longitudeTimeSeriesPropertyId: "trackLongitude",
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" as const }
    }]
  }
} satisfies ObjectType;

describe("Workshop Map governed spatial search", () => {
  it("queries every antimeridian-split geometry through the published binding", () => {
    const filter = workshopMapSpatialSearchFilterExpression(objectType, {
      id: "shape-one",
      kind: "polygon",
      color: "#137cbd",
      opacity: 0.25,
      geometry: {
        type: "GeometryCollection",
        geometries: [{
          type: "Polygon",
          coordinates: [[[170, 0], [180, 0], [180, 10], [170, 10], [170, 0]]]
        }, {
          type: "Polygon",
          coordinates: [[[-180, 0], [-170, 0], [-170, 10], [-180, 10], [-180, 0]]]
        }]
      }
    }, { predicate: "intersects", distance: 1, unit: "kilometers" }, new Set(["point"]));

    expect(filter).toMatchObject({
      kind: "group",
      operator: "or",
      clauses: [
        { kind: "spatial_point", operator: "intersects_geometry" },
        { kind: "spatial_point", operator: "intersects_geometry" }
      ]
    });
  });

  it("creates and merges an ephemeral object layer for added results", () => {
    const first = workshopMapSpatialSearchLayer(objectType, [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: { longitude: 103.8, latitude: 1.2 }
    }], "Vessels", "#137cbd");
    const second = workshopMapSpatialSearchLayer(objectType, [{
      objectTypeId: "Vessel",
      objectId: "vessel-two",
      properties: { longitude: 103.9, latitude: 1.3 }
    }], "Vessels", "#137cbd");
    const merged = workshopMapMergeSpatialSearchLayer([first], second);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.records.map((record) => record.id)).toEqual([
      "vessel-one",
      "vessel-two"
    ]);
    expect(merged[0]?.displays[0]).toMatchObject({
      kind: "point",
      geometrySource: { type: "geopoint", bindingId: "position" }
    });
  });

  it("builds governed track-only filters and result displays", () => {
    const filter = workshopMapSpatialSearchFilterExpression(objectType, {
      id: "shape-one",
      kind: "rectangle",
      color: "#137cbd",
      opacity: 0.25,
      geometry: {
        type: "Polygon",
        coordinates: [[[103, 1], [104, 1], [104, 2], [103, 2], [103, 1]]]
      }
    }, { predicate: "intersects", distance: 1, unit: "kilometers" }, new Set(["track"]));
    expect(filter).toMatchObject({
      kind: "spatial_track",
      operator: "intersects_geometry",
      latitudeTimeSeriesPropertyId: "trackLatitude",
      longitudeTimeSeriesPropertyId: "trackLongitude"
    });
    const layer = workshopMapSpatialSearchLayer(objectType, [{
      objectTypeId: "Vessel",
      objectId: "vessel-track",
      properties: {},
      timeSeries: { properties: {
        trackLatitude: [{ timestamp: "2026-01-01T00:00:00Z", value: 1.2 }],
        trackLongitude: [{ timestamp: "2026-01-01T00:00:00Z", value: 103.8 }]
      } }
    }], "Vessels", "#137cbd");
    expect(layer.displays).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "track-line", geometrySource: { type: "track", bindingId: "reported-track" } }),
      expect.objectContaining({ kind: "track-breadcrumb", geometrySource: { type: "track", bindingId: "reported-track" } })
    ]));
    expect(layer.records[0]?.timeSeries).toBeDefined();
  });

  it("groups Search Around results into stable object-type layers", () => {
    const layers = workshopMapSearchAroundLayers([objectType], [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: { longitude: 103.8, latitude: 1.2 }
    }, {
      objectTypeId: "Vessel",
      objectId: "vessel-two",
      properties: { longitude: 103.9, latitude: 1.3 }
    }, {
      objectTypeId: "Unknown",
      objectId: "unknown-one",
      properties: {}
    }], () => "#137cbd");

    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({
      id: "workshop-search-around:Vessel",
      objectTypeId: "Vessel",
      visible: true
    });
    expect(layers[0]?.records.map((record) => record.id)).toEqual([
      "vessel-one",
      "vessel-two"
    ]);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  platformObjectSpatialPointProjectionRows,
  platformObjectSpatialShapeProjectionRows,
  platformObjectSpatialTrackProjectionRows
} from "./platform_object_spatial_projection.js";

describe("platformObjectSpatialPointProjectionRows", () => {
  it("projects multiple versioned property-pair bindings without ObjectType special cases", () => {
    const rows = platformObjectSpatialPointProjectionRows([{
      objectTypeId: "BerthVisit",
      objectId: "visit-one",
      properties: { reportedLon: "103.81", reportedLat: 1.26, plannedLon: 103.9, plannedLat: "1.31" },
      spatial: { pointBindings: [
        { bindingId: "reported-position", longitudePropertyId: "reportedLon", latitudePropertyId: "reportedLat" },
        { bindingId: "planned-position", longitudePropertyId: "plannedLon", latitudePropertyId: "plannedLat", spatialReference: { srid: 4326, axisOrder: "longitude_latitude" } }
      ] }
    }]);
    assert.deepEqual(rows.map(({ bindingId, longitude, latitude }) => ({ bindingId, longitude, latitude })), [
      { bindingId: "reported-position", longitude: 103.81, latitude: 1.26 },
      { bindingId: "planned-position", longitude: 103.9, latitude: 1.31 }
    ]);
  });

  it("omits missing or invalid coordinates while rejecting ambiguous and non-WGS84 bindings", () => {
    assert.deepEqual(platformObjectSpatialPointProjectionRows([{
      objectTypeId: "Asset", objectId: "missing", properties: { lon: 181, lat: 1 },
      spatial: { pointBindings: [{ bindingId: "position", longitudePropertyId: "lon", latitudePropertyId: "lat" }] }
    }]), []);
    assert.throws(() => platformObjectSpatialPointProjectionRows([{
      objectTypeId: "Asset", objectId: "duplicate", properties: { lon: 1, lat: 1 },
      spatial: { pointBindings: [
        { bindingId: "position", longitudePropertyId: "lon", latitudePropertyId: "lat" },
        { bindingId: "position", longitudePropertyId: "lon", latitudePropertyId: "lat" }
      ] }
    }]), /duplicate spatial binding/);
    assert.throws(() => platformObjectSpatialPointProjectionRows([{
      objectTypeId: "Asset", objectId: "duplicate-pair", properties: { lon: 1, lat: 1 },
      spatial: { pointBindings: [
        { bindingId: "position-a", longitudePropertyId: "lon", latitudePropertyId: "lat" },
        { bindingId: "position-b", longitudePropertyId: "lon", latitudePropertyId: "lat" }
      ] }
    }]), /duplicate spatial property pair/);
    assert.throws(() => platformObjectSpatialPointProjectionRows([{
      objectTypeId: "Asset", objectId: "mercator", properties: { x: 1, y: 1 },
      spatial: { pointBindings: [{ bindingId: "position", longitudePropertyId: "x", latitudePropertyId: "y", spatialReference: { srid: 3857 } }] }
    }]), /must use WGS84/);
  });
});

describe("platformObjectSpatialShapeProjectionRows", () => {
  it("projects declared WGS84 geoshapes without ObjectType special cases", () => {
    const rows = platformObjectSpatialShapeProjectionRows([{
      objectTypeId: "PortZone",
      objectId: "zone-one",
      properties: {
        boundary: {
          type: "Polygon",
          coordinates: [[[103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.2]]]
        }
      },
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "boundary-shape",
          propertyId: "boundary",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }]
      }
    }]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.bindingId, "boundary-shape");
    assert.equal(rows[0]?.geometry.type, "Polygon");
  });

  it("omits invalid shapes and rejects ambiguous or non-WGS84 declarations", () => {
    assert.deepEqual(platformObjectSpatialShapeProjectionRows([{
      objectTypeId: "PortZone",
      objectId: "invalid",
      properties: { boundary: { type: "Polygon", coordinates: [] } },
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "shape", propertyId: "boundary" }]
      }
    }]), []);
    assert.throws(() => platformObjectSpatialShapeProjectionRows([{
      objectTypeId: "PortZone",
      objectId: "duplicate",
      properties: { a: { type: "LineString", coordinates: [[1, 1], [2, 2]] } },
      spatial: {
        pointBindings: [],
        shapeBindings: [
          { bindingId: "shape", propertyId: "a" },
          { bindingId: "shape", propertyId: "a" }
        ]
      }
    }]), /duplicate spatial binding/);
    assert.throws(() => platformObjectSpatialShapeProjectionRows([{
      objectTypeId: "PortZone",
      objectId: "mercator",
      properties: { boundary: { type: "LineString", coordinates: [[1, 1], [2, 2]] } },
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "shape",
          propertyId: "boundary",
          spatialReference: { srid: 3857 }
        }]
      }
    }]), /must use WGS84/);
  });
});

describe("platformObjectSpatialTrackProjectionRows", () => {
  it("pairs exact timestamps into a sorted WGS84 track projection", () => {
    const rows = platformObjectSpatialTrackProjectionRows([{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      properties: {},
      timeSeries: { properties: {
        latitude: [
          { timestamp: "2026-01-01T00:01:00Z", value: 1.3 },
          { timestamp: "2026-01-01T00:00:00Z", value: 1.2 },
          { timestamp: "invalid", value: 1.4 }
        ],
        longitude: [
          { timestamp: "2026-01-01T00:00:00Z", value: 103.8 },
          { timestamp: "2026-01-01T00:01:00Z", value: 103.9 },
          { timestamp: "2026-01-01T00:02:00Z", value: 104 }
        ]
      } },
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitude",
          longitudeTimeSeriesPropertyId: "longitude",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }]
      }
    }]);
    assert.deepEqual(rows, [{
      objectKey: "Vessel:vessel-one",
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      bindingId: "reported-track",
      latitudeTimeSeriesPropertyId: "latitude",
      longitudeTimeSeriesPropertyId: "longitude",
      geometry: {
        type: "LineString",
        coordinates: [[103.8, 1.2], [103.9, 1.3]]
      },
      sampleCount: 2,
      startTimestamp: "2026-01-01T00:00:00Z",
      endTimestamp: "2026-01-01T00:01:00Z"
    }]);
  });

  it("emits a point for one sample and rejects ambiguous or non-WGS84 declarations", () => {
    const trackBinding = {
      bindingId: "track",
      latitudeTimeSeriesPropertyId: "lat",
      longitudeTimeSeriesPropertyId: "lon"
    };
    const record: PlatformObjectRecord = {
      objectTypeId: "Vehicle",
      objectId: "vehicle-one",
      properties: {},
      timeSeries: { properties: {
        lat: [{ timestamp: "2026-01-01T00:00:00Z", value: 1 }],
        lon: [{ timestamp: "2026-01-01T00:00:00Z", value: 2 }]
      } },
      spatial: { pointBindings: [], trackBindings: [trackBinding] }
    };
    assert.equal(platformObjectSpatialTrackProjectionRows([record])[0]?.geometry.type, "Point");
    assert.throws(() => platformObjectSpatialTrackProjectionRows([{
      ...record,
      spatial: { pointBindings: [], trackBindings: [
        trackBinding,
        { ...trackBinding, bindingId: "track-two" }
      ] }
    }]), /duplicate spatial track property pair/);
    assert.throws(() => platformObjectSpatialTrackProjectionRows([{
      ...record,
      spatial: { pointBindings: [], trackBindings: [{
        ...trackBinding,
        spatialReference: { srid: 3857 }
      }] }
    }]), /must use WGS84/);
  });
});

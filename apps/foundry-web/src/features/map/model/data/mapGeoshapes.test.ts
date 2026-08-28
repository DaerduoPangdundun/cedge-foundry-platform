import { describe, expect, it } from "vitest";
import {
  mapGeoshapeCenter,
  mapGeoshapeGeometry,
  mapGeoshapeIntersectsDrawing,
  mapObjectGeoshapes,
  type MapGeoshapeGeometry
} from "./mapGeoshapes";

const objectType = {
  id: "PortZone",
  properties: [{ id: "boundary", label: "Boundary", type: "object" }],
  spatial: {
    pointBindings: [],
    shapeBindings: [{
      bindingId: "boundary-shape",
      propertyId: "boundary",
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    }]
  }
} as unknown as Parameters<typeof mapObjectGeoshapes>[1];

describe("map geoshape projection", () => {
  it("accepts WGS84 line and polygon geometries including JSON strings", () => {
    expect(mapGeoshapeGeometry({
      type: "LineString",
      coordinates: [[103.8, 1.2], [103.9, 1.3]]
    })).toMatchObject({ type: "LineString" });
    expect(mapGeoshapeGeometry(JSON.stringify({
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [[
          [103.8, 1.2],
          [103.9, 1.2],
          [103.9, 1.3],
          [103.8, 1.2]
        ]]
      }
    }))).toMatchObject({ type: "Polygon" });
  });

  it("rejects unsupported, open, or out-of-range geometry", () => {
    expect(mapGeoshapeGeometry({
      type: "Point",
      coordinates: [103.8, 1.2]
    })).toBeNull();
    expect(mapGeoshapeGeometry({
      type: "Polygon",
      coordinates: [[[103.8, 1.2], [103.9, 1.2], [103.9, 1.3], [103.8, 1.3]]]
    })).toBeNull();
    expect(mapGeoshapeGeometry({
      type: "LineString",
      coordinates: [[203.8, 1.2], [103.9, 1.3]]
    })).toBeNull();
  });

  it("projects only published shape bindings and derives a stable selection center", () => {
    const [shape] = mapObjectGeoshapes([{
      objectTypeId: "PortZone",
      objectId: "zone-1",
      displayName: "Anchorage",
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
      },
      spatial: objectType.spatial
    }], objectType);
    expect(shape).toMatchObject({
      id: "PortZone:zone-1:boundary-shape",
      bindingId: "boundary-shape"
    });
    const center = mapGeoshapeCenter(shape!.geometry);
    expect(center[0]).toBeCloseTo(103.9);
    expect(center[1]).toBeCloseTo(1.3);
  });

  it("detects line crossings even when every line vertex is outside the drawing", () => {
    expect(mapGeoshapeIntersectsDrawing({
      type: "LineString",
      coordinates: [[103.7, 1.3], [104.1, 1.3]]
    }, {
      id: "selection",
      shape: "rectangle",
      coordinates: [[103.8, 1.2], [104, 1.4]]
    })).toBe(true);
  });

  it("respects polygon holes and counts boundary contact as an intersection", () => {
    const polygon = {
      type: "Polygon",
      coordinates: [
        [[103.7, 1.1], [104.1, 1.1], [104.1, 1.5], [103.7, 1.5], [103.7, 1.1]],
        [[103.8, 1.2], [104, 1.2], [104, 1.4], [103.8, 1.4], [103.8, 1.2]]
      ]
    } satisfies MapGeoshapeGeometry;
    expect(mapGeoshapeIntersectsDrawing(polygon, {
      id: "inside-hole",
      shape: "rectangle",
      coordinates: [[103.85, 1.25], [103.95, 1.35]]
    })).toBe(false);
    expect(mapGeoshapeIntersectsDrawing(polygon, {
      id: "touching-hole-boundary",
      shape: "line",
      coordinates: [[103.85, 1.2], [103.95, 1.2]]
    })).toBe(true);
  });

  it("supports circle and multi-geometry intersections", () => {
    expect(mapGeoshapeIntersectsDrawing({
      type: "MultiLineString",
      coordinates: [
        [[103.1, 1.1], [103.2, 1.2]],
        [[103.7, 1.3], [104.1, 1.3]]
      ]
    }, {
      id: "circle",
      shape: "circle",
      coordinates: [[103.9, 1.3], [103.91, 1.3]]
    })).toBe(true);
    expect(mapGeoshapeIntersectsDrawing({
      type: "MultiPolygon",
      coordinates: [[[
        [103.8, 1.2],
        [104, 1.2],
        [104, 1.4],
        [103.8, 1.4],
        [103.8, 1.2]
      ]]]
    }, {
      id: "point",
      shape: "point",
      coordinates: [[103.9, 1.3]]
    })).toBe(true);
  });

});

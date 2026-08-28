import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import type { MapDrawing } from "../tools/mapTools";
import {
  mapDistanceToKilometers,
  mapSpatialSearchFilterExpression
} from "./mapSpatialSearch";

const spatialType = {
  id: "MaritimeReportingPoint",
  primaryKey: "id",
  displayField: "name",
  properties: [],
  spatial: {
    pointBindings: [{
      bindingId: "position",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude"
    }]
  }
} as unknown as ObjectType;

describe("Map spatial search", () => {
  it("normalizes supported distance units to kilometers", () => {
    expect(mapDistanceToKilometers(1000, "meters")).toBe(1);
    expect(mapDistanceToKilometers(2, "kilometers")).toBe(2);
    expect(mapDistanceToKilometers(1, "nauticalMiles")).toBe(1.852);
  });

  it("builds a system geometry filter from the published Ontology point binding", () => {
    expect(mapSpatialSearchFilterExpression(spatialType, {
      id: "selection",
      shape: "rectangle",
      coordinates: [[103.7, 1.2], [103.9, 1.4]]
    }, {
      predicate: "intersects",
      distance: 0,
      unit: "kilometers"
    })).toEqual({
      kind: "spatial_point",
      longitudePropertyId: "longitude",
      latitudePropertyId: "latitude",
      operator: "intersects_geometry",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [103.7, 1.2],
          [103.9, 1.2],
          [103.9, 1.4],
          [103.7, 1.4],
          [103.7, 1.2]
        ]]
      }
    });
  });

  it("uses system distance semantics for point and circle drawings", () => {
    expect(mapSpatialSearchFilterExpression(spatialType, {
      id: "selection",
      shape: "point",
      coordinates: [[103.81, 1.3]]
    }, {
      predicate: "withinDistance",
      distance: 2,
      unit: "kilometers"
    })).toMatchObject({
      kind: "spatial_point",
      operator: "within_geometry_distance",
      geometry: { type: "Point", coordinates: [103.81, 1.3] },
      distanceMeters: 2_000
    });

    const circle = {
      id: "circle",
      shape: "circle",
      coordinates: [[103.8, 1.3], [103.81, 1.3]]
    } satisfies MapDrawing;
    const expression = mapSpatialSearchFilterExpression(spatialType, circle, {
      predicate: "withinDistance",
      distance: 1,
      unit: "kilometers"
    });
    expect(expression).toMatchObject({
      kind: "spatial_point",
      operator: "within_geometry_distance",
      geometry: expect.objectContaining({ type: "Polygon" }),
      distanceMeters: 1_000
    });
  });

  it("combines every published WGS84 point binding without selecting one in UI code", () => {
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
    } as ObjectType;
    const expression = mapSpatialSearchFilterExpression(objectType, {
      id: "selection",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    }, {
      predicate: "intersects",
      distance: 0,
      unit: "kilometers"
    });
    expect(expression).toMatchObject({ kind: "group", operator: "or" });
    if (expression.kind !== "group") throw new Error("expected system filter group");
    expect(expression.clauses).toHaveLength(2);
  });

  it("limits system intersection to the geometry bindings rendered by a display", () => {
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
    } as ObjectType;
    const expression = mapSpatialSearchFilterExpression(objectType, {
      id: "selection",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    }, {
      predicate: "intersects",
      distance: 0,
      unit: "kilometers"
    }, new Set(["destination"]));
    expect(expression).toMatchObject({
      kind: "spatial_point",
      longitudePropertyId: "destinationLongitude",
      latitudePropertyId: "destinationLatitude"
    });
  });

  it("uses a published WGS84 shape binding without browser geometry matching", () => {
    const shapeOnly = {
      ...spatialType,
      id: "PortZone",
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary", propertyId: "boundary" }]
      }
    } as unknown as ObjectType;
    expect(mapSpatialSearchFilterExpression(shapeOnly, {
      id: "selection",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    }, {
      predicate: "intersects",
      distance: 0,
      unit: "kilometers"
    })).toEqual({
      kind: "spatial_shape",
      propertyId: "boundary",
      operator: "intersects_geometry",
      geometry: { type: "Point", coordinates: [103.8, 1.3] }
    });
  });

  it("expresses exact line intersection through the system geometry filter", () => {
    expect(mapSpatialSearchFilterExpression(spatialType, {
      id: "selection",
      shape: "line",
      coordinates: [[103.8, 1.3], [103.9, 1.4]]
    }, {
      predicate: "intersects",
      distance: 0,
      unit: "kilometers"
    })).toMatchObject({
      kind: "spatial_point",
      operator: "intersects_geometry",
      geometry: {
        type: "LineString",
        coordinates: [[103.8, 1.3], [103.9, 1.4]]
      }
    });
  });
});

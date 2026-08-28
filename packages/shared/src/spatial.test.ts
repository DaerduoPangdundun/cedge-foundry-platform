import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  spatialBounds,
  spatialFilterGeometry,
  spatialGeometriesIntersect,
  spatialGeometry,
  spatialGeometryAreaSquareMeters,
  spatialGeometryDistanceMeters,
  spatialGreatCircleDistanceMeters,
  spatialPositionInBounds,
  spatialPositionInPolygon
} from "./spatial.js";

describe("shared spatial bounds", () => {
  it("validates latitude order and supports ordinary windows", () => {
    const bounds = spatialBounds(103, 1, 104, 2);
    assert.deepEqual(bounds, { west: 103, south: 1, east: 104, north: 2 });
    assert.equal(spatialPositionInBounds([103.8, 1.3], bounds!), true);
    assert.equal(spatialPositionInBounds([105, 1.3], bounds!), false);
    assert.equal(spatialBounds(103, 3, 104, 2), null);
  });

  it("treats west greater than east as an antimeridian-crossing window", () => {
    const bounds = spatialBounds(170, -10, -170, 10)!;
    assert.equal(spatialPositionInBounds([179, 0], bounds), true);
    assert.equal(spatialPositionInBounds([-179, 0], bounds), true);
    assert.equal(spatialPositionInBounds([0, 0], bounds), false);
  });

  it("computes great-circle distance and polygon inclusion deterministically", () => {
    assert.ok(Math.abs(
      spatialGreatCircleDistanceMeters([0, 0], [1, 0]) - 111_195.08
    ) < 1);
    const polygon = [
      [103, 1],
      [104, 1],
      [104, 2],
      [103, 2],
      [103, 1]
    ] as const;
    assert.equal(spatialPositionInPolygon([103.5, 1.5], polygon), true);
    assert.equal(spatialPositionInPolygon([103, 1.5], polygon), true);
    assert.equal(spatialPositionInPolygon([105, 1.5], polygon), false);
    assert.equal(spatialPositionInPolygon([103.5, 1.5], polygon.slice(0, -1)), false);
  });

  it("parses GeoJSON and preserves polygon holes in system geometry operations", () => {
    const polygon = spatialGeometry({
      type: "Polygon",
      coordinates: [
        [[103.7, 1.1], [104.1, 1.1], [104.1, 1.5], [103.7, 1.5], [103.7, 1.1]],
        [[103.8, 1.2], [104, 1.2], [104, 1.4], [103.8, 1.4], [103.8, 1.2]]
      ]
    })!;
    const insideHole = spatialFilterGeometry({
      type: "Point",
      coordinates: [103.9, 1.3]
    })!;
    const solidArea = spatialFilterGeometry({
      type: "Point",
      coordinates: [103.75, 1.15]
    })!;
    assert.equal(spatialGeometriesIntersect(polygon, insideHole), false);
    assert.equal(spatialGeometriesIntersect(polygon, solidArea), true);
  });

  it("calculates governed polygon area while subtracting interior rings", () => {
    const exterior = spatialGeometry({
      type: "Polygon",
      coordinates: [[
        [103, 1],
        [104, 1],
        [104, 2],
        [103, 2],
        [103, 1]
      ]]
    });
    const withHole = spatialGeometry({
      type: "Polygon",
      coordinates: [
        [[103, 1], [104, 1], [104, 2], [103, 2], [103, 1]],
        [[103.25, 1.25], [103.75, 1.25], [103.75, 1.75], [103.25, 1.75], [103.25, 1.25]]
      ]
    });
    assert.ok(exterior && withHole);
    const exteriorArea = spatialGeometryAreaSquareMeters(exterior);
    const holeArea = spatialGeometryAreaSquareMeters(withHole);
    assert.ok(exteriorArea && exteriorArea > 12_000_000_000);
    assert.ok(holeArea && holeArea > 0 && holeArea < exteriorArea);
  });

  it("computes geometry distance for system spatial adapters", () => {
    const line = spatialFilterGeometry({
      type: "LineString",
      coordinates: [[103.8, 1.3], [104, 1.3]]
    })!;
    const point = spatialFilterGeometry({
      type: "Point",
      coordinates: [103.9, 1.31]
    })!;
    const distance = spatialGeometryDistanceMeters(line, point);
    assert.ok(distance > 1_000);
    assert.ok(distance < 1_200);
  });
});

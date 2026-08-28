import type { WorkshopMapDrawnShape, WorkshopMapShapeGeometry } from "./localMapDrawing";
import type { WorkshopMapGeoJsonGeometry, WorkshopMapGeoJsonPosition } from "./mapRuntime";

type Coordinate = [number, number];
type Geometry = WorkshopMapGeoJsonGeometry | WorkshopMapShapeGeometry;

interface GeometryComponents {
  lines: Coordinate[][];
  points: Coordinate[];
  polygons: Coordinate[][][];
}

/**
 * Returns whether a local Map object geometry intersects the selected drawing.
 *
 * This is intentionally a small planar predicate. Workshop receives WGS84
 * coordinates and the operation is a selection affordance, not a distance or
 * area calculation, so treating longitude/latitude as a local plane keeps the
 * result deterministic and avoids introducing a second spatial dependency.
 */
export function workshopMapGeometryIntersectsDrawnShape(
  geometry: WorkshopMapGeoJsonGeometry,
  drawing: WorkshopMapDrawnShape
): boolean {
  return geometryIntersects(geometryComponents(geometry), geometryComponents(drawing.geometry));
}

function geometryIntersects(left: GeometryComponents, right: GeometryComponents): boolean {
  if (left.points.some((point) => pointIntersectsGeometry(point, right))) return true;
  if (right.points.some((point) => pointIntersectsGeometry(point, left))) return true;
  if (segmentsIntersect(left.lines, right.lines)) return true;
  if (polygonContainsLineVertex(left.polygons, right.lines)) return true;
  if (polygonContainsLineVertex(right.polygons, left.lines)) return true;
  return false;
}

function pointIntersectsGeometry(point: Coordinate, geometry: GeometryComponents): boolean {
  return geometry.points.some((candidate) => sameCoordinate(point, candidate))
    || geometry.lines.some((line) => line.some((candidate, index) => (
      index > 0 && pointOnSegment(point, line[index - 1]!, candidate)
    )))
    || geometry.polygons.some((polygon) => pointInPolygon(point, polygon));
}

function polygonContainsLineVertex(
  polygons: Coordinate[][][],
  lines: Coordinate[][]
): boolean {
  return polygons.some((polygon) => lines.some((line) => (
    line.some((point) => pointInPolygon(point, polygon))
  )));
}

function geometryComponents(geometry: Geometry): GeometryComponents {
  switch (geometry.type) {
    case "Point":
      return { lines: [], points: [coordinate(geometry.coordinates)], polygons: [] };
    case "MultiPoint":
      return { lines: [], points: geometry.coordinates.map(coordinate), polygons: [] };
    case "LineString":
      return { lines: [geometry.coordinates.map(coordinate)], points: [], polygons: [] };
    case "MultiLineString":
      return {
        lines: geometry.coordinates.map((line) => line.map(coordinate)),
        points: [],
        polygons: []
      };
    case "Polygon": {
      const polygons = [geometry.coordinates.map((ring) => ring.map(coordinate))];
      return { lines: polygons[0]!, points: [], polygons };
    }
    case "MultiPolygon": {
      const polygons = geometry.coordinates.map((polygon) => (
        polygon.map((ring) => ring.map(coordinate))
      ));
      return { lines: polygons.flat(), points: [], polygons };
    }
    case "GeometryCollection": {
      return geometry.geometries.reduce<GeometryComponents>(
        (result, child) => mergeComponents(result, geometryComponents(child)),
        { lines: [], points: [], polygons: [] }
      );
    }
  }
}

function mergeComponents(left: GeometryComponents, right: GeometryComponents): GeometryComponents {
  return {
    lines: [...left.lines, ...right.lines],
    points: [...left.points, ...right.points],
    polygons: [...left.polygons, ...right.polygons]
  };
}

function coordinate(value: WorkshopMapGeoJsonPosition | Coordinate): Coordinate {
  return [value[0], value[1]];
}

function segmentsIntersect(leftLines: Coordinate[][], rightLines: Coordinate[][]): boolean {
  return leftLines.some((left) => rightLines.some((right) => (
    lineSegments(left).some(([leftStart, leftEnd]) => (
      lineSegments(right).some(([rightStart, rightEnd]) => (
        segmentIntersects(leftStart, leftEnd, rightStart, rightEnd)
      ))
    ))
  )));
}

function lineSegments(line: Coordinate[]): Array<[Coordinate, Coordinate]> {
  return line.slice(1).map((end, index) => [line[index]!, end]);
}

function segmentIntersects(
  firstStart: Coordinate,
  firstEnd: Coordinate,
  secondStart: Coordinate,
  secondEnd: Coordinate
): boolean {
  const firstSecond = orientation(firstStart, firstEnd, secondStart);
  const firstFourth = orientation(firstStart, firstEnd, secondEnd);
  const secondFirst = orientation(secondStart, secondEnd, firstStart);
  const secondThird = orientation(secondStart, secondEnd, firstEnd);
  if (Math.sign(firstSecond) !== Math.sign(firstFourth)
    && Math.sign(secondFirst) !== Math.sign(secondThird)) return true;
  return (nearZero(firstSecond) && pointOnSegment(secondStart, firstStart, firstEnd))
    || (nearZero(firstFourth) && pointOnSegment(secondEnd, firstStart, firstEnd))
    || (nearZero(secondFirst) && pointOnSegment(firstStart, secondStart, secondEnd))
    || (nearZero(secondThird) && pointOnSegment(firstEnd, secondStart, secondEnd));
}

function orientation(start: Coordinate, end: Coordinate, point: Coordinate): number {
  return (end[0] - start[0]) * (point[1] - start[1])
    - (end[1] - start[1]) * (point[0] - start[0]);
}

function pointInPolygon(point: Coordinate, rings: Coordinate[][]): boolean {
  const [outer, ...holes] = rings;
  return Boolean(
    outer
    && pointInRing(point, outer)
    && !holes.some((hole) => pointInRing(point, hole))
  );
}

function pointInRing(point: Coordinate, ring: Coordinate[]): boolean {
  if (lineSegments(ring).some(([start, end]) => pointOnSegment(point, start, end))) return true;
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current++) {
    const currentPoint = ring[current]!;
    const previousPoint = ring[previous]!;
    if ((currentPoint[1] > point[1]) !== (previousPoint[1] > point[1])
      && point[0] < ((previousPoint[0] - currentPoint[0])
        * (point[1] - currentPoint[1])
        / (previousPoint[1] - currentPoint[1])
        + currentPoint[0])) inside = !inside;
  }
  return inside;
}

function pointOnSegment(point: Coordinate, start: Coordinate, end: Coordinate): boolean {
  return nearZero(orientation(start, end, point))
    && point[0] >= Math.min(start[0], end[0]) - 1e-10
    && point[0] <= Math.max(start[0], end[0]) + 1e-10
    && point[1] >= Math.min(start[1], end[1]) - 1e-10
    && point[1] <= Math.max(start[1], end[1]) + 1e-10;
}

function sameCoordinate(left: Coordinate, right: Coordinate): boolean {
  return Math.abs(left[0] - right[0]) <= 1e-10
    && Math.abs(left[1] - right[1]) <= 1e-10;
}

function nearZero(value: number): boolean {
  return Math.abs(value) <= 1e-10;
}

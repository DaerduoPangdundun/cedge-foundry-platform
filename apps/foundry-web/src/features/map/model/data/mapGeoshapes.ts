import type {
  PlatformObjectRecord,
  PlatformObjectSpatialShapeBinding
} from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import {
  mapPathDistanceKm,
  type MapCoordinate,
  type MapDrawing
} from "../tools/mapTools";

export type MapGeoshapeGeometry =
  | { type: "LineString"; coordinates: MapCoordinate[] }
  | { type: "MultiLineString"; coordinates: MapCoordinate[][] }
  | { type: "Polygon"; coordinates: MapCoordinate[][] }
  | { type: "MultiPolygon"; coordinates: MapCoordinate[][][] };

export type MapObjectGeoshape = {
  id: string;
  objectId: string;
  objectTypeId: string;
  displayName: string;
  bindingId: string;
  geometry: MapGeoshapeGeometry;
};

export function mapObjectGeoshapes(
  records: readonly PlatformObjectRecord[],
  objectType: ObjectType,
  bindingId?: string
): MapObjectGeoshape[] {
  return records.flatMap((record) => {
    const bindings = record.spatial?.shapeBindings?.length
      ? record.spatial.shapeBindings
      : objectType.spatial?.shapeBindings ?? [];
    return bindings.flatMap((binding) => {
      if (bindingId && binding.bindingId !== bindingId) return [];
      const geometry = mapGeoshapeGeometry(record.properties[binding.propertyId]);
      if (!geometry || !isWgs84ShapeBinding(binding)) return [];
      return [{
        id: `${record.objectTypeId}:${record.objectId}:${binding.bindingId}`,
        objectId: record.objectId,
        objectTypeId: record.objectTypeId,
        displayName: record.displayName?.trim() || record.objectId,
        bindingId: binding.bindingId,
        geometry
      }];
    });
  });
}

export function mapGeoshapeGeometry(value: unknown): MapGeoshapeGeometry | null {
  const parsed = parseJsonValue(value);
  if (!isRecord(parsed)) return null;
  const candidate = parsed.type === "Feature" ? parsed.geometry : parsed;
  if (!isRecord(candidate) || typeof candidate.type !== "string") return null;
  if (candidate.type === "LineString") {
    const coordinates = coordinateSequence(candidate.coordinates, 2);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "MultiLineString") {
    const coordinates = sequenceCollection(candidate.coordinates, 2, false);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "Polygon") {
    const coordinates = sequenceCollection(candidate.coordinates, 4, true);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "MultiPolygon") {
    if (!Array.isArray(candidate.coordinates) || !candidate.coordinates.length) return null;
    const coordinates = candidate.coordinates.flatMap<MapCoordinate[][]>((polygon) => {
      const rings = sequenceCollection(polygon, 4, true);
      return rings ? [rings] : [];
    });
    return coordinates.length === candidate.coordinates.length
      ? { type: candidate.type, coordinates }
      : null;
  }
  return null;
}

export function mapGeoshapeCenter(geometry: MapGeoshapeGeometry): MapCoordinate {
  const coordinates = flattenedCoordinates(geometry);
  const longitudes = coordinates.map(([longitude]) => longitude);
  const latitudes = coordinates.map(([, latitude]) => latitude);
  return [
    (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
    (Math.min(...latitudes) + Math.max(...latitudes)) / 2
  ];
}

export function mapGeoshapeIntersectsDrawing(
  geometry: MapGeoshapeGeometry,
  drawing: MapDrawing
): boolean {
  const shape = geometryComponents(geometry);
  const query = drawingComponents(drawing);
  if (!query) return false;
  if (query.points.length) {
    return query.points.some((point) => (
      pointInAnyPolygon(point, shape.polygons)
      || shape.lines.some((line) => pointToLineDistanceKm(point, line) <= 1)
    ));
  }
  if (segmentsIntersect(shape.lines, query.lines)) return true;
  if (shape.polygons.some((polygon) => (
    query.lines.some((line) => line.some((point) => pointInPolygon(point, polygon)))
  ))) return true;
  if (query.polygons.some((polygon) => (
    shape.lines.some((line) => line.some((point) => pointInPolygon(point, polygon)))
  ))) return true;
  return false;
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function coordinateSequence(
  value: unknown,
  minimumLength: number,
  closed = false
): MapCoordinate[] | null {
  if (!Array.isArray(value) || value.length < minimumLength) return null;
  const coordinates = value.flatMap<MapCoordinate>((candidate) => {
    if (
      !Array.isArray(candidate)
      || candidate.length < 2
      || typeof candidate[0] !== "number"
      || typeof candidate[1] !== "number"
      || !Number.isFinite(candidate[0])
      || !Number.isFinite(candidate[1])
      || candidate[0] < -180
      || candidate[0] > 180
      || candidate[1] < -90
      || candidate[1] > 90
    ) return [];
    return [[candidate[0], candidate[1]]];
  });
  if (coordinates.length !== value.length) return null;
  if (!closed) return coordinates;
  const first = coordinates[0]!;
  const last = coordinates.at(-1)!;
  return first[0] === last[0] && first[1] === last[1] ? coordinates : null;
}

function sequenceCollection(
  value: unknown,
  minimumLength: number,
  closed: boolean
): MapCoordinate[][] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const sequences = value.flatMap<MapCoordinate[]>((candidate) => {
    const coordinates = coordinateSequence(candidate, minimumLength, closed);
    return coordinates ? [coordinates] : [];
  });
  return sequences.length === value.length ? sequences : null;
}

function flattenedCoordinates(geometry: MapGeoshapeGeometry): MapCoordinate[] {
  if (geometry.type === "LineString") return geometry.coordinates;
  if (geometry.type === "MultiLineString" || geometry.type === "Polygon") {
    return geometry.coordinates.flat();
  }
  return geometry.coordinates.flat(2);
}

type GeometryComponents = {
  lines: MapCoordinate[][];
  points: MapCoordinate[];
  polygons: MapCoordinate[][][];
};

function geometryComponents(geometry: MapGeoshapeGeometry): GeometryComponents {
  if (geometry.type === "LineString") {
    return { lines: [geometry.coordinates], points: [], polygons: [] };
  }
  if (geometry.type === "MultiLineString") {
    return { lines: geometry.coordinates, points: [], polygons: [] };
  }
  if (geometry.type === "Polygon") {
    return { lines: geometry.coordinates, points: [], polygons: [geometry.coordinates] };
  }
  return {
    lines: geometry.coordinates.flat(),
    points: [],
    polygons: geometry.coordinates
  };
}

function drawingComponents(drawing: MapDrawing): GeometryComponents | null {
  const [first, second] = drawing.coordinates;
  if (!first) return null;
  if (drawing.shape === "point") {
    return { lines: [], points: [first], polygons: [] };
  }
  if (drawing.shape === "line") {
    return drawing.coordinates.length >= 2
      ? { lines: [drawing.coordinates], points: [], polygons: [] }
      : null;
  }
  let ring: MapCoordinate[];
  if (drawing.shape === "rectangle") {
    if (!second) return null;
    ring = [
      first,
      [second[0], first[1]],
      second,
      [first[0], second[1]],
      first
    ];
  } else if (drawing.shape === "circle") {
    if (!second) return null;
    ring = circleRing(first, mapPathDistanceKm([first, second]));
  } else {
    ring = closeRing(drawing.coordinates);
  }
  return ring.length >= 4
    ? { lines: [ring], points: [], polygons: [[ring]] }
    : null;
}

function circleRing(center: MapCoordinate, radiusKm: number): MapCoordinate[] {
  const latitudeScale = 110.574;
  const longitudeScale = Math.max(
    0.000001,
    111.32 * Math.cos(center[1] * Math.PI / 180)
  );
  const ring = Array.from({ length: 64 }, (_, index): MapCoordinate => {
    const angle = index / 64 * Math.PI * 2;
    return [
      center[0] + (Math.cos(angle) * radiusKm / longitudeScale),
      center[1] + (Math.sin(angle) * radiusKm / latitudeScale)
    ];
  });
  return [...ring, ring[0]!];
}

function closeRing(coordinates: MapCoordinate[]): MapCoordinate[] {
  const first = coordinates[0];
  const last = coordinates.at(-1);
  if (!first) return [];
  return last && sameCoordinate(first, last)
    ? coordinates
    : [...coordinates, first];
}

function segmentsIntersect(
  leftLines: MapCoordinate[][],
  rightLines: MapCoordinate[][]
): boolean {
  return leftLines.some((left) => rightLines.some((right) => (
    lineSegments(left).some(([leftStart, leftEnd]) => (
      lineSegments(right).some(([rightStart, rightEnd]) => (
        segmentIntersects(leftStart, leftEnd, rightStart, rightEnd)
      ))
    ))
  )));
}

function lineSegments(line: MapCoordinate[]): Array<[MapCoordinate, MapCoordinate]> {
  return line.slice(1).map((end, index) => [line[index]!, end]);
}

function segmentIntersects(
  firstStart: MapCoordinate,
  firstEnd: MapCoordinate,
  secondStart: MapCoordinate,
  secondEnd: MapCoordinate
): boolean {
  const firstSecond = orientation(firstStart, firstEnd, secondStart);
  const firstFourth = orientation(firstStart, firstEnd, secondEnd);
  const secondFirst = orientation(secondStart, secondEnd, firstStart);
  const secondThird = orientation(secondStart, secondEnd, firstEnd);
  if (
    Math.sign(firstSecond) !== Math.sign(firstFourth)
    && Math.sign(secondFirst) !== Math.sign(secondThird)
  ) return true;
  return (
    (nearZero(firstSecond) && pointOnSegment(secondStart, firstStart, firstEnd))
    || (nearZero(firstFourth) && pointOnSegment(secondEnd, firstStart, firstEnd))
    || (nearZero(secondFirst) && pointOnSegment(firstStart, secondStart, secondEnd))
    || (nearZero(secondThird) && pointOnSegment(firstEnd, secondStart, secondEnd))
  );
}

function orientation(
  start: MapCoordinate,
  end: MapCoordinate,
  point: MapCoordinate
): number {
  return (
    (end[0] - start[0]) * (point[1] - start[1])
    - (end[1] - start[1]) * (point[0] - start[0])
  );
}

function pointInAnyPolygon(
  point: MapCoordinate,
  polygons: MapCoordinate[][][]
): boolean {
  return polygons.some((polygon) => pointInPolygon(point, polygon));
}

function pointInPolygon(point: MapCoordinate, rings: MapCoordinate[][]): boolean {
  const [outer, ...holes] = rings;
  return Boolean(
    outer
    && pointInRing(point, outer)
    && !holes.some((hole) => pointInRing(point, hole))
  );
}

function pointInRing(point: MapCoordinate, ring: MapCoordinate[]): boolean {
  if (lineSegments(ring).some(([start, end]) => pointOnSegment(point, start, end))) {
    return true;
  }
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current++) {
    const currentPoint = ring[current]!;
    const previousPoint = ring[previous]!;
    if (
      (currentPoint[1] > point[1]) !== (previousPoint[1] > point[1])
      && point[0] < (
        (previousPoint[0] - currentPoint[0])
        * (point[1] - currentPoint[1])
        / (previousPoint[1] - currentPoint[1])
        + currentPoint[0]
      )
    ) inside = !inside;
  }
  return inside;
}

function pointToLineDistanceKm(point: MapCoordinate, line: MapCoordinate[]): number {
  if (line.length === 1) return mapPathDistanceKm([point, line[0]!]);
  return Math.min(...lineSegments(line).map(([start, end]) => (
    pointToSegmentDistanceKm(point, start, end)
  )));
}

function pointToSegmentDistanceKm(
  point: MapCoordinate,
  start: MapCoordinate,
  end: MapCoordinate
): number {
  const latitudeScale = 111.32;
  const longitudeScale = latitudeScale * Math.cos(point[1] * Math.PI / 180);
  const [pointX, pointY] = [point[0] * longitudeScale, point[1] * latitudeScale];
  const [startX, startY] = [start[0] * longitudeScale, start[1] * latitudeScale];
  const [endX, endY] = [end[0] * longitudeScale, end[1] * latitudeScale];
  const [deltaX, deltaY] = [endX - startX, endY - startY];
  const lengthSquared = deltaX ** 2 + deltaY ** 2;
  if (!lengthSquared) return Math.hypot(pointX - startX, pointY - startY);
  const fraction = Math.max(0, Math.min(
    1,
    ((pointX - startX) * deltaX + (pointY - startY) * deltaY) / lengthSquared
  ));
  return Math.hypot(
    pointX - (startX + fraction * deltaX),
    pointY - (startY + fraction * deltaY)
  );
}

function pointOnSegment(
  point: MapCoordinate,
  start: MapCoordinate,
  end: MapCoordinate
): boolean {
  return nearZero(orientation(start, end, point))
    && point[0] >= Math.min(start[0], end[0]) - 1e-10
    && point[0] <= Math.max(start[0], end[0]) + 1e-10
    && point[1] >= Math.min(start[1], end[1]) - 1e-10
    && point[1] <= Math.max(start[1], end[1]) + 1e-10;
}

function nearZero(value: number): boolean {
  return Math.abs(value) <= 1e-10;
}

function sameCoordinate(left: MapCoordinate, right: MapCoordinate): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

function isWgs84ShapeBinding(binding: PlatformObjectSpatialShapeBinding): boolean {
  return !binding.spatialReference
    || (
      binding.spatialReference.srid === 4326
      && (
        !binding.spatialReference.axisOrder
        || binding.spatialReference.axisOrder === "longitude_latitude"
      )
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

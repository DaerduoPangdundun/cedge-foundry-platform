export const WGS84_SRID = 4326 as const;
export const WEB_MERCATOR_SRID = 3857 as const;
export const EARTH_MEAN_RADIUS_METERS = 6_371_008.8;

export type SpatialGeometryType =
  | "Point"
  | "MultiPoint"
  | "LineString"
  | "MultiLineString"
  | "Polygon"
  | "MultiPolygon"
  | "GeometryCollection";

export type SpatialPosition = readonly [longitude: number, latitude: number, altitude?: number];

export interface SpatialReference {
  srid: number;
  authority?: string;
  axisOrder?: "longitude_latitude" | "easting_northing";
}

export interface SpatialViewport {
  center: SpatialPosition;
  zoom: number;
  bearing?: number;
  pitch?: number;
}

export interface SpatialBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function spatialBounds(
  west: unknown,
  south: unknown,
  east: unknown,
  north: unknown
): SpatialBounds | null {
  const parsedWest = numericCoordinate(west);
  const parsedSouth = numericCoordinate(south);
  const parsedEast = numericCoordinate(east);
  const parsedNorth = numericCoordinate(north);
  if (
    parsedWest === null || parsedSouth === null || parsedEast === null || parsedNorth === null ||
    !isLongitude(parsedWest) || !isLongitude(parsedEast) ||
    !isLatitude(parsedSouth) || !isLatitude(parsedNorth) ||
    parsedSouth > parsedNorth
  ) return null;
  return { west: parsedWest, south: parsedSouth, east: parsedEast, north: parsedNorth };
}

export function spatialPositionInBounds(position: SpatialPosition, bounds: SpatialBounds): boolean {
  const longitudeMatches = bounds.west <= bounds.east
    ? position[0] >= bounds.west && position[0] <= bounds.east
    : position[0] >= bounds.west || position[0] <= bounds.east;
  return longitudeMatches && position[1] >= bounds.south && position[1] <= bounds.north;
}

export function spatialGreatCircleDistanceMeters(
  left: SpatialPosition,
  right: SpatialPosition
): number {
  const latitudeDelta = degreesToRadians(right[1] - left[1]);
  const longitudeDelta = degreesToRadians(right[0] - left[0]);
  const leftLatitude = degreesToRadians(left[1]);
  const rightLatitude = degreesToRadians(right[1]);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(leftLatitude)
    * Math.cos(rightLatitude)
    * Math.sin(longitudeDelta / 2) ** 2;
  const centralAngle = 2 * Math.atan2(
    Math.sqrt(haversine),
    Math.sqrt(Math.max(0, 1 - haversine))
  );
  return EARTH_MEAN_RADIUS_METERS * centralAngle;
}

export function spatialPositionInPolygon(
  position: SpatialPosition,
  polygon: readonly SpatialPosition[]
): boolean {
  if (polygon.length < 4 || !samePosition(polygon[0]!, polygon.at(-1)!)) return false;
  if (polygon.some((point) => point.length < 2)) return false;
  let inside = false;
  for (let currentIndex = 0, previousIndex = polygon.length - 1;
    currentIndex < polygon.length;
    previousIndex = currentIndex, currentIndex += 1) {
    const current = polygon[currentIndex]!;
    const previous = polygon[previousIndex]!;
    if (positionOnSegment(position, previous, current)) return true;
    const crossesLatitude = (current[1] > position[1]) !== (previous[1] > position[1]);
    if (!crossesLatitude) continue;
    const longitudeAtLatitude = (previous[0] - current[0])
      * (position[1] - current[1])
      / (previous[1] - current[1])
      + current[0];
    if (position[0] < longitudeAtLatitude) inside = !inside;
  }
  return inside;
}

export interface SpatialPointGeometry {
  type: "Point";
  coordinates: SpatialPosition;
  spatialReference?: SpatialReference;
}

export type SpatialGeometry =
  | { type: "Point"; coordinates: SpatialPosition }
  | { type: "LineString"; coordinates: SpatialPosition[] }
  | { type: "MultiLineString"; coordinates: SpatialPosition[][] }
  | { type: "Polygon"; coordinates: SpatialPosition[][] }
  | { type: "MultiPolygon"; coordinates: SpatialPosition[][][] };

export type SpatialFilterGeometry = Extract<
  SpatialGeometry,
  { type: "Point" | "LineString" | "Polygon" }
>;

export function spatialGeometry(value: unknown): SpatialGeometry | null {
  const parsed = parseSpatialJson(value);
  if (!isRecord(parsed)) return null;
  const candidate = parsed.type === "Feature" ? parsed.geometry : parsed;
  if (!isRecord(candidate) || typeof candidate.type !== "string") return null;
  if (candidate.type === "Point") {
    const coordinates = spatialCoordinate(candidate.coordinates);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "LineString") {
    const coordinates = spatialCoordinateSequence(candidate.coordinates, 2);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "MultiLineString") {
    const coordinates = spatialSequenceCollection(candidate.coordinates, 2, false);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "Polygon") {
    const coordinates = spatialSequenceCollection(candidate.coordinates, 4, true);
    return coordinates ? { type: candidate.type, coordinates } : null;
  }
  if (candidate.type === "MultiPolygon") {
    if (!Array.isArray(candidate.coordinates) || !candidate.coordinates.length) return null;
    const coordinates = candidate.coordinates.flatMap<SpatialPosition[][]>((polygon) => {
      const rings = spatialSequenceCollection(polygon, 4, true);
      return rings ? [rings] : [];
    });
    return coordinates.length === candidate.coordinates.length
      ? { type: candidate.type, coordinates }
      : null;
  }
  return null;
}

export function spatialFilterGeometry(value: unknown): SpatialFilterGeometry | null {
  const geometry = spatialGeometry(value);
  return geometry
    && (
      geometry.type === "Point"
      || geometry.type === "LineString"
      || geometry.type === "Polygon"
    )
    ? geometry
    : null;
}

export function spatialGeometryPositionCount(geometry: SpatialGeometry): number {
  if (geometry.type === "Point") return 1;
  if (geometry.type === "LineString") return geometry.coordinates.length;
  if (geometry.type === "MultiLineString" || geometry.type === "Polygon") {
    return geometry.coordinates.reduce((total, sequence) => total + sequence.length, 0);
  }
  return geometry.coordinates.reduce(
    (total, polygon) => total + polygon.reduce(
      (polygonTotal, ring) => polygonTotal + ring.length,
      0
    ),
    0
  );
}

/**
 * Calculates the spherical surface area of polygon geometry in square metres.
 * Interior rings are subtracted from their containing exterior ring. The
 * result is intended for governed operational aggregation, not cadastral
 * survey measurement.
 */
export function spatialGeometryAreaSquareMeters(geometry: SpatialGeometry): number | null {
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") return null;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const area = polygons.reduce((total, polygon) => {
    const exterior = sphericalRingAreaSquareMeters(polygon[0] ?? []);
    const holes = polygon.slice(1).reduce(
      (holeTotal, ring) => holeTotal + sphericalRingAreaSquareMeters(ring),
      0
    );
    return total + Math.max(0, exterior - holes);
  }, 0);
  return Number.isFinite(area) ? area : null;
}

export function spatialGeometriesIntersect(
  left: SpatialGeometry,
  right: SpatialGeometry
): boolean {
  const leftComponents = spatialGeometryComponents(left);
  const rightComponents = spatialGeometryComponents(right);
  if (leftComponents.points.some((point) => (
    rightComponents.points.some((candidate) => samePosition(point, candidate))
    || rightComponents.lines.some((line) => positionToLineDistanceMeters(point, line) === 0)
    || pointInAnySpatialPolygon(point, rightComponents.polygons)
  ))) return true;
  if (rightComponents.points.some((point) => (
    leftComponents.lines.some((line) => positionToLineDistanceMeters(point, line) === 0)
    || pointInAnySpatialPolygon(point, leftComponents.polygons)
  ))) return true;
  if (spatialSegmentsIntersect(leftComponents.lines, rightComponents.lines)) return true;
  if (leftComponents.polygons.some((polygon) => (
    rightComponents.lines.some((line) => line.some((point) => pointInSpatialPolygon(point, polygon)))
  ))) return true;
  return rightComponents.polygons.some((polygon) => (
    leftComponents.lines.some((line) => line.some((point) => pointInSpatialPolygon(point, polygon)))
  ));
}

export function spatialGeometryDistanceMeters(
  left: SpatialGeometry,
  right: SpatialGeometry
): number {
  if (spatialGeometriesIntersect(left, right)) return 0;
  const leftComponents = spatialGeometryComponents(left);
  const rightComponents = spatialGeometryComponents(right);
  const leftPositions = [
    ...leftComponents.points,
    ...leftComponents.lines.flat()
  ];
  const rightPositions = [
    ...rightComponents.points,
    ...rightComponents.lines.flat()
  ];
  const distances: number[] = [];
  for (const point of leftPositions) {
    for (const candidate of rightComponents.points) {
      distances.push(spatialGreatCircleDistanceMeters(point, candidate));
    }
    for (const line of rightComponents.lines) {
      distances.push(positionToLineDistanceMeters(point, line));
    }
  }
  for (const point of rightPositions) {
    for (const line of leftComponents.lines) {
      distances.push(positionToLineDistanceMeters(point, line));
    }
  }
  return distances.length ? Math.min(...distances) : Number.POSITIVE_INFINITY;
}

export function isLongitude(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isLatitude(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function spatialPosition(
  longitude: unknown,
  latitude: unknown,
  altitude?: unknown
): SpatialPosition | null {
  const parsedLongitude = numericCoordinate(longitude);
  const parsedLatitude = numericCoordinate(latitude);
  if (parsedLongitude === null || parsedLatitude === null) return null;
  if (!isLongitude(parsedLongitude) || !isLatitude(parsedLatitude)) return null;

  const parsedAltitude = numericCoordinate(altitude);
  return parsedAltitude === null
    ? [parsedLongitude, parsedLatitude]
    : [parsedLongitude, parsedLatitude, parsedAltitude];
}

function numericCoordinate(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function parseSpatialJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function spatialCoordinate(value: unknown): SpatialPosition | null {
  if (!Array.isArray(value)) return null;
  return spatialPosition(value[0], value[1], value[2]);
}

function spatialCoordinateSequence(
  value: unknown,
  minimumLength: number,
  closed = false
): SpatialPosition[] | null {
  if (!Array.isArray(value) || value.length < minimumLength) return null;
  const coordinates = value.flatMap<SpatialPosition>((candidate) => {
    const coordinate = spatialCoordinate(candidate);
    return coordinate ? [coordinate] : [];
  });
  if (coordinates.length !== value.length) return null;
  if (!closed) return coordinates;
  return samePosition(coordinates[0]!, coordinates.at(-1)!) ? coordinates : null;
}

function spatialSequenceCollection(
  value: unknown,
  minimumLength: number,
  closed: boolean
): SpatialPosition[][] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const sequences = value.flatMap<SpatialPosition[]>((candidate) => {
    const coordinates = spatialCoordinateSequence(candidate, minimumLength, closed);
    return coordinates ? [coordinates] : [];
  });
  return sequences.length === value.length ? sequences : null;
}

function sphericalRingAreaSquareMeters(ring: readonly SpatialPosition[]): number {
  if (ring.length < 4) return 0;
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const current = ring[index]!;
    const next = ring[index + 1]!;
    const longitudeDelta = normalizedLongitudeDeltaRadians(next[0] - current[0]);
    sum += longitudeDelta
      * (2 + Math.sin(degreesToRadians(current[1])) + Math.sin(degreesToRadians(next[1])));
  }
  return Math.abs(sum * EARTH_MEAN_RADIUS_METERS * EARTH_MEAN_RADIUS_METERS / 2);
}

function normalizedLongitudeDeltaRadians(deltaDegrees: number): number {
  const normalized = ((deltaDegrees + 540) % 360) - 180;
  return degreesToRadians(normalized);
}

type SpatialGeometryComponents = {
  lines: SpatialPosition[][];
  points: SpatialPosition[];
  polygons: SpatialPosition[][][];
};

function spatialGeometryComponents(geometry: SpatialGeometry): SpatialGeometryComponents {
  if (geometry.type === "Point") {
    return { lines: [], points: [geometry.coordinates], polygons: [] };
  }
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

function spatialSegmentsIntersect(
  leftLines: SpatialPosition[][],
  rightLines: SpatialPosition[][]
): boolean {
  return leftLines.some((left) => rightLines.some((right) => (
    spatialLineSegments(left).some(([leftStart, leftEnd]) => (
      spatialLineSegments(right).some(([rightStart, rightEnd]) => (
        spatialSegmentsCross(leftStart, leftEnd, rightStart, rightEnd)
      ))
    ))
  )));
}

function spatialLineSegments(
  line: SpatialPosition[]
): Array<[SpatialPosition, SpatialPosition]> {
  return line.slice(1).map((end, index) => [line[index]!, end]);
}

function spatialSegmentsCross(
  firstStart: SpatialPosition,
  firstEnd: SpatialPosition,
  secondStart: SpatialPosition,
  secondEnd: SpatialPosition
): boolean {
  const firstSecond = spatialOrientation(firstStart, firstEnd, secondStart);
  const firstFourth = spatialOrientation(firstStart, firstEnd, secondEnd);
  const secondFirst = spatialOrientation(secondStart, secondEnd, firstStart);
  const secondThird = spatialOrientation(secondStart, secondEnd, firstEnd);
  if (
    Math.sign(firstSecond) !== Math.sign(firstFourth)
    && Math.sign(secondFirst) !== Math.sign(secondThird)
  ) return true;
  return (
    (spatialNearZero(firstSecond) && positionOnSegment(secondStart, firstStart, firstEnd))
    || (spatialNearZero(firstFourth) && positionOnSegment(secondEnd, firstStart, firstEnd))
    || (spatialNearZero(secondFirst) && positionOnSegment(firstStart, secondStart, secondEnd))
    || (spatialNearZero(secondThird) && positionOnSegment(firstEnd, secondStart, secondEnd))
  );
}

function spatialOrientation(
  start: SpatialPosition,
  end: SpatialPosition,
  point: SpatialPosition
): number {
  return (
    (end[0] - start[0]) * (point[1] - start[1])
    - (end[1] - start[1]) * (point[0] - start[0])
  );
}

function pointInAnySpatialPolygon(
  point: SpatialPosition,
  polygons: SpatialPosition[][][]
): boolean {
  return polygons.some((polygon) => pointInSpatialPolygon(point, polygon));
}

function pointInSpatialPolygon(
  point: SpatialPosition,
  rings: SpatialPosition[][]
): boolean {
  const [outer, ...holes] = rings;
  return Boolean(
    outer
    && spatialPositionInPolygon(point, outer)
    && !holes.some((hole) => spatialPositionInPolygon(point, hole))
  );
}

function positionToLineDistanceMeters(
  point: SpatialPosition,
  line: SpatialPosition[]
): number {
  if (line.length === 1) return spatialGreatCircleDistanceMeters(point, line[0]!);
  return Math.min(...spatialLineSegments(line).map(([start, end]) => (
    positionToSegmentDistanceMeters(point, start, end)
  )));
}

function positionToSegmentDistanceMeters(
  point: SpatialPosition,
  start: SpatialPosition,
  end: SpatialPosition
): number {
  const latitudeScale = 111_320;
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

function spatialNearZero(value: number): boolean {
  return Math.abs(value) <= 1e-10;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function degreesToRadians(value: number): number {
  return value * Math.PI / 180;
}

function samePosition(left: SpatialPosition, right: SpatialPosition): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

function positionOnSegment(
  point: SpatialPosition,
  start: SpatialPosition,
  end: SpatialPosition
): boolean {
  const cross = (point[1] - start[1]) * (end[0] - start[0])
    - (point[0] - start[0]) * (end[1] - start[1]);
  if (Math.abs(cross) > 1e-10) return false;
  return point[0] >= Math.min(start[0], end[0])
    && point[0] <= Math.max(start[0], end[0])
    && point[1] >= Math.min(start[1], end[1])
    && point[1] <= Math.max(start[1], end[1]);
}

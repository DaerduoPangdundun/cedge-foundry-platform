import booleanContains from "@turf/boolean-contains";
import booleanEqual from "@turf/boolean-equal";
import {
  gridPathCells,
  latLngToCell,
  POLYGON_TO_CELLS_FLAGS,
  polygonToCellsExperimental
} from "h3-js";
import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidGeospatialExpression = () => SqlStudioServiceError;
type Position = [number, number, number?];

type SqlGeometry =
  | { type: "Point"; coordinates: Position }
  | { type: "MultiPoint"; coordinates: Position[] }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "MultiLineString"; coordinates: Position[][] }
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] }
  | { type: "GeometryCollection"; geometries: SqlGeometry[] };

type SqlGeometryValue = {
  __sqlStudioGeometry: "v1";
  geometry: SqlGeometry;
};

export type SqlGeospatialFunctionName =
  | "st_point"
  | "st_contains"
  | "st_equals"
  | "st_geomfromgeojson"
  | "st_astext"
  | "st_h3cellids";

const GEOSPATIAL_FUNCTIONS = new Set<SqlGeospatialFunctionName>([
  "st_point",
  "st_contains",
  "st_equals",
  "st_geomfromgeojson",
  "st_astext",
  "st_h3cellids"
]);

export function sqlGeospatialFunctionName(
  value: string
): SqlGeospatialFunctionName | null {
  const normalized = value.toLowerCase() as SqlGeospatialFunctionName;
  return GEOSPATIAL_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateGeospatialFunction(
  name: SqlGeospatialFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidGeospatialExpression
): SqlStudioValue {
  if (values.some((value) => value === null)) return null;
  try {
    if (name === "st_point") {
      return wrappedGeometry({
        type: "Point",
        coordinates: position(values[0], values[1], invalid)
      });
    }
    if (name === "st_geomfromgeojson") {
      return wrappedGeometry(geoJsonGeometry(stringValue(values[0], invalid), invalid));
    }

    const first = geometryValue(values[0], invalid);
    if (name === "st_astext") return geometryWkt(first);
    if (name === "st_contains") {
      return geometryContains(first, geometryValue(values[1], invalid), invalid);
    }
    if (name === "st_equals") {
      return geometriesEqual(first, geometryValue(values[1], invalid), invalid);
    }
    return geometryH3Cells(
      first,
      resolutionValue(values[1], invalid),
      booleanValue(values[2], invalid),
      invalid
    );
  } catch (error) {
    if (error instanceof Error && error.name === "SqlStudioServiceError") throw error;
    throw invalid();
  }
}

export function sqlGeospatialFunctionType(
  name: SqlGeospatialFunctionName
): SqlStudioColumnType {
  if (name === "st_contains" || name === "st_equals") return "boolean";
  if (name === "st_astext") return "string";
  if (name === "st_h3cellids") return "array";
  return "struct";
}

export function sqlValidateGeospatialFunctionArguments(
  name: SqlGeospatialFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidGeospatialExpression
): void {
  const expectedCount = name === "st_h3cellids"
    ? 3
    : name === "st_point" || name === "st_contains" || name === "st_equals" ? 2 : 1;
  if (argumentTypes.length !== expectedCount) throw invalid();
  if (name === "st_point") {
    if (argumentTypes.some((type) => !isNumericType(type))) throw invalid();
    return;
  }
  if (name === "st_geomfromgeojson") {
    if (argumentTypes[0] !== "string") throw invalid();
    return;
  }
  if (argumentTypes[0] !== "struct") throw invalid();
  if (
    (name === "st_contains" || name === "st_equals")
    && argumentTypes[1] !== "struct"
  ) throw invalid();
  if (
    name === "st_h3cellids"
    && (!isNumericType(argumentTypes[1]!) || argumentTypes[2] !== "boolean")
  ) throw invalid();
}

export function sqlIsGeospatialGeometryValue(
  value: SqlStudioValue
): boolean {
  return isRecord(value)
    && value.__sqlStudioGeometry === "v1"
    && isRecord(value.geometry);
}

function wrappedGeometry(geometry: SqlGeometry): SqlStudioValue {
  return {
    __sqlStudioGeometry: "v1",
    geometry
  } as unknown as SqlStudioValue;
}

function geometryValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidGeospatialExpression
): SqlGeometry {
  if (!sqlIsGeospatialGeometryValue(value as SqlStudioValue)) throw invalid();
  return (value as unknown as SqlGeometryValue).geometry;
}

function geoJsonGeometry(
  value: string,
  invalid: InvalidGeospatialExpression
): SqlGeometry {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw invalid();
  }
  if (isRecord(parsed) && parsed.type === "Feature") parsed = parsed.geometry;
  if (!isRecord(parsed) || typeof parsed.type !== "string") throw invalid();
  if (parsed.type === "Point") {
    return { type: parsed.type, coordinates: parsedPosition(parsed.coordinates, invalid) };
  }
  if (parsed.type === "MultiPoint") {
    return {
      type: parsed.type,
      coordinates: parsedPositions(parsed.coordinates, 1, false, invalid)
    };
  }
  if (parsed.type === "LineString") {
    return {
      type: parsed.type,
      coordinates: parsedPositions(parsed.coordinates, 2, false, invalid)
    };
  }
  if (parsed.type === "MultiLineString") {
    return {
      type: parsed.type,
      coordinates: parsedRings(parsed.coordinates, 2, false, invalid)
    };
  }
  if (parsed.type === "Polygon") {
    return {
      type: parsed.type,
      coordinates: parsedRings(parsed.coordinates, 4, true, invalid)
    };
  }
  if (parsed.type === "MultiPolygon") {
    if (!Array.isArray(parsed.coordinates) || !parsed.coordinates.length) throw invalid();
    return {
      type: parsed.type,
      coordinates: parsed.coordinates.map((polygon) =>
        parsedRings(polygon, 4, true, invalid)
      )
    };
  }
  if (parsed.type === "GeometryCollection") {
    if (!Array.isArray(parsed.geometries)) throw invalid();
    return {
      type: parsed.type,
      geometries: parsed.geometries.map((geometry) =>
        geoJsonGeometry(JSON.stringify(geometry), invalid)
      )
    };
  }
  throw invalid();
}

function parsedPosition(
  value: unknown,
  invalid: InvalidGeospatialExpression
): Position {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 3)) throw invalid();
  const coordinate = position(value[0], value[1], invalid);
  if (value.length === 3) coordinate.push(numericValue(value[2], invalid));
  return coordinate;
}

function parsedPositions(
  value: unknown,
  minimumLength: number,
  closed: boolean,
  invalid: InvalidGeospatialExpression
): Position[] {
  if (!Array.isArray(value) || value.length < minimumLength) throw invalid();
  const coordinates = value.map((coordinate) => parsedPosition(coordinate, invalid));
  if (closed && !samePosition(coordinates[0]!, coordinates.at(-1)!)) throw invalid();
  return coordinates;
}

function parsedRings(
  value: unknown,
  minimumLength: number,
  closed: boolean,
  invalid: InvalidGeospatialExpression
): Position[][] {
  if (!Array.isArray(value) || !value.length) throw invalid();
  return value.map((ring) =>
    parsedPositions(ring, minimumLength, closed, invalid)
  );
}

function geometryContains(
  left: SqlGeometry,
  right: SqlGeometry,
  invalid: InvalidGeospatialExpression
): boolean {
  if (right.type === "GeometryCollection") {
    return right.geometries.every((geometry) =>
      geometryContains(left, geometry, invalid)
    );
  }
  if (left.type === "GeometryCollection") {
    return left.geometries.some((geometry) =>
      geometryContains(geometry, right, invalid)
    );
  }
  try {
    return booleanContains(left as never, right as never);
  } catch {
    throw invalid();
  }
}

function geometriesEqual(
  left: SqlGeometry,
  right: SqlGeometry,
  invalid: InvalidGeospatialExpression
): boolean {
  if (left.type === "GeometryCollection" || right.type === "GeometryCollection") {
    if (left.type !== "GeometryCollection" || right.type !== "GeometryCollection") return false;
    if (left.geometries.length !== right.geometries.length) return false;
    const unmatched = [...right.geometries];
    return left.geometries.every((geometry) => {
      const index = unmatched.findIndex((candidate) =>
        geometriesEqual(geometry, candidate, invalid)
      );
      if (index < 0) return false;
      unmatched.splice(index, 1);
      return true;
    });
  }
  try {
    return booleanEqual(left as never, right as never);
  } catch {
    throw invalid();
  }
}

function geometryH3Cells(
  geometry: SqlGeometry,
  resolution: number,
  fullCover: boolean,
  invalid: InvalidGeospatialExpression
): string[] {
  const cells = geometryH3CellSet(geometry, resolution, fullCover, invalid);
  return [...cells].sort();
}

function geometryH3CellSet(
  geometry: SqlGeometry,
  resolution: number,
  fullCover: boolean,
  invalid: InvalidGeospatialExpression
): Set<string> {
  if (geometry.type === "Point") {
    return new Set([pointH3Cell(geometry.coordinates, resolution)]);
  }
  if (geometry.type === "MultiPoint") {
    return new Set(geometry.coordinates.map((coordinate) =>
      pointH3Cell(coordinate, resolution)
    ));
  }
  if (geometry.type === "LineString") {
    return lineH3Cells(geometry.coordinates, resolution);
  }
  if (geometry.type === "MultiLineString") {
    return unionSets(geometry.coordinates.map((line) =>
      lineH3Cells(line, resolution)
    ));
  }
  if (geometry.type === "Polygon") {
    return polygonH3Cells(geometry.coordinates, resolution, fullCover);
  }
  if (geometry.type === "MultiPolygon") {
    return unionSets(geometry.coordinates.map((polygon) =>
      polygonH3Cells(polygon, resolution, fullCover)
    ));
  }
  if (geometry.type === "GeometryCollection") {
    return unionSets(geometry.geometries.map((member) =>
      geometryH3CellSet(member, resolution, fullCover, invalid)
    ));
  }
  throw invalid();
}

function pointH3Cell(coordinate: Position, resolution: number): string {
  return latLngToCell(coordinate[1], coordinate[0], resolution);
}

function lineH3Cells(coordinates: Position[], resolution: number): Set<string> {
  const cells = new Set<string>();
  for (let index = 0; index < coordinates.length; index += 1) {
    const current = pointH3Cell(coordinates[index]!, resolution);
    cells.add(current);
    if (index > 0) {
      const previous = pointH3Cell(coordinates[index - 1]!, resolution);
      gridPathCells(previous, current).forEach((cell) => cells.add(cell));
    }
  }
  return cells;
}

function polygonH3Cells(
  coordinates: Position[][],
  resolution: number,
  fullCover: boolean
): Set<string> {
  const flag = fullCover
    ? POLYGON_TO_CELLS_FLAGS.containmentOverlapping
    : POLYGON_TO_CELLS_FLAGS.containmentCenter;
  const geoJsonCoordinates: number[][][] = coordinates.map((ring) =>
    ring.map((coordinate): number[] => [coordinate[0], coordinate[1]])
  );
  return new Set(polygonToCellsExperimental(
    geoJsonCoordinates,
    resolution,
    flag,
    true
  ));
}

function unionSets(sets: Set<string>[]): Set<string> {
  const result = new Set<string>();
  sets.forEach((set) => set.forEach((value) => result.add(value)));
  return result;
}

function geometryWkt(geometry: SqlGeometry): string {
  if (geometry.type === "Point") return `POINT (${positionWkt(geometry.coordinates)})`;
  if (geometry.type === "MultiPoint") {
    return `MULTIPOINT (${geometry.coordinates.map((point) => `(${positionWkt(point)})`).join(", ")})`;
  }
  if (geometry.type === "LineString") {
    return `LINESTRING (${positionsWkt(geometry.coordinates)})`;
  }
  if (geometry.type === "MultiLineString") {
    return `MULTILINESTRING (${geometry.coordinates.map((line) => `(${positionsWkt(line)})`).join(", ")})`;
  }
  if (geometry.type === "Polygon") {
    return `POLYGON (${geometry.coordinates.map((ring) => `(${positionsWkt(ring)})`).join(", ")})`;
  }
  if (geometry.type === "MultiPolygon") {
    return `MULTIPOLYGON (${geometry.coordinates.map((polygon) =>
      `(${polygon.map((ring) => `(${positionsWkt(ring)})`).join(", ")})`
    ).join(", ")})`;
  }
  return `GEOMETRYCOLLECTION (${geometry.geometries.map(geometryWkt).join(", ")})`;
}

function positionsWkt(coordinates: Position[]): string {
  return coordinates.map(positionWkt).join(", ");
}

function positionWkt(coordinate: Position): string {
  return coordinate
    .filter((value): value is number => value !== undefined)
    .map((value) => numberWkt(value as number))
    .join(" ");
}

function numberWkt(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function position(
  longitude: unknown,
  latitude: unknown,
  invalid: InvalidGeospatialExpression
): Position {
  const parsedLongitude = numericValue(longitude, invalid);
  const parsedLatitude = numericValue(latitude, invalid);
  if (
    parsedLongitude < -180
    || parsedLongitude > 180
    || parsedLatitude < -90
    || parsedLatitude > 90
  ) throw invalid();
  return [parsedLongitude, parsedLatitude];
}

function resolutionValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidGeospatialExpression
): number {
  const parsed = numericValue(value, invalid);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 15) throw invalid();
  return parsed;
}

function numericValue(
  value: unknown,
  invalid: InvalidGeospatialExpression
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidGeospatialExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function booleanValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidGeospatialExpression
): boolean {
  if (typeof value !== "boolean") throw invalid();
  return value;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}

function samePosition(left: Position, right: Position): boolean {
  return left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

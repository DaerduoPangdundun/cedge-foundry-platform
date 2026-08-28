import {
  validDrawingCoordinates,
  type MapCoordinate,
  type MapDrawing,
  type MapDrawingShape
} from "./mapTools";

type GeoJsonGeometry = {
  type?: unknown;
  coordinates?: unknown;
  geometries?: unknown;
};

export type MapGeoJsonParseResult =
  | { ok: true; drawings: MapDrawing[] }
  | { ok: false; error: "invalid-json" | "invalid-geometry" | "unsupported-geometry" };

export function parseMapGeoJson(
  input: string,
  idPrefix = `geojson-${Date.now()}`
): MapGeoJsonParseResult {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return { ok: false, error: "invalid-json" };
  }
  const geometries = collectGeometries(value);
  if (!geometries.ok) return geometries;
  const candidates: Array<Omit<MapDrawing, "id">> = [];
  for (const geometry of geometries.geometries) {
    const converted = convertGeometry(geometry);
    if (!converted.ok) return converted;
    candidates.push(...converted.drawings);
  }
  if (!candidates.length) return { ok: false, error: "invalid-geometry" };
  return {
    ok: true,
    drawings: candidates.map((drawing, index) => ({
      id: `${idPrefix}-${index + 1}`,
      ...drawing
    }))
  };
}

function collectGeometries(value: unknown):
  | { ok: true; geometries: GeoJsonGeometry[] }
  | { ok: false; error: "invalid-geometry" } {
  if (!isRecord(value)) return { ok: false, error: "invalid-geometry" };
  if (value.type === "FeatureCollection") {
    if (!Array.isArray(value.features)) return { ok: false, error: "invalid-geometry" };
    const geometries: GeoJsonGeometry[] = [];
    for (const feature of value.features) {
      const result = collectGeometries(feature);
      if (!result.ok) return result;
      geometries.push(...result.geometries);
    }
    return { ok: true, geometries };
  }
  if (value.type === "Feature") {
    return collectGeometries(value.geometry);
  }
  if (value.type === "GeometryCollection") {
    if (!Array.isArray(value.geometries)) return { ok: false, error: "invalid-geometry" };
    const geometries: GeoJsonGeometry[] = [];
    for (const geometry of value.geometries) {
      const result = collectGeometries(geometry);
      if (!result.ok) return result;
      geometries.push(...result.geometries);
    }
    return { ok: true, geometries };
  }
  return { ok: true, geometries: [value] };
}

function convertGeometry(geometry: GeoJsonGeometry):
  | { ok: true; drawings: Array<Omit<MapDrawing, "id">> }
  | { ok: false; error: "invalid-geometry" | "unsupported-geometry" } {
  if (typeof geometry.type !== "string") return { ok: false, error: "invalid-geometry" };
  if (geometry.type === "Point") {
    return oneDrawing("point", [geometry.coordinates]);
  }
  if (geometry.type === "LineString") {
    return oneDrawing("line", geometry.coordinates);
  }
  if (geometry.type === "Polygon") {
    if (!Array.isArray(geometry.coordinates) || !geometry.coordinates[0]) {
      return { ok: false, error: "invalid-geometry" };
    }
    return oneDrawing("polygon", geometry.coordinates[0], true);
  }
  if (geometry.type === "MultiPoint") {
    if (!Array.isArray(geometry.coordinates)) return { ok: false, error: "invalid-geometry" };
    return manyDrawings("point", geometry.coordinates);
  }
  if (geometry.type === "MultiLineString") {
    if (!Array.isArray(geometry.coordinates)) return { ok: false, error: "invalid-geometry" };
    return manyDrawings("line", geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates)) return { ok: false, error: "invalid-geometry" };
    return manyDrawings(
      "polygon",
      geometry.coordinates.map((polygon) => Array.isArray(polygon) ? polygon[0] : null),
      true
    );
  }
  return { ok: false, error: "unsupported-geometry" };
}

function oneDrawing(
  shape: MapDrawingShape,
  value: unknown,
  removeClosingPoint = false
): ReturnType<typeof convertGeometry> {
  const coordinates = coordinatesFrom(value);
  if (!coordinates) return { ok: false, error: "invalid-geometry" };
  const normalized = removeClosingPoint ? withoutClosingPoint(coordinates) : coordinates;
  return validDrawingCoordinates(normalized, shape)
    ? { ok: true, drawings: [{ shape, coordinates: normalized }] }
    : { ok: false, error: "invalid-geometry" };
}

function manyDrawings(
  shape: MapDrawingShape,
  values: unknown[],
  removeClosingPoint = false
): ReturnType<typeof convertGeometry> {
  const drawings: Array<Omit<MapDrawing, "id">> = [];
  for (const value of values) {
    const result = oneDrawing(shape, shape === "point" ? [value] : value, removeClosingPoint);
    if (!result.ok) return result;
    drawings.push(...result.drawings);
  }
  return drawings.length
    ? { ok: true, drawings }
    : { ok: false, error: "invalid-geometry" };
}

function coordinatesFrom(value: unknown): MapCoordinate[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap<MapCoordinate>((coordinate) => (
    Array.isArray(coordinate)
    && coordinate.length >= 2
    && typeof coordinate[0] === "number"
    && typeof coordinate[1] === "number"
      ? [[coordinate[0], coordinate[1]]]
      : []
  )).length === value.length
    ? value.map((coordinate) => [
        (coordinate as number[])[0]!,
        (coordinate as number[])[1]!
      ])
    : null;
}

function withoutClosingPoint(coordinates: MapCoordinate[]): MapCoordinate[] {
  const first = coordinates[0];
  const last = coordinates.at(-1);
  return first && last && first[0] === last[0] && first[1] === last[1]
    ? coordinates.slice(0, -1)
    : coordinates;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

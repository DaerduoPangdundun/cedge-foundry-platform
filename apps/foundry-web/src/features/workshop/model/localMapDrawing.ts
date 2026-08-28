import type {
  WorkshopMapDrawShape,
  WorkshopMapShapeOutputType
} from "#shared/workshop";
import type { MapDistanceUnits } from "../../map/model/settings/mapUserSettings";
import { bufferMapDrawing } from "../../map/model/tools/mapDrawingOperations";
import type { MapDrawing } from "../../map/model/tools/mapTools";

export type WorkshopMapCoordinate = [number, number];

export type WorkshopMapShapeGeometry =
  | { type: "Point"; coordinates: WorkshopMapCoordinate }
  | { type: "LineString"; coordinates: WorkshopMapCoordinate[] }
  | { type: "Polygon"; coordinates: WorkshopMapCoordinate[][] }
  | { type: "GeometryCollection"; geometries: WorkshopMapShapeGeometry[] };

export interface WorkshopMapDrawnShape {
  id: string;
  kind: WorkshopMapDrawShape;
  geometry: WorkshopMapShapeGeometry;
  color: string;
  opacity: number;
}

export interface WorkshopMapShapeEditVertex {
  key: string;
  coordinate: WorkshopMapCoordinate;
}

/**
 * Applies the Map widget's single-draw contract after a shape is completed.
 * In single-draw mode the newly completed shape replaces the previous shape;
 * otherwise the shape is appended to the current collection.
 */
export function workshopMapShapesAfterCompletion(
  existing: readonly WorkshopMapDrawnShape[],
  completed: WorkshopMapDrawnShape,
  singleDrawMode: boolean
): WorkshopMapDrawnShape[] {
  return singleDrawMode ? [completed] : [...existing, completed];
}

export function workshopMapShapesAfterOperation(
  existing: readonly WorkshopMapDrawnShape[],
  clearShapesAfterOperation: boolean
): WorkshopMapDrawnShape[] {
  return clearShapesAfterOperation ? [] : [...existing];
}

export function workshopMapShapeWithAntimeridianSplit(
  shape: WorkshopMapDrawnShape,
  enabled: boolean
): WorkshopMapDrawnShape {
  if (!enabled) return shape;
  const parts = antimeridianGeometryParts(shape.geometry);
  return {
    ...shape,
    geometry: parts.length === 1
      ? parts[0]!
      : { type: "GeometryCollection", geometries: parts }
  };
}

export function workshopMapShapeEditVertices(
  shape: WorkshopMapDrawnShape
): WorkshopMapShapeEditVertex[] {
  return geometryEditVertices(shape.geometry);
}

export function workshopMapShapeEditVerticesGeoJson(
  shape: WorkshopMapDrawnShape | undefined
): {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "Point"; coordinates: WorkshopMapCoordinate };
    properties: { shapeId: string; vertexKey: string };
  }>;
} {
  return {
    type: "FeatureCollection",
    features: shape ? workshopMapShapeEditVertices(shape).map((vertex) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: vertex.coordinate },
      properties: { shapeId: shape.id, vertexKey: vertex.key }
    })) : []
  };
}

export function workshopMapShapeAfterVertexMove(
  shape: WorkshopMapDrawnShape,
  vertexKey: string,
  coordinate: WorkshopMapCoordinate
): WorkshopMapDrawnShape {
  const geometry = geometryAfterVertexMove(shape.geometry, vertexKey, coordinate);
  return geometry === shape.geometry ? shape : { ...shape, geometry };
}

export function workshopMapShapeTranslated(
  shape: WorkshopMapDrawnShape,
  from: WorkshopMapCoordinate,
  to: WorkshopMapCoordinate
): WorkshopMapDrawnShape | undefined {
  if (![...from, ...to].every(Number.isFinite)) return undefined;
  const longitudeDelta = to[0] - from[0];
  const latitudeDelta = to[1] - from[1];
  const geometry = translateGeometry(shape.geometry, longitudeDelta, latitudeDelta);
  return geometry ? { ...shape, geometry } : undefined;
}

export function workshopMapShapeBuffered(
  shape: WorkshopMapDrawnShape,
  distance: number,
  units: MapDistanceUnits
): WorkshopMapDrawnShape | undefined {
  const geometries = shape.geometry.type === "GeometryCollection"
    ? shape.geometry.geometries
    : [shape.geometry];
  const buffered = geometries.flatMap((geometry, index) => {
    const drawing = drawingFromGeometry(shape, geometry, index);
    if (!drawing) return [];
    const result = bufferMapDrawing(drawing, distance, units);
    if (!result.ok) return [];
    const ring = result.drawing.coordinates;
    return ring.length >= 3 ? [{
      type: "Polygon" as const,
      coordinates: [[...ring, ring[0]!]]
    }] : [];
  });
  if (!buffered.length || buffered.length !== geometries.length) return undefined;
  return {
    ...shape,
    kind: "polygon",
    geometry: buffered.length === 1
      ? buffered[0]!
      : { type: "GeometryCollection", geometries: buffered }
  };
}

export function workshopMapDrawnShape({
  color,
  coordinates,
  id,
  kind,
  opacity
}: {
  color: string;
  coordinates: readonly WorkshopMapCoordinate[];
  id: string;
  kind: WorkshopMapDrawShape;
  opacity: number;
}): WorkshopMapDrawnShape | undefined {
  const boundedOpacity = Math.max(0, Math.min(1, opacity));
  if (kind === "point") {
    const point = coordinates[0];
    return point ? {
      id,
      kind,
      geometry: { type: "Point", coordinates: point },
      color,
      opacity: boundedOpacity
    } : undefined;
  }
  if (kind === "line") {
    return coordinates.length >= 2 ? {
      id,
      kind,
      geometry: { type: "LineString", coordinates: [...coordinates] },
      color,
      opacity: boundedOpacity
    } : undefined;
  }
  if (kind === "rectangle") {
    const start = coordinates[0];
    const end = coordinates[1];
    if (!start || !end) return undefined;
    return {
      id,
      kind,
      geometry: {
        type: "Polygon",
        coordinates: [[
          start,
          [end[0], start[1]],
          end,
          [start[0], end[1]],
          start
        ]]
      },
      color,
      opacity: boundedOpacity
    };
  }
  if (kind === "circle") {
    const center = coordinates[0];
    const edge = coordinates[1];
    if (!center || !edge) return undefined;
    return {
      id,
      kind,
      geometry: {
        type: "Polygon",
        coordinates: [circleCoordinates(center, edge)]
      },
      color,
      opacity: boundedOpacity
    };
  }
  if (coordinates.length < 3) return undefined;
  const ring = [...coordinates];
  if (!sameCoordinate(ring[0]!, ring[ring.length - 1]!)) ring.push(ring[0]!);
  return {
    id,
    kind,
    geometry: { type: "Polygon", coordinates: [ring] },
    color,
    opacity: boundedOpacity
  };
}

export function workshopMapShapesGeoJson(
  shapes: readonly WorkshopMapDrawnShape[]
): {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id: string;
    geometry: WorkshopMapShapeGeometry;
    properties: {
      id: string;
      kind: WorkshopMapDrawShape;
      color: string;
      opacity: number;
    };
  }>;
} {
  return {
    type: "FeatureCollection",
    features: shapes.map((shape) => ({
      type: "Feature",
      id: shape.id,
      geometry: shape.geometry,
      properties: {
        id: shape.id,
        kind: shape.kind,
        color: shape.color,
        opacity: shape.opacity
      }
    }))
  };
}

export function workshopMapShapesRenderGeoJson(
  shapes: readonly WorkshopMapDrawnShape[]
): ReturnType<typeof workshopMapShapesGeoJson> {
  return {
    type: "FeatureCollection",
    features: shapes.flatMap((shape) => {
      const geometries = flattenParsedGeometry(shape.geometry);
      return geometries.map((geometry, index) => ({
        type: "Feature" as const,
        id: geometries.length === 1 ? shape.id : `${shape.id}:${index + 1}`,
        geometry,
        properties: {
          id: shape.id,
          kind: shape.kind,
          color: shape.color,
          opacity: shape.opacity
        }
      }));
    })
  };
}

export function workshopMapShapesGeometryCollection(
  shapes: readonly WorkshopMapDrawnShape[]
): {
  type: "GeometryCollection";
  geometries: WorkshopMapShapeGeometry[];
} {
  return {
    type: "GeometryCollection",
    geometries: shapes.map((shape) => shape.geometry)
  };
}

export function workshopMapShapeOutput(
  shapes: readonly WorkshopMapDrawnShape[],
  outputType: WorkshopMapShapeOutputType
): string {
  if (!shapes.length) return "";
  if (outputType === "wkt") return shapes.map((shape) => geometryWkt(shape.geometry)).join("\n");
  if (outputType === "geojson_geometry_collection") {
    return JSON.stringify(workshopMapShapesGeometryCollection(shapes));
  }
  if (outputType === "geojson_feature") {
    if (shapes.length === 1) return JSON.stringify(workshopMapShapesGeoJson(shapes).features[0]);
    return JSON.stringify({
      type: "Feature" as const,
      id: "drawn-shapes",
      geometry: workshopMapShapesGeometryCollection(shapes),
      properties: {
        id: "drawn-shapes",
        kind: "collection",
        color: shapes[0]?.color,
        opacity: shapes[0]?.opacity
      }
    });
  }
  return JSON.stringify(workshopMapShapesGeoJson(shapes));
}

export function workshopMapDrawnShapesFromOutput(
  serialized: string | undefined,
  outputType: WorkshopMapShapeOutputType,
  fallbackColor: string,
  fallbackOpacity: number
): WorkshopMapDrawnShape[] {
  const value = serialized?.trim();
  if (!value) return [];
  return outputType === "wkt"
    ? parseWktShapes(value, fallbackColor, fallbackOpacity)
    : parseGeoJsonShapes(value, fallbackColor, fallbackOpacity);
}

function parseGeoJsonShapes(
  serialized: string,
  fallbackColor: string,
  fallbackOpacity: number
): WorkshopMapDrawnShape[] {
  try {
    const parsed = JSON.parse(serialized) as {
      type?: unknown;
      features?: unknown;
      geometry?: unknown;
      properties?: unknown;
      id?: unknown;
    };
    const features = parsed.type === "FeatureCollection" && Array.isArray(parsed.features)
      ? parsed.features
      : parsed.type === "Feature" ? [parsed] : [];
    const parsedFeatures = features.flatMap((feature, index) => {
      if (!feature || typeof feature !== "object") return [];
      const candidate = feature as {
        geometry?: unknown;
        properties?: unknown;
        id?: unknown;
      };
      const geometry = parsedGeometry(candidate.geometry);
      if (!geometry) return [];
      const properties = candidate.properties && typeof candidate.properties === "object"
        ? candidate.properties as Record<string, unknown>
        : {};
      const kind = parsedKind(properties.kind, geometry);
      const color = typeof properties.color === "string" && /^#[0-9a-f]{6}$/i.test(properties.color)
        ? properties.color
        : fallbackColor;
      const opacity = typeof properties.opacity === "number"
        ? Math.max(0, Math.min(1, properties.opacity))
        : fallbackOpacity;
      const geometryParts = geometry.type === "GeometryCollection"
        && properties.kind !== "collection"
        ? [geometry]
        : flattenParsedGeometry(geometry);
      return geometryParts.map((part, partIndex) => ({
        id: typeof candidate.id === "string"
          ? candidate.id
          : typeof properties.id === "string" ? properties.id : `shape-${index + 1}${partIndex ? `-${partIndex + 1}` : ""}`,
        kind: parsedKind(properties.kind, part),
        geometry: part,
        color,
        opacity
      }));
    });
    if (parsed.type === "GeometryCollection" && Array.isArray((parsed as { geometries?: unknown }).geometries)) {
      const geometry = parsedGeometry(parsed);
      return geometry
        ? flattenParsedGeometry(geometry).map((part, index) => ({
            id: `shape-${index + 1}`,
            kind: parsedKind(undefined, part),
            geometry: part,
            color: fallbackColor,
            opacity: fallbackOpacity
          }))
        : [];
    }
    return parsedFeatures;
  } catch {
    return [];
  }
}

function parseWktShapes(
  serialized: string,
  color: string,
  opacity: number
): WorkshopMapDrawnShape[] {
  return serialized.split(/\r?\n/).reduce<WorkshopMapDrawnShape[]>((shapes, line, index) => {
    const point = /^POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)$/i.exec(line);
    if (point) {
      shapes.push({
      id: `shape-${index + 1}`,
      kind: "point",
      geometry: {
        type: "Point",
        coordinates: [Number(point[1]), Number(point[2])] as WorkshopMapCoordinate
      },
      color,
      opacity
      });
      return shapes;
    }
    const lineString = /^LINESTRING\s*\((.+)\)$/i.exec(line);
    if (lineString) {
      const coordinates = parsedWktCoordinates(lineString[1]);
      if (coordinates.length >= 2) {
        shapes.push({
          id: `shape-${index + 1}`,
          kind: "line",
          geometry: { type: "LineString", coordinates },
          color,
          opacity
        });
      }
      return shapes;
    }
    const polygon = /^POLYGON\s*\(\((.+)\)\)$/i.exec(line);
    if (polygon) {
      const coordinates = parsedWktCoordinates(polygon[1]);
      if (coordinates.length >= 4) {
        shapes.push({
          id: `shape-${index + 1}`,
          kind: "polygon",
          geometry: { type: "Polygon", coordinates: [coordinates] },
          color,
          opacity
        });
      }
      return shapes;
    }
    return shapes;
  }, []);
}

function parsedWktCoordinates(value: string | undefined): WorkshopMapCoordinate[] {
  return (value ?? "").split(",").flatMap((pair) => {
    const [longitude, latitude] = pair.trim().split(/\s+/).map(Number);
    return Number.isFinite(longitude) && Number.isFinite(latitude)
      ? [[longitude!, latitude!] as WorkshopMapCoordinate]
      : [];
  });
}

function parsedGeometry(value: unknown): WorkshopMapShapeGeometry | undefined {
  if (!value || typeof value !== "object") return undefined;
  const geometry = value as { type?: unknown; coordinates?: unknown };
  if (geometry.type === "Point") {
    const coordinate = parsedCoordinate(geometry.coordinates);
    return coordinate ? { type: "Point", coordinates: coordinate } : undefined;
  }
  if (geometry.type === "LineString" && Array.isArray(geometry.coordinates)) {
    const coordinates = geometry.coordinates.flatMap((entry) => {
      const coordinate = parsedCoordinate(entry);
      return coordinate ? [coordinate] : [];
    });
    return coordinates.length >= 2 ? { type: "LineString", coordinates } : undefined;
  }
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    const rings = geometry.coordinates.flatMap((ring) => {
      if (!Array.isArray(ring)) return [];
      const coordinates = ring.flatMap((entry) => {
        const coordinate = parsedCoordinate(entry);
        return coordinate ? [coordinate] : [];
      });
      return coordinates.length >= 4 ? [coordinates] : [];
    });
    return rings.length ? { type: "Polygon", coordinates: rings } : undefined;
  }
  if (geometry.type === "GeometryCollection" && Array.isArray((geometry as { geometries?: unknown }).geometries)) {
    const geometries = (geometry as { geometries: unknown[] }).geometries.flatMap((entry) => {
      const parsed = parsedGeometry(entry);
      return parsed ? [parsed] : [];
    });
    return geometries.length ? { type: "GeometryCollection", geometries } : undefined;
  }
  return undefined;
}

function flattenParsedGeometry(
  geometry: WorkshopMapShapeGeometry
): Exclude<WorkshopMapShapeGeometry, { type: "GeometryCollection" }>[] {
  return geometry.type === "GeometryCollection"
    ? geometry.geometries.flatMap(flattenParsedGeometry)
    : [geometry];
}

function parsedCoordinate(value: unknown): WorkshopMapCoordinate | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const longitude = Number(value[0]);
  const latitude = Number(value[1]);
  return Number.isFinite(longitude) && Number.isFinite(latitude)
    ? [longitude, latitude]
    : undefined;
}

function parsedKind(
  value: unknown,
  geometry: WorkshopMapShapeGeometry
): WorkshopMapDrawShape {
  if (
    value === "point"
    || value === "line"
    || value === "polygon"
    || value === "rectangle"
    || value === "circle"
  ) return value;
  return geometry.type === "Point" ? "point" : geometry.type === "LineString" ? "line" : "polygon";
}

function geometryWkt(geometry: WorkshopMapShapeGeometry): string {
  if (geometry.type === "Point") {
    return `POINT (${coordinateWkt(geometry.coordinates)})`;
  }
  if (geometry.type === "LineString") {
    return `LINESTRING (${geometry.coordinates.map(coordinateWkt).join(", ")})`;
  }
  if (geometry.type === "GeometryCollection") {
    return `GEOMETRYCOLLECTION (${geometry.geometries.map(geometryWkt).join(", ")})`;
  }
  return `POLYGON ((${geometry.coordinates[0]?.map(coordinateWkt).join(", ") ?? ""}))`;
}

function coordinateWkt(coordinate: WorkshopMapCoordinate): string {
  return `${coordinate[0]} ${coordinate[1]}`;
}

function circleCoordinates(
  center: WorkshopMapCoordinate,
  edge: WorkshopMapCoordinate
): WorkshopMapCoordinate[] {
  const latitudeRadians = center[1] * Math.PI / 180;
  const longitudeScale = Math.max(0.000001, Math.cos(latitudeRadians));
  const deltaLongitude = (edge[0] - center[0]) * longitudeScale;
  const deltaLatitude = edge[1] - center[1];
  const radius = Math.sqrt(deltaLongitude ** 2 + deltaLatitude ** 2);
  const coordinates = Array.from({ length: 48 }, (_, index): WorkshopMapCoordinate => {
    const angle = 2 * Math.PI * index / 48;
    return [
      center[0] + Math.cos(angle) * radius / longitudeScale,
      center[1] + Math.sin(angle) * radius
    ];
  });
  coordinates.push(coordinates[0]!);
  return coordinates;
}

function antimeridianGeometryParts(
  geometry: WorkshopMapShapeGeometry
): WorkshopMapShapeGeometry[] {
  if (geometry.type === "Point") {
    return [{
      type: "Point",
      coordinates: [normalizedLongitude(geometry.coordinates[0]), geometry.coordinates[1]]
    }];
  }
  if (geometry.type === "LineString") return splitLineAtAntimeridian(geometry.coordinates);
  if (geometry.type === "GeometryCollection") {
    return geometry.geometries.flatMap(antimeridianGeometryParts);
  }
  return splitPolygonAtAntimeridian(geometry.coordinates);
}

function splitLineAtAntimeridian(
  coordinates: readonly WorkshopMapCoordinate[]
): WorkshopMapShapeGeometry[] {
  if (coordinates.length < 2) return [];
  const normalized = coordinates.map(([longitude, latitude]): WorkshopMapCoordinate => (
    [normalizedLongitude(longitude), latitude]
  ));
  const parts: WorkshopMapCoordinate[][] = [];
  let current: WorkshopMapCoordinate[] = [normalized[0]!];
  for (let index = 1; index < normalized.length; index += 1) {
    const start = normalized[index - 1]!;
    const end = normalized[index]!;
    const delta = end[0] - start[0];
    if (Math.abs(delta) <= 180) {
      current.push(end);
      continue;
    }
    const adjustedEndLongitude = delta < -180 ? end[0] + 360 : end[0] - 360;
    const boundary = delta < -180 ? 180 : -180;
    const oppositeBoundary = boundary === 180 ? -180 : 180;
    const ratio = (boundary - start[0]) / (adjustedEndLongitude - start[0]);
    const latitude = start[1] + (end[1] - start[1]) * ratio;
    current.push([boundary, latitude]);
    if (current.length >= 2) parts.push(deduplicatedCoordinates(current));
    current = [[oppositeBoundary, latitude], end];
  }
  if (current.length >= 2) parts.push(deduplicatedCoordinates(current));
  return parts
    .filter((part) => part.length >= 2)
    .map((part) => ({ type: "LineString" as const, coordinates: part }));
}

function splitPolygonAtAntimeridian(
  rings: readonly WorkshopMapCoordinate[][]
): WorkshopMapShapeGeometry[] {
  const outer = rings[0];
  if (!outer || outer.length < 4) return [];
  const unwrappedOuter = unwrapRing(outer);
  if (unwrappedOuter.length < 3) return [];
  const outerMean = meanLongitude(unwrappedOuter);
  const unwrappedRings = [
    unwrappedOuter,
    ...rings.slice(1).map((ring) => alignedRing(unwrapRing(ring), outerMean))
  ];
  const minimum = Math.min(...unwrappedOuter.map(([longitude]) => longitude));
  const maximum = Math.max(...unwrappedOuter.map(([longitude]) => longitude));
  const firstBand = Math.floor((minimum + 180) / 360);
  const lastBand = Math.floor((maximum + 180 - Number.EPSILON) / 360);
  const polygons: WorkshopMapShapeGeometry[] = [];
  for (let band = firstBand; band <= lastBand; band += 1) {
    const west = -180 + 360 * band;
    const east = 180 + 360 * band;
    const clippedOuter = clippedRing(unwrappedRings[0]!, west, east);
    if (clippedOuter.length < 4) continue;
    const shift = 360 * band;
    const shiftedOuter = clippedOuter.map(([longitude, latitude]): WorkshopMapCoordinate => (
      [boundedWorldLongitude(longitude - shift), latitude]
    ));
    const shiftedHoles = unwrappedRings.slice(1).flatMap((ring) => {
      const clipped = clippedRing(ring, west, east);
      return clipped.length >= 4 ? [clipped.map(([longitude, latitude]): WorkshopMapCoordinate => (
        [boundedWorldLongitude(longitude - shift), latitude]
      ))] : [];
    });
    polygons.push({ type: "Polygon", coordinates: [shiftedOuter, ...shiftedHoles] });
  }
  return polygons;
}

function unwrapRing(
  ring: readonly WorkshopMapCoordinate[]
): WorkshopMapCoordinate[] {
  const source = ring.length > 1 && sameCoordinate(ring[0]!, ring[ring.length - 1]!)
    ? ring.slice(0, -1)
    : [...ring];
  if (!source.length) return [];
  const unwrapped: WorkshopMapCoordinate[] = [[
    normalizedLongitude(source[0]![0]),
    source[0]![1]
  ]];
  for (const [index, coordinate] of source.entries()) {
    if (index === 0) continue;
    let longitude = normalizedLongitude(coordinate[0]);
    const previous = unwrapped[unwrapped.length - 1]![0];
    while (longitude - previous > 180) longitude -= 360;
    while (longitude - previous < -180) longitude += 360;
    unwrapped.push([longitude, coordinate[1]]);
  }
  return deduplicatedCoordinates(unwrapped);
}

function alignedRing(
  ring: readonly WorkshopMapCoordinate[],
  targetMean: number
): WorkshopMapCoordinate[] {
  if (!ring.length) return [];
  const shift = Math.round((targetMean - meanLongitude(ring)) / 360) * 360;
  return ring.map(([longitude, latitude]) => [longitude + shift, latitude]);
}

function clippedRing(
  ring: readonly WorkshopMapCoordinate[],
  west: number,
  east: number
): WorkshopMapCoordinate[] {
  const clipped = clipAgainstLongitude(
    clipAgainstLongitude(ring, west, true),
    east,
    false
  );
  const deduplicated = deduplicatedCoordinates(clipped);
  if (deduplicated.length < 3) return [];
  return [...deduplicated, deduplicated[0]!];
}

function clipAgainstLongitude(
  coordinates: readonly WorkshopMapCoordinate[],
  boundary: number,
  keepGreater: boolean
): WorkshopMapCoordinate[] {
  if (!coordinates.length) return [];
  const output: WorkshopMapCoordinate[] = [];
  let previous = coordinates[coordinates.length - 1]!;
  let previousInside = keepGreater ? previous[0] >= boundary : previous[0] <= boundary;
  for (const current of coordinates) {
    const currentInside = keepGreater ? current[0] >= boundary : current[0] <= boundary;
    if (currentInside !== previousInside) {
      const denominator = current[0] - previous[0];
      const ratio = denominator === 0 ? 0 : (boundary - previous[0]) / denominator;
      output.push([
        boundary,
        previous[1] + (current[1] - previous[1]) * ratio
      ]);
    }
    if (currentInside) output.push(current);
    previous = current;
    previousInside = currentInside;
  }
  return output;
}

function geometryEditVertices(
  geometry: WorkshopMapShapeGeometry,
  prefix = ""
): WorkshopMapShapeEditVertex[] {
  if (geometry.type === "Point") {
    return [{ key: `${prefix}point`, coordinate: geometry.coordinates }];
  }
  if (geometry.type === "LineString") {
    return geometry.coordinates.map((coordinate, index) => ({
      key: `${prefix}line:${index}`,
      coordinate
    }));
  }
  if (geometry.type === "Polygon") {
    return geometry.coordinates.flatMap((ring, ringIndex) => {
      const vertexCount = ring.length > 1 && sameCoordinate(ring[0]!, ring[ring.length - 1]!)
        ? ring.length - 1
        : ring.length;
      return ring.slice(0, vertexCount).map((coordinate, index) => ({
        key: `${prefix}polygon:${ringIndex}:${index}`,
        coordinate
      }));
    });
  }
  return geometry.geometries.flatMap((part, index) => (
    geometryEditVertices(part, `${prefix}geometry:${index}/`)
  ));
}

function geometryAfterVertexMove(
  geometry: WorkshopMapShapeGeometry,
  vertexKey: string,
  coordinate: WorkshopMapCoordinate
): WorkshopMapShapeGeometry {
  if (geometry.type === "GeometryCollection") {
    const match = /^geometry:(\d+)\/(.+)$/.exec(vertexKey);
    if (!match) return geometry;
    const index = Number(match[1]);
    const part = geometry.geometries[index];
    if (!part) return geometry;
    const updated = geometryAfterVertexMove(part, match[2]!, coordinate);
    if (updated === part) return geometry;
    return {
      ...geometry,
      geometries: geometry.geometries.map((candidate, partIndex) => (
        partIndex === index ? updated : candidate
      ))
    };
  }
  if (geometry.type === "Point") {
    return vertexKey === "point" ? { ...geometry, coordinates: coordinate } : geometry;
  }
  if (geometry.type === "LineString") {
    const match = /^line:(\d+)$/.exec(vertexKey);
    const index = match ? Number(match[1]) : -1;
    if (!geometry.coordinates[index]) return geometry;
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((candidate, coordinateIndex) => (
        coordinateIndex === index ? coordinate : candidate
      ))
    };
  }
  const match = /^polygon:(\d+):(\d+)$/.exec(vertexKey);
  if (!match) return geometry;
  const ringIndex = Number(match[1]);
  const coordinateIndex = Number(match[2]);
  const ring = geometry.coordinates[ringIndex];
  if (!ring?.[coordinateIndex]) return geometry;
  const closed = ring.length > 1 && sameCoordinate(ring[0]!, ring[ring.length - 1]!);
  const updatedRing = ring.map((candidate, index) => (
    index === coordinateIndex || (closed && coordinateIndex === 0 && index === ring.length - 1)
      ? coordinate
      : candidate
  ));
  return {
    ...geometry,
    coordinates: geometry.coordinates.map((candidate, index) => (
      index === ringIndex ? updatedRing : candidate
    ))
  };
}

function translateGeometry(
  geometry: WorkshopMapShapeGeometry,
  longitudeDelta: number,
  latitudeDelta: number
): WorkshopMapShapeGeometry | undefined {
  if (geometry.type === "GeometryCollection") {
    const geometries = geometry.geometries.map((part) => (
      translateGeometry(part, longitudeDelta, latitudeDelta)
    ));
    return geometries.every((part): part is WorkshopMapShapeGeometry => Boolean(part))
      ? { ...geometry, geometries }
      : undefined;
  }
  const translate = ([longitude, latitude]: WorkshopMapCoordinate): WorkshopMapCoordinate | undefined => {
    const nextLatitude = latitude + latitudeDelta;
    if (!Number.isFinite(nextLatitude) || nextLatitude < -90 || nextLatitude > 90) {
      return undefined;
    }
    return [normalizedLongitude(longitude + longitudeDelta), nextLatitude];
  };
  if (geometry.type === "Point") {
    const coordinate = translate(geometry.coordinates);
    return coordinate ? { ...geometry, coordinates: coordinate } : undefined;
  }
  if (geometry.type === "LineString") {
    const coordinates = geometry.coordinates.map(translate);
    return coordinates.every((coordinate): coordinate is WorkshopMapCoordinate => Boolean(coordinate))
      ? { ...geometry, coordinates }
      : undefined;
  }
  const coordinates = geometry.coordinates.map((ring) => ring.map(translate));
  return coordinates.every((ring) => (
    ring.every((coordinate): coordinate is WorkshopMapCoordinate => Boolean(coordinate))
  )) ? {
    ...geometry,
    coordinates: coordinates as WorkshopMapCoordinate[][]
  } : undefined;
}

function drawingFromGeometry(
  shape: WorkshopMapDrawnShape,
  geometry: WorkshopMapShapeGeometry,
  index: number
): MapDrawing | undefined {
  if (geometry.type === "GeometryCollection") return undefined;
  if (geometry.type === "Point") {
    return { id: `${shape.id}:${index}`, shape: "point", coordinates: [geometry.coordinates] };
  }
  if (geometry.type === "LineString") {
    return { id: `${shape.id}:${index}`, shape: "line", coordinates: geometry.coordinates };
  }
  if (geometry.coordinates.length !== 1) return undefined;
  const ring = geometry.coordinates[0];
  if (!ring) return undefined;
  return {
    id: `${shape.id}:${index}`,
    shape: "polygon",
    coordinates: ring.length > 1 && sameCoordinate(ring[0]!, ring[ring.length - 1]!)
      ? ring.slice(0, -1)
      : ring
  };
}

function deduplicatedCoordinates(
  coordinates: readonly WorkshopMapCoordinate[]
): WorkshopMapCoordinate[] {
  return coordinates.filter((coordinate, index) => (
    index === 0 || !sameCoordinate(coordinate, coordinates[index - 1]!)
  ));
}

function meanLongitude(coordinates: readonly WorkshopMapCoordinate[]): number {
  return coordinates.reduce((sum, coordinate) => sum + coordinate[0], 0) / coordinates.length;
}

function normalizedLongitude(value: number): number {
  const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 && value > 0 ? 180 : wrapped;
}

function boundedWorldLongitude(value: number): number {
  if (Math.abs(value - 180) < 1e-9) return 180;
  if (Math.abs(value + 180) < 1e-9) return -180;
  return normalizedLongitude(value);
}

function sameCoordinate(
  left: WorkshopMapCoordinate,
  right: WorkshopMapCoordinate
): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

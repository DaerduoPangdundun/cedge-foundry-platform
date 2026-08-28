import type { MapDistanceUnits } from "../settings/mapUserSettings";

export type MapCoordinate = [longitude: number, latitude: number];
export type MapToolMode = "select" | "draw" | "measure" | "annotate";
export type MapDrawingShape = "point" | "line" | "polygon" | "rectangle" | "circle";

export type MapDrawingObjectIdentity = {
  objectTypeId: string;
  objectId: string;
};

export type MapDrawingSearchAroundEdge = {
  source: MapDrawingObjectIdentity;
  target: MapDrawingObjectIdentity;
  intermediaries: MapDrawingObjectIdentity[];
};

export type MapDrawing = {
  id: string;
  shape: MapDrawingShape;
  coordinates: MapCoordinate[];
  searchAroundEdge?: MapDrawingSearchAroundEdge;
};

export type MapDrawingGeometry =
  | { type: "Point"; coordinates: MapCoordinate }
  | { type: "LineString"; coordinates: MapCoordinate[] }
  | { type: "Polygon"; coordinates: MapCoordinate[][] };

const EARTH_RADIUS_KM = 6371.0088;

export function mapPathDistanceKm(coordinates: MapCoordinate[]): number {
  let total = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    total += haversineKm(coordinates[index - 1]!, coordinates[index]!);
  }
  return total;
}

export function mapDistanceLabel(
  distanceKm: number,
  units: MapDistanceUnits = "metric"
): string {
  if (units === "imperial") {
    const miles = distanceKm * 0.6213711922;
    if (miles < 0.1) return `${Math.round(miles * 5280)} ft`;
    return `${miles < 10 ? miles.toFixed(2) : miles.toFixed(1)} mi`;
  }
  if (units === "nautical") {
    const nauticalMiles = distanceKm / 1.852;
    return `${nauticalMiles < 10 ? nauticalMiles.toFixed(2) : nauticalMiles.toFixed(1)} nmi`;
  }
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} m`;
  if (distanceKm < 10) return `${distanceKm.toFixed(2)} km`;
  return `${distanceKm.toFixed(1)} km`;
}

export function validDrawingCoordinates(
  coordinates: MapCoordinate[],
  shape: MapDrawingShape = "polygon"
): boolean {
  const requiredCount = shape === "point" ? 1 : shape === "line" ? 2 : shape === "polygon" ? 3 : 2;
  return coordinates.length >= requiredCount && coordinates.every(([longitude, latitude]) => (
    Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && longitude >= -180
    && longitude <= 180
    && latitude >= -90
    && latitude <= 90
  ));
}

export function mapDrawingGeometry(drawing: MapDrawing): MapDrawingGeometry {
  if (drawing.shape === "point") {
    return { type: "Point", coordinates: drawing.coordinates[0]! };
  }
  if (drawing.shape === "line") {
    return { type: "LineString", coordinates: drawing.coordinates };
  }
  if (drawing.shape === "rectangle") {
    return { type: "Polygon", coordinates: [mapRectangleRing(drawing.coordinates)] };
  }
  if (drawing.shape === "circle") {
    return { type: "Polygon", coordinates: [mapCircleRing(drawing.coordinates)] };
  }
  return {
    type: "Polygon",
    coordinates: [[...drawing.coordinates, drawing.coordinates[0]!]]
  };
}

export function mapRectangleRing(coordinates: MapCoordinate[]): MapCoordinate[] {
  const [first, second] = coordinates;
  if (!first || !second) return [];
  return [
    first,
    [second[0], first[1]],
    second,
    [first[0], second[1]],
    first
  ];
}

export function mapCircleRing(coordinates: MapCoordinate[], segments = 64): MapCoordinate[] {
  const [center, edge] = coordinates;
  if (!center || !edge) return [];
  const angularDistance = mapPathDistanceKm([center, edge]) / EARTH_RADIUS_KM;
  const centerLatitude = radians(center[1]);
  const centerLongitude = radians(center[0]);
  const ring = Array.from({ length: Math.max(12, segments) }, (_, index): MapCoordinate => {
    const bearing = 2 * Math.PI * index / Math.max(12, segments);
    const latitude = Math.asin(
      Math.sin(centerLatitude) * Math.cos(angularDistance)
      + Math.cos(centerLatitude) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const longitude = centerLongitude + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(centerLatitude),
      Math.cos(angularDistance) - Math.sin(centerLatitude) * Math.sin(latitude)
    );
    return [degrees(longitude), degrees(latitude)];
  });
  return [...ring, ring[0]!];
}

function haversineKm(from: MapCoordinate, to: MapCoordinate): number {
  const latitudeDelta = radians(to[1] - from[1]);
  const longitudeDelta = radians(to[0] - from[0]);
  const fromLatitude = radians(from[1]);
  const toLatitude = radians(to[1]);
  const a = (
    Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2
  );
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function radians(value: number): number {
  return value * Math.PI / 180;
}

function degrees(value: number): number {
  return value * 180 / Math.PI;
}

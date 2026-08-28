import type {
  WorkshopMapLinearMeasurement,
  WorkshopMapMeasurementConfiguration
} from "#shared/workshop";
import type { MapDistanceUnits } from "../../map/model/settings/mapUserSettings";
import type {
  WorkshopMapCoordinate,
  WorkshopMapDrawnShape,
  WorkshopMapShapeGeometry
} from "./localMapDrawing";

const EARTH_RADIUS_KM = 6371.0088;

export interface WorkshopMapShapeMeasurement {
  id: string;
  shapeId: string;
  coordinate: WorkshopMapCoordinate;
  label: string;
}

export function workshopMapShapeMeasurements(
  shapes: readonly WorkshopMapDrawnShape[],
  configuration: WorkshopMapMeasurementConfiguration | undefined,
  units: MapDistanceUnits
): WorkshopMapShapeMeasurement[] {
  if (configuration?.enabled !== true) return [];
  return shapes.flatMap((shape) => geometryMeasurements(
    shape,
    shape.geometry,
    configuration,
    units,
    shape.id
  ));
}

export function workshopMapMeasurementGeoJson(
  measurements: readonly WorkshopMapShapeMeasurement[]
): {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id: string;
    geometry: { type: "Point"; coordinates: WorkshopMapCoordinate };
    properties: { id: string; shapeId: string; label: string };
  }>;
} {
  return {
    type: "FeatureCollection",
    features: measurements.map((measurement) => ({
      type: "Feature",
      id: measurement.id,
      geometry: { type: "Point", coordinates: measurement.coordinate },
      properties: {
        id: measurement.id,
        shapeId: measurement.shapeId,
        label: measurement.label
      }
    }))
  };
}

function geometryMeasurements(
  shape: WorkshopMapDrawnShape,
  geometry: WorkshopMapShapeGeometry,
  configuration: WorkshopMapMeasurementConfiguration,
  units: MapDistanceUnits,
  idPrefix: string
): WorkshopMapShapeMeasurement[] {
  if (geometry.type === "Point") return [];
  if (geometry.type === "GeometryCollection") {
    return geometry.geometries.flatMap((part, index) => geometryMeasurements(
      shape,
      part,
      configuration,
      units,
      `${idPrefix}:part:${index}`
    ));
  }
  if (geometry.type === "LineString") {
    return linearMeasurements(
      shape.id,
      idPrefix,
      geometry.coordinates,
      configuration.line ?? "total",
      units
    );
  }
  const ring = geometry.coordinates[0] ?? [];
  const requestedPerimeter = configuration.polygonPerimeter ?? "total";
  const perimeter = shape.kind === "circle" && requestedPerimeter === "segments"
    ? "total"
    : requestedPerimeter;
  const measurements = linearMeasurements(
    shape.id,
    idPrefix,
    ring,
    perimeter,
    units
  );
  if (configuration.polygonArea !== false && ring.length >= 4) {
    measurements.push({
      id: `${idPrefix}:area`,
      shapeId: shape.id,
      coordinate: polygonAnchor(ring),
      label: areaLabel(sphericalPolygonAreaKm2(ring), units)
    });
  }
  return measurements;
}

function linearMeasurements(
  shapeId: string,
  idPrefix: string,
  coordinates: WorkshopMapCoordinate[],
  mode: WorkshopMapLinearMeasurement,
  units: MapDistanceUnits
): WorkshopMapShapeMeasurement[] {
  if (mode === "none" || coordinates.length < 2) return [];
  if (mode === "total") {
    return [{
      id: `${idPrefix}:total`,
      shapeId,
      coordinate: pathMidpoint(coordinates),
      label: distanceLabel(pathDistanceKm(coordinates), units)
    }];
  }
  return coordinates.slice(1).map((coordinate, index) => ({
    id: `${idPrefix}:segment:${index}`,
    shapeId,
    coordinate: coordinateMidpoint(coordinates[index]!, coordinate),
    label: distanceLabel(pathDistanceKm([coordinates[index]!, coordinate]), units)
  }));
}

function pathDistanceKm(coordinates: WorkshopMapCoordinate[]): number {
  let total = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    total += haversineKm(coordinates[index - 1]!, coordinates[index]!);
  }
  return total;
}

function haversineKm(
  from: WorkshopMapCoordinate,
  to: WorkshopMapCoordinate
): number {
  const latitudeDelta = radians(to[1] - from[1]);
  const longitudeDelta = radians(to[0] - from[0]);
  const fromLatitude = radians(from[1]);
  const toLatitude = radians(to[1]);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude)
      * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function pathMidpoint(
  coordinates: WorkshopMapCoordinate[]
): WorkshopMapCoordinate {
  const total = pathDistanceKm(coordinates);
  if (total === 0) return coordinates[0]!;
  let traversed = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const from = coordinates[index - 1]!;
    const to = coordinates[index]!;
    const segment = pathDistanceKm([from, to]);
    if (traversed + segment >= total / 2) {
      const ratio = segment === 0 ? 0 : (total / 2 - traversed) / segment;
      return [
        from[0] + (to[0] - from[0]) * ratio,
        from[1] + (to[1] - from[1]) * ratio
      ];
    }
    traversed += segment;
  }
  return coordinates.at(-1)!;
}

function polygonAnchor(
  ring: WorkshopMapCoordinate[]
): WorkshopMapCoordinate {
  const coordinates = sameCoordinate(ring[0], ring.at(-1))
    ? ring.slice(0, -1)
    : ring;
  if (!coordinates.length) return [0, 0];
  return [
    coordinates.reduce((sum, coordinate) => sum + coordinate[0], 0) / coordinates.length,
    coordinates.reduce((sum, coordinate) => sum + coordinate[1], 0) / coordinates.length
  ];
}

function coordinateMidpoint(
  from: WorkshopMapCoordinate,
  to: WorkshopMapCoordinate
): WorkshopMapCoordinate {
  return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
}

function sphericalPolygonAreaKm2(ring: WorkshopMapCoordinate[]): number {
  if (ring.length < 4) return 0;
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const current = ring[index]!;
    const next = ring[index + 1]!;
    sum += radians(next[0] - current[0])
      * (2 + Math.sin(radians(current[1])) + Math.sin(radians(next[1])));
  }
  return Math.abs(sum) * EARTH_RADIUS_KM ** 2 / 2;
}

function distanceLabel(distanceKm: number, units: MapDistanceUnits): string {
  if (units === "imperial") {
    const miles = distanceKm * 0.6213711922;
    return miles < 0.1
      ? `${Math.round(miles * 5280)} ft`
      : `${miles < 10 ? miles.toFixed(2) : miles.toFixed(1)} mi`;
  }
  if (units === "nautical") {
    const nauticalMiles = distanceKm / 1.852;
    return `${nauticalMiles < 10
      ? nauticalMiles.toFixed(2)
      : nauticalMiles.toFixed(1)} nmi`;
  }
  return distanceKm < 1
    ? `${Math.round(distanceKm * 1000)} m`
    : `${distanceKm < 10 ? distanceKm.toFixed(2) : distanceKm.toFixed(1)} km`;
}

function areaLabel(areaKm2: number, units: MapDistanceUnits): string {
  if (units === "imperial") {
    const squareMiles = areaKm2 * 0.3861021585;
    return squareMiles < 0.01
      ? `${Math.round(squareMiles * 27_878_400)} ft²`
      : `${squareMiles < 10 ? squareMiles.toFixed(2) : squareMiles.toFixed(1)} mi²`;
  }
  if (units === "nautical") {
    const squareNauticalMiles = areaKm2 / (1.852 ** 2);
    return `${squareNauticalMiles < 10
      ? squareNauticalMiles.toFixed(2)
      : squareNauticalMiles.toFixed(1)} nmi²`;
  }
  return areaKm2 < 1
    ? `${Math.round(areaKm2 * 1_000_000)} m²`
    : `${areaKm2 < 10 ? areaKm2.toFixed(2) : areaKm2.toFixed(1)} km²`;
}

function sameCoordinate(
  left: WorkshopMapCoordinate | undefined,
  right: WorkshopMapCoordinate | undefined
): boolean {
  return Boolean(left && right && left[0] === right[0] && left[1] === right[1]);
}

function radians(value: number): number {
  return value * Math.PI / 180;
}

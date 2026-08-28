import type { MapDistanceUnits } from "../settings/mapUserSettings";
import {
  mapDistanceLabel,
  mapDrawingGeometry,
  mapPathDistanceKm,
  type MapCoordinate
} from "../tools/mapTools";
import {
  mapAnnotationAnchor,
  mapAnnotationDrawingShape,
  mapAnnotationStyle,
  type MapAnnotation,
  type MapAnnotationLinearMeasurement
} from "./mapAnnotations";

const EARTH_RADIUS_KM = 6371.0088;

export type MapAnnotationMeasurement = {
  id: string;
  annotationId: string;
  coordinate: MapCoordinate;
  label: string;
};

export function mapAnnotationMeasurements(
  annotation: MapAnnotation,
  units: MapDistanceUnits
): MapAnnotationMeasurement[] {
  if (annotation.shape === "text") return [];
  const style = mapAnnotationStyle(annotation);
  if (annotation.shape === "line") {
    return linearMeasurements(
      annotation,
      annotation.coordinates,
      style.lineMeasurement,
      units
    );
  }
  const geometry = mapDrawingGeometry({
    id: annotation.id,
    shape: mapAnnotationDrawingShape(annotation.shape),
    coordinates: annotation.coordinates
  });
  if (geometry.type !== "Polygon") return [];
  const ring = geometry.coordinates[0] ?? [];
  const perimeterMode = annotation.shape === "circle"
    && style.polygonPerimeterMeasurement === "segments"
      ? "total"
      : style.polygonPerimeterMeasurement;
  const measurements = linearMeasurements(annotation, ring, perimeterMode, units);
  if (style.polygonAreaMeasurement) {
    measurements.push({
      id: `${annotation.id}:area`,
      annotationId: annotation.id,
      coordinate: mapAnnotationAnchor(annotation),
      label: mapAreaLabel(sphericalPolygonAreaKm2(ring), units)
    });
  }
  return measurements;
}

export function mapAreaLabel(
  areaKm2: number,
  units: MapDistanceUnits
): string {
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

function linearMeasurements(
  annotation: MapAnnotation,
  coordinates: MapCoordinate[],
  mode: MapAnnotationLinearMeasurement,
  units: MapDistanceUnits
): MapAnnotationMeasurement[] {
  if (mode === "none" || coordinates.length < 2) return [];
  if (mode === "total") {
    return [{
      id: `${annotation.id}:total`,
      annotationId: annotation.id,
      coordinate: pathMidpoint(coordinates),
      label: mapDistanceLabel(mapPathDistanceKm(coordinates), units)
    }];
  }
  return coordinates.slice(1).map((coordinate, index) => ({
    id: `${annotation.id}:segment:${index}`,
    annotationId: annotation.id,
    coordinate: coordinateMidpoint(coordinates[index]!, coordinate),
    label: mapDistanceLabel(
      mapPathDistanceKm([coordinates[index]!, coordinate]),
      units
    )
  }));
}

function pathMidpoint(coordinates: MapCoordinate[]): MapCoordinate {
  const total = mapPathDistanceKm(coordinates);
  if (total === 0) return coordinates[0]!;
  let traversed = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const from = coordinates[index - 1]!;
    const to = coordinates[index]!;
    const segment = mapPathDistanceKm([from, to]);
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

function coordinateMidpoint(from: MapCoordinate, to: MapCoordinate): MapCoordinate {
  return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
}

function sphericalPolygonAreaKm2(ring: MapCoordinate[]): number {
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

function radians(value: number): number {
  return value * Math.PI / 180;
}

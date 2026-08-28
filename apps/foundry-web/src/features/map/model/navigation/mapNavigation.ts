import type { MapCoordinate } from "../tools/mapTools";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import {
  mapAnnotationGeometry,
  type MapAnnotation
} from "../annotations/mapAnnotations";

export type MapCoordinateMatch = {
  coordinate: MapCoordinate;
  label: string;
};

const coordinatePattern = /^\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?\s*[,;]\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?\s*$/iu;

export function parseMapCoordinateQuery(query: string): MapCoordinateMatch | null {
  const match = coordinatePattern.exec(query);
  if (!match) return null;
  const first = signedCoordinate(Number(match[1]), match[2]);
  const second = signedCoordinate(Number(match[3]), match[4]);
  if (first === null || second === null) return null;

  const firstAxis = coordinateAxis(match[2]);
  const secondAxis = coordinateAxis(match[4]);
  let latitude: number;
  let longitude: number;
  if (firstAxis === "longitude" || secondAxis === "latitude") {
    longitude = first;
    latitude = second;
  } else {
    latitude = first;
    longitude = second;
  }
  if (
    Math.abs(latitude) > 90
    && Math.abs(longitude) <= 90
    && firstAxis === null
    && secondAxis === null
  ) {
    [longitude, latitude] = [latitude, longitude];
  }
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || latitude < -90
    || latitude > 90
    || longitude < -180
    || longitude > 180
  ) {
    return null;
  }
  return {
    coordinate: [longitude, latitude],
    label: `${formatCoordinate(latitude)}, ${formatCoordinate(longitude)}`
  };
}

export function mapNavigationTargetPoints(
  layers: MapLayerState[],
  selections: MapSelection[],
  annotations: MapAnnotation[] = [],
  selectedAnnotations: MapAnnotation[] = []
): MapCoordinate[] {
  const hasSelection = selections.length > 0 || selectedAnnotations.length > 0;
  const objectPoints = hasSelection
    ? selections.map((selection) => selection.point)
    : layers.filter((layer) => layer.visible).flatMap((layer) => layer.points);
  const annotationPoints = (hasSelection ? selectedAnnotations : annotations)
    .flatMap(mapAnnotationCoordinates);
  const points = [
    ...objectPoints.map((point) => [point.longitude, point.latitude] as MapCoordinate),
    ...annotationPoints
  ];
  const unique = new Map(
    points.map((point) => [
      `${point[0].toFixed(7)}:${point[1].toFixed(7)}`,
      point
    ])
  );
  return unwrapMapNavigationLongitudes([...unique.values()]);
}

function mapAnnotationCoordinates(annotation: MapAnnotation): MapCoordinate[] {
  const geometry = mapAnnotationGeometry(annotation);
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "LineString") return geometry.coordinates;
  return geometry.coordinates.flat();
}

function unwrapMapNavigationLongitudes(points: MapCoordinate[]): MapCoordinate[] {
  if (points.length < 2) return points;
  const longitudes = points.map(([longitude]) => longitude);
  const rawSpan = Math.max(...longitudes) - Math.min(...longitudes);
  const sorted = points.map(([longitude]) => (longitude + 360) % 360).sort((a, b) => a - b);
  let largestGap = -1;
  let start = sorted[0]!;
  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index]!;
    const next = index === sorted.length - 1 ? sorted[0]! + 360 : sorted[index + 1]!;
    if (next - current > largestGap) {
      largestGap = next - current;
      start = next % 360;
    }
  }
  const circularSpan = 360 - largestGap;
  if (rawSpan <= circularSpan) return points;
  return points.map(([longitude, latitude]) => {
    const normalized = (longitude + 360) % 360;
    return [normalized < start ? normalized + 360 : normalized, latitude];
  });
}

function coordinateAxis(direction: string | undefined): "latitude" | "longitude" | null {
  const normalized = direction?.toUpperCase();
  if (normalized === "N" || normalized === "S") return "latitude";
  if (normalized === "E" || normalized === "W") return "longitude";
  return null;
}

function signedCoordinate(value: number, direction: string | undefined): number | null {
  if (!Number.isFinite(value)) return null;
  const normalized = direction?.toUpperCase();
  if (normalized === "S" || normalized === "W") return -Math.abs(value);
  if (normalized === "N" || normalized === "E") return Math.abs(value);
  return value;
}

function formatCoordinate(value: number): string {
  const formatted = value.toFixed(6).replace(/\.?0+$/u, "");
  return !formatted || formatted === "-0" ? "0" : formatted;
}

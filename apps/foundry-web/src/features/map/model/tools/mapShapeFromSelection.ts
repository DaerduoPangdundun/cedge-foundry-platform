import {
  mapAnnotationGeometry,
  type MapAnnotation
} from "../annotations/mapAnnotations";
import type { MapSelection } from "../shared/mapTypes";
import {
  validDrawingCoordinates,
  type MapCoordinate,
  type MapDrawing
} from "./mapTools";

export function mapShapeDrawingFromSelection(
  id: string,
  selections: readonly MapSelection[],
  annotations: readonly MapAnnotation[]
): MapDrawing | null {
  if (!id.trim()) return null;
  const coordinates = uniqueCoordinates([
    ...selections
      .filter((selection) => selection.renderSource === undefined || selection.renderSource === "object")
      .map(({ point }): MapCoordinate => [point.longitude, point.latitude]),
    ...annotations.flatMap(annotationCoordinates)
  ]).filter(validCoordinate);
  if (!coordinates.length) return null;
  if (coordinates.length === 1) {
    return drawing(id, "point", coordinates);
  }
  const hull = convexHull(coordinates);
  if (hull.length < 3) {
    return drawing(id, "line", hull);
  }
  return drawing(id, "polygon", hull);
}

function annotationCoordinates(annotation: MapAnnotation): MapCoordinate[] {
  const geometry = mapAnnotationGeometry(annotation);
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "LineString") return geometry.coordinates;
  return geometry.coordinates.flat();
}

function uniqueCoordinates(coordinates: MapCoordinate[]): MapCoordinate[] {
  const seen = new Set<string>();
  return coordinates.filter(([longitude, latitude]) => {
    const key = `${longitude},${latitude}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function validCoordinate(coordinate: MapCoordinate): boolean {
  return validDrawingCoordinates([coordinate], "point");
}

function drawing(
  id: string,
  shape: MapDrawing["shape"],
  coordinates: MapCoordinate[]
): MapDrawing | null {
  return validDrawingCoordinates(coordinates, shape)
    ? { id, shape, coordinates }
    : null;
}

function convexHull(coordinates: MapCoordinate[]): MapCoordinate[] {
  const sorted = [...coordinates].sort(
    ([leftLongitude, leftLatitude], [rightLongitude, rightLatitude]) => (
      leftLongitude - rightLongitude || leftLatitude - rightLatitude
    )
  );
  if (sorted.length <= 2) return sorted;
  const lower: MapCoordinate[] = [];
  for (const coordinate of sorted) {
    while (lower.length >= 2 && cross(
      lower[lower.length - 2]!,
      lower[lower.length - 1]!,
      coordinate
    ) <= 0) lower.pop();
    lower.push(coordinate);
  }
  const upper: MapCoordinate[] = [];
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const coordinate = sorted[index]!;
    while (upper.length >= 2 && cross(
      upper[upper.length - 2]!,
      upper[upper.length - 1]!,
      coordinate
    ) <= 0) upper.pop();
    upper.push(coordinate);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function cross(origin: MapCoordinate, left: MapCoordinate, right: MapCoordinate): number {
  return (
    (left[0] - origin[0]) * (right[1] - origin[1])
    - (left[1] - origin[1]) * (right[0] - origin[0])
  );
}

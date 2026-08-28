import buffer from "@turf/buffer";
import type { MapAnnotationOperationError } from "../annotations/mapAnnotations";
import type { MapDistanceUnits } from "../settings/mapUserSettings";
import {
  mapDrawingGeometry,
  validDrawingCoordinates,
  type MapCoordinate,
  type MapDrawing,
  type MapDrawingShape
} from "./mapTools";

export type MapDrawingOperationResult =
  | { ok: true; drawing: MapDrawing }
  | { ok: false; error: MapAnnotationOperationError };

export function updateMapDrawingVertex(
  drawing: MapDrawing,
  index: number,
  coordinate: MapCoordinate
): MapDrawingOperationResult {
  if (!validDrawingCoordinates([coordinate], "point") || !drawing.coordinates[index]) {
    return { ok: false, error: "invalid-coordinate" };
  }
  return replaceMapDrawingGeometry(
    drawing,
    drawing.shape,
    drawing.coordinates.map((current, coordinateIndex) => (
      coordinateIndex === index ? coordinate : current
    ))
  );
}

export function translateMapDrawing(
  drawing: MapDrawing,
  from: MapCoordinate,
  to: MapCoordinate
): MapDrawingOperationResult {
  if (
    !validDrawingCoordinates([from], "point")
    || !validDrawingCoordinates([to], "point")
  ) return { ok: false, error: "invalid-coordinate" };
  const longitudeDelta = to[0] - from[0];
  const latitudeDelta = to[1] - from[1];
  return replaceMapDrawingGeometry(
    drawing,
    drawing.shape,
    drawing.coordinates.map(([longitude, latitude]) => [
      longitude + longitudeDelta,
      latitude + latitudeDelta
    ])
  );
}

export function replaceMapDrawingGeometry(
  drawing: MapDrawing,
  shape: MapDrawingShape,
  coordinates: MapCoordinate[]
): MapDrawingOperationResult {
  return validDrawingCoordinates(coordinates, shape)
    ? { ok: true, drawing: { ...drawing, shape, coordinates } }
    : { ok: false, error: "invalid-coordinate" };
}

export function bufferMapDrawing(
  drawing: MapDrawing,
  distance: number,
  units: MapDistanceUnits
): MapDrawingOperationResult {
  if (!Number.isFinite(distance) || distance === 0) {
    return { ok: false, error: "invalid-distance" };
  }
  const buffered = buffer({
    type: "Feature",
    properties: {},
    geometry: mapDrawingGeometry(drawing)
  }, distanceToKilometers(distance, units), { units: "kilometers", steps: 32 });
  if (!buffered) return { ok: false, error: "empty-result" };
  if (buffered.geometry.type !== "Polygon" || buffered.geometry.coordinates.length !== 1) {
    return { ok: false, error: "complex-result" };
  }
  const ring = buffered.geometry.coordinates[0];
  if (!ring || ring.length < 4) return { ok: false, error: "empty-result" };
  return replaceMapDrawingGeometry(
    drawing,
    "polygon",
    ring.slice(0, -1).map(([longitude, latitude]) => [longitude, latitude])
  );
}

export function mapDrawingAnchor(drawing: MapDrawing): MapCoordinate {
  const [longitude, latitude] = drawing.coordinates.reduce(
    ([longitudeTotal, latitudeTotal], coordinate) => [
      longitudeTotal + coordinate[0],
      latitudeTotal + coordinate[1]
    ],
    [0, 0]
  );
  return [
    longitude / drawing.coordinates.length,
    latitude / drawing.coordinates.length
  ];
}

function distanceToKilometers(distance: number, units: MapDistanceUnits): number {
  if (units === "imperial") return distance / 0.6213711922;
  if (units === "nautical") return distance * 1.852;
  return distance;
}

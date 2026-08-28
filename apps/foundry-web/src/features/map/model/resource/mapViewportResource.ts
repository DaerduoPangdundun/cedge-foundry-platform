import {
  validMapViewState,
  type MapViewState
} from "../view/mapViewState";

export function parseMapViewport(value: unknown): MapViewState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.latitude !== "number"
    || typeof record.longitude !== "number"
    || typeof record.zoom !== "number"
    || (record.bearing !== undefined && typeof record.bearing !== "number")
    || (record.pitch !== undefined && typeof record.pitch !== "number")
  ) {
    return null;
  }
  const viewport: MapViewState = {
    latitude: record.latitude,
    longitude: record.longitude,
    zoom: record.zoom,
    ...(record.bearing === undefined ? {} : { bearing: record.bearing }),
    ...(record.pitch === undefined ? {} : { pitch: record.pitch })
  };
  return validMapViewState(viewport) ? viewport : null;
}

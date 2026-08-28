export interface MapViewState {
  latitude: number;
  longitude: number;
  zoom: number;
  bearing?: number;
  pitch?: number;
}

const MAP_VIEW_STATE_PREFIX = "foundry.map.viewport.v1";
const MAX_MERCATOR_LATITUDE = 85.051129;

export function mapViewStateStorageKey(search: string): string {
  const query = new URLSearchParams(search);
  const scope = [
    query.get("organizationId")?.trim() || "organization",
    query.get("spaceId")?.trim() || "space",
    query.get("projectId")?.trim() || "project"
  ];
  return `${MAP_VIEW_STATE_PREFIX}:${scope.map(encodeURIComponent).join(":")}`;
}

export function readMapViewState(storage: Storage, key: string): MapViewState | null {
  try {
    const candidate = JSON.parse(storage.getItem(key) ?? "null") as Partial<MapViewState> | null;
    if (!candidate) return null;
    const { latitude, longitude, zoom, bearing, pitch } = candidate;
    if (typeof latitude !== "number" || typeof longitude !== "number" || typeof zoom !== "number") {
      return null;
    }
    if (
      (bearing !== undefined && typeof bearing !== "number")
      || (pitch !== undefined && typeof pitch !== "number")
    ) {
      return null;
    }
    const viewState = {
      latitude,
      longitude,
      zoom,
      ...(bearing === undefined ? {} : { bearing }),
      ...(pitch === undefined ? {} : { pitch })
    };
    return validMapViewState(viewState) ? viewState : null;
  } catch {
    return null;
  }
}

export function writeMapViewState(storage: Storage, key: string, state: MapViewState): void {
  if (!validMapViewState(state)) return;
  try {
    storage.setItem(key, JSON.stringify(state));
  } catch {
    // Viewport persistence is best-effort and must not make the map unavailable.
  }
}

export function validMapViewState(state: MapViewState): boolean {
  return Number.isFinite(state.latitude)
    && Number.isFinite(state.longitude)
    && Number.isFinite(state.zoom)
    && state.latitude >= -MAX_MERCATOR_LATITUDE
    && state.latitude <= MAX_MERCATOR_LATITUDE
    && state.longitude >= -180
    && state.longitude <= 180
    && state.zoom >= 0
    && state.zoom <= 24
    && (state.bearing === undefined || (
      Number.isFinite(state.bearing)
      && state.bearing >= -180
      && state.bearing <= 180
    ))
    && (state.pitch === undefined || (
      Number.isFinite(state.pitch)
      && state.pitch >= 0
      && state.pitch <= 60
    ));
}

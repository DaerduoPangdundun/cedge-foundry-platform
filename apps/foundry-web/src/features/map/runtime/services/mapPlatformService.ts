import type { ControlPanelMapSettingsResponse } from "#shared/control-panel";
import type { PlatformMapBasemapCatalogResponse } from "#shared/map-basemaps";
import type {
  PlatformMapGeocodingStatus,
  PlatformMapLocationReverseResponse,
  PlatformMapLocationSearchResponse
} from "#shared/map-geocoding";
import { apiGet } from "../../../../shared/api";

export function loadMapGeocodingStatus(
  signal?: AbortSignal
): Promise<PlatformMapGeocodingStatus> {
  return apiGet<PlatformMapGeocodingStatus>(
    "/api/map/geocoding/status",
    { signal }
  );
}

export function searchMapLocations(
  query: string,
  proximity?: readonly [number, number],
  signal?: AbortSignal
): Promise<PlatformMapLocationSearchResponse> {
  const params = new URLSearchParams({ q: query });
  if (proximity) params.set("proximity", proximity.join(","));
  return apiGet<PlatformMapLocationSearchResponse>(
    `/api/map/geocoding/search?${params.toString()}`,
    { signal }
  );
}

export function reverseMapLocation(
  coordinate: readonly [number, number],
  signal?: AbortSignal
): Promise<PlatformMapLocationReverseResponse> {
  const params = new URLSearchParams({
    longitude: String(coordinate[0]),
    latitude: String(coordinate[1])
  });
  return apiGet<PlatformMapLocationReverseResponse>(
    `/api/map/geocoding/reverse?${params.toString()}`,
    { signal }
  );
}

export function loadMapControlPanelSettings(
  signal?: AbortSignal
): Promise<ControlPanelMapSettingsResponse> {
  return apiGet<ControlPanelMapSettingsResponse>(
    "/api/control-panel/modules/map/effective",
    { signal }
  );
}

export function loadMapBasemapCatalog(
  signal?: AbortSignal
): Promise<PlatformMapBasemapCatalogResponse> {
  return apiGet<PlatformMapBasemapCatalogResponse>("/api/map/basemaps", { signal });
}

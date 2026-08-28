export type PlatformMapGeocodingProvider = "mapbox-v6" | "nominatim-v1";

export interface PlatformMapLocation {
  id: string;
  name: string;
  address: string;
  longitude: number;
  latitude: number;
  featureType?: string;
}

export interface PlatformMapGeocodingStatus {
  configured: boolean;
  provider?: PlatformMapGeocodingProvider;
}

export interface PlatformMapLocationSearchResponse {
  configured: true;
  provider: PlatformMapGeocodingProvider;
  results: PlatformMapLocation[];
}

export interface PlatformMapLocationReverseResponse {
  configured: true;
  provider: PlatformMapGeocodingProvider;
  result: PlatformMapLocation | null;
}

import type {
  PlatformMapGeocodingStatus,
  PlatformMapLocation,
  PlatformMapLocationReverseResponse,
  PlatformMapLocationSearchResponse
} from "#shared/map-geocoding";
import {
  platformMapGeocodingBaseUrl,
  platformMapGeocodingCredential,
  platformMapRuntimePolicy,
  type PlatformMapGeocodingPolicy,
  type PlatformMapRuntimePolicy
} from "./platform_map_runtime.js";

export class PlatformMapGeocodingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
  }
}

export function platformMapGeocodingStatus(
  policy = platformMapRuntimePolicy()
): PlatformMapGeocodingStatus {
  const provider = policy.geocoding?.provider;
  return {
    configured: Boolean(provider && platformMapGeocodingCredential(policy)),
    ...(provider ? { provider } : {})
  };
}

export async function searchPlatformMapLocations(
  query: string,
  {
    proximity,
    policy = platformMapRuntimePolicy(),
    request = fetch
  }: {
    proximity?: [number, number];
    policy?: PlatformMapRuntimePolicy;
    request?: typeof fetch;
  } = {}
): Promise<PlatformMapLocationSearchResponse> {
  const normalizedQuery = normalizeQuery(query);
  const { geocoding, credential, baseUrl } = configuredGeocoding(policy);
  const upstream = buildProviderRequest(geocoding, baseUrl, normalizedQuery, credential, proximity);
  const body = await requestProvider(upstream, geocoding, credential, request);
  return {
    configured: true,
    provider: geocoding.provider,
    results: parseProviderLocations(geocoding.provider, body)
  };
}

export async function reversePlatformMapLocation(
  longitude: number,
  latitude: number,
  {
    policy = platformMapRuntimePolicy(),
    request = fetch
  }: {
    policy?: PlatformMapRuntimePolicy;
    request?: typeof fetch;
  } = {}
): Promise<PlatformMapLocationReverseResponse> {
  const coordinate = normalizeCoordinate(longitude, latitude);
  const { geocoding, credential, baseUrl } = configuredGeocoding(policy);
  const upstream = buildProviderReverseRequest(
    geocoding,
    baseUrl,
    coordinate,
    credential
  );
  const body = await requestProvider(upstream, geocoding, credential, request);
  return {
    configured: true,
    provider: geocoding.provider,
    result: parseProviderReverseLocation(geocoding.provider, body)
  };
}

async function requestProvider(
  upstream: URL,
  geocoding: PlatformMapGeocodingPolicy,
  credential: string,
  request: typeof fetch
): Promise<unknown> {
  let response: Response;
  try {
    response = await request(upstream, {
      headers: providerHeaders(geocoding, credential),
      signal: AbortSignal.timeout(geocoding.timeoutMs)
    });
  } catch {
    throw new PlatformMapGeocodingError(
      "Map geocoding provider is unavailable",
      502,
      "map_geocoding_unavailable"
    );
  }
  if (!response.ok) {
    throw new PlatformMapGeocodingError(
      "Map geocoding provider rejected the request",
      response.status === 429 ? 429 : 502,
      response.status === 429 ? "map_geocoding_rate_limited" : "map_geocoding_upstream_error"
    );
  }
  return response.json() as Promise<unknown>;
}

function configuredGeocoding(policy: PlatformMapRuntimePolicy): {
  geocoding: PlatformMapGeocodingPolicy;
  credential: string;
  baseUrl: URL;
} {
  const geocoding = policy.geocoding;
  const credential = platformMapGeocodingCredential(policy);
  const baseUrl = platformMapGeocodingBaseUrl(policy);
  if (!geocoding || !credential || !baseUrl) {
    throw new PlatformMapGeocodingError(
      "Map geocoding is not configured",
      503,
      "map_geocoding_not_configured"
    );
  }
  return { geocoding, credential, baseUrl };
}

function buildProviderRequest(
  policy: PlatformMapGeocodingPolicy,
  baseUrl: URL,
  query: string,
  credential: string,
  proximity?: [number, number]
): URL {
  if (policy.provider === "mapbox-v6") {
    const upstream = new URL("/search/geocode/v6/forward", baseUrl);
    upstream.searchParams.set("q", query);
    upstream.searchParams.set("access_token", credential);
    upstream.searchParams.set("autocomplete", "true");
    upstream.searchParams.set("limit", String(policy.limit));
    if (policy.countryCodes.length) {
      upstream.searchParams.set("country", policy.countryCodes.join(","));
    }
    if (policy.language) upstream.searchParams.set("language", policy.language);
    if (proximity) upstream.searchParams.set("proximity", proximity.join(","));
    return upstream;
  }
  const upstream = new URL("/search", baseUrl);
  upstream.searchParams.set("q", query);
  upstream.searchParams.set("format", "jsonv2");
  upstream.searchParams.set("addressdetails", "1");
  upstream.searchParams.set("limit", String(policy.limit));
  if (policy.countryCodes.length) {
    upstream.searchParams.set("countrycodes", policy.countryCodes.join(","));
  }
  if (policy.language) upstream.searchParams.set("accept-language", policy.language);
  if (proximity) {
    const [longitude, latitude] = proximity;
    const offset = 0.5;
    upstream.searchParams.set(
      "viewbox",
      `${longitude - offset},${latitude + offset},${longitude + offset},${latitude - offset}`
    );
  }
  return upstream;
}

function buildProviderReverseRequest(
  policy: PlatformMapGeocodingPolicy,
  baseUrl: URL,
  coordinate: readonly [number, number],
  credential: string
): URL {
  const [longitude, latitude] = coordinate;
  if (policy.provider === "mapbox-v6") {
    const upstream = new URL("/search/geocode/v6/reverse", baseUrl);
    upstream.searchParams.set("longitude", String(longitude));
    upstream.searchParams.set("latitude", String(latitude));
    upstream.searchParams.set("access_token", credential);
    if (policy.countryCodes.length) {
      upstream.searchParams.set("country", policy.countryCodes.join(","));
    }
    if (policy.language) upstream.searchParams.set("language", policy.language);
    return upstream;
  }
  const upstream = new URL("/reverse", baseUrl);
  upstream.searchParams.set("lon", String(longitude));
  upstream.searchParams.set("lat", String(latitude));
  upstream.searchParams.set("format", "jsonv2");
  upstream.searchParams.set("addressdetails", "1");
  if (policy.language) upstream.searchParams.set("accept-language", policy.language);
  return upstream;
}

function providerHeaders(
  policy: PlatformMapGeocodingPolicy,
  credential: string
): Record<string, string> {
  return policy.provider === "nominatim-v1"
    ? { accept: "application/json", "user-agent": credential }
    : { accept: "application/geo+json, application/json" };
}

function parseProviderLocations(
  provider: PlatformMapGeocodingPolicy["provider"],
  value: unknown
): PlatformMapLocation[] {
  return provider === "mapbox-v6"
    ? parseMapboxLocations(value)
    : parseNominatimLocations(value);
}

function parseProviderReverseLocation(
  provider: PlatformMapGeocodingPolicy["provider"],
  value: unknown
): PlatformMapLocation | null {
  const locations = provider === "mapbox-v6"
    ? parseMapboxLocations(value)
    : parseNominatimLocations([value]);
  return locations[0] ?? null;
}

function normalizeQuery(value: string): string {
  const query = value.replace(/\s+/gu, " ").trim();
  if (!query || query.length > 256 || query.includes(";")) {
    throw new PlatformMapGeocodingError(
      "Location query must contain 1-256 characters and no semicolon",
      400,
      "invalid_map_location_query"
    );
  }
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length > 20) {
    throw new PlatformMapGeocodingError(
      "Location query must contain at most 20 words",
      400,
      "invalid_map_location_query"
    );
  }
  return query;
}

function parseMapboxLocations(value: unknown): PlatformMapLocation[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const features = (value as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];
  return features.flatMap((feature) => {
    if (!feature || typeof feature !== "object" || Array.isArray(feature)) return [];
    const record = feature as Record<string, unknown>;
    const geometry = record.geometry;
    const properties = record.properties;
    if (
      !geometry
      || typeof geometry !== "object"
      || Array.isArray(geometry)
      || !properties
      || typeof properties !== "object"
      || Array.isArray(properties)
    ) return [];
    const coordinates = (geometry as { coordinates?: unknown }).coordinates;
    if (
      !Array.isArray(coordinates)
      || coordinates.length < 2
      || typeof coordinates[0] !== "number"
      || typeof coordinates[1] !== "number"
      || !validCoordinate(coordinates[0], coordinates[1])
    ) return [];
    const propertyRecord = properties as Record<string, unknown>;
    const id = text(record.id) ?? text(propertyRecord.mapbox_id);
    const name = text(propertyRecord.name) ?? text(propertyRecord.name_preferred);
    if (!id || !name) return [];
    const placeFormatted = text(propertyRecord.place_formatted);
    const fullAddress = text(propertyRecord.full_address);
    return [{
      id,
      name,
      address: fullAddress ?? [name, placeFormatted].filter(Boolean).join(", "),
      longitude: coordinates[0],
      latitude: coordinates[1],
      ...(text(propertyRecord.feature_type)
        ? { featureType: text(propertyRecord.feature_type) }
        : {})
    }];
  });
}

function parseNominatimLocations(value: unknown): PlatformMapLocation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const longitude = numericText(record.lon);
    const latitude = numericText(record.lat);
    const address = text(record.display_name);
    if (
      longitude === undefined
      || latitude === undefined
      || !validCoordinate(longitude, latitude)
      || !address
    ) return [];
    const id = text(record.osm_type) && record.osm_id !== undefined
      ? `${text(record.osm_type)}:${String(record.osm_id)}`
      : record.place_id !== undefined
        ? `place:${String(record.place_id)}`
        : undefined;
    if (!id) return [];
    return [{
      id,
      name: text(record.name) ?? address.split(",")[0]?.trim() ?? address,
      address,
      longitude,
      latitude,
      ...(text(record.type) ? { featureType: text(record.type) } : {})
    }];
  });
}

function validCoordinate(longitude: number, latitude: number): boolean {
  return (
    Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && longitude >= -180
    && longitude <= 180
    && latitude >= -90
    && latitude <= 90
  );
}

function normalizeCoordinate(longitude: number, latitude: number): readonly [number, number] {
  if (!validCoordinate(longitude, latitude)) {
    throw new PlatformMapGeocodingError(
      "Map coordinate must contain a valid longitude and latitude",
      400,
      "invalid_map_coordinate"
    );
  }
  return [longitude, latitude];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numericText(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

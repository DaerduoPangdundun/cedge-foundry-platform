import type { IncomingMessage, ServerResponse } from "node:http";
import {
  PlatformMapGeocodingError,
  platformMapGeocodingStatus,
  reversePlatformMapLocation,
  searchPlatformMapLocations
} from "../../platform/maps/platform_map_geocoding.js";
import type { PlatformMapRuntimePolicy } from "../../platform/maps/platform_map_runtime.js";

export async function handleMapGeocodingRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  policy: PlatformMapRuntimePolicy
): Promise<boolean> {
  if (request.method !== "GET") return false;
  if (url.pathname === "/api/map/geocoding/status") {
    writeJson(response, 200, platformMapGeocodingStatus(policy));
    return true;
  }
  const operation = url.pathname === "/api/map/geocoding/search"
    ? "search"
    : url.pathname === "/api/map/geocoding/reverse"
      ? "reverse"
      : undefined;
  if (!operation) return false;
  try {
    if (operation === "search") {
      const results = await searchPlatformMapLocations(url.searchParams.get("q") ?? "", {
        policy,
        ...(parseProximity(url.searchParams.get("proximity")) ?? {})
      });
      writeJson(response, 200, results);
    } else {
      const [longitude, latitude] = parseCoordinate(url);
      writeJson(
        response,
        200,
        await reversePlatformMapLocation(longitude, latitude, { policy })
      );
    }
  } catch (error) {
    if (error instanceof PlatformMapGeocodingError) {
      writeJson(response, error.status, { error: error.code, message: error.message });
    } else {
      writeJson(response, 500, {
        error: "map_geocoding_internal_error",
        message: "Map geocoding failed"
      });
    }
  }
  return true;
}

function parseCoordinate(url: URL): [number, number] {
  const longitude = Number(url.searchParams.get("longitude"));
  const latitude = Number(url.searchParams.get("latitude"));
  if (
    !url.searchParams.has("longitude")
    || !url.searchParams.has("latitude")
    || !Number.isFinite(longitude)
    || !Number.isFinite(latitude)
    || longitude < -180
    || longitude > 180
    || latitude < -90
    || latitude > 90
  ) {
    throw new PlatformMapGeocodingError(
      "Invalid map coordinate",
      400,
      "invalid_map_coordinate"
    );
  }
  return [longitude, latitude];
}

function parseProximity(value: string | null): { proximity: [number, number] } | undefined {
  if (!value) return undefined;
  const parts = value.split(",");
  if (parts.length !== 2) {
    throw new PlatformMapGeocodingError("Invalid map search proximity", 400, "invalid_map_proximity");
  }
  const longitude = Number(parts[0]);
  const latitude = Number(parts[1]);
  if (
    !Number.isFinite(longitude)
    || !Number.isFinite(latitude)
    || longitude < -180
    || longitude > 180
    || latitude < -90
    || latitude > 90
  ) {
    throw new PlatformMapGeocodingError("Invalid map search proximity", 400, "invalid_map_proximity");
  }
  return { proximity: [longitude, latitude] };
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(body));
}

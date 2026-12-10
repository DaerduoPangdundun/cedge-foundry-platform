import type { IncomingMessage, ServerResponse } from "node:http";
import {
  inspectPlatformMapRuntime,
  platformMapBasemapCatalog,
  platformMapRuntimeBaseUrl,
  platformMapRuntimePolicy,
  type PlatformMapRuntimePolicy
} from "../platform/maps/platform_map_runtime.js";
import { handleMapGeocodingRoutes } from "./maps/map_geocoding.js";
import { logPlatformHttpError } from "../http/platform_http_observability.js";

const MAPLIBRE_DEFAULT_FONT_STACK = "Open Sans Regular,Arial Unicode MS Regular";

export async function handleMapTileRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL
): Promise<boolean> {
  if (request.method !== "GET" || !url.pathname.startsWith("/api/map/")) return false;
  const policy = platformMapRuntimePolicy();
  if (await handleMapGeocodingRoutes(request, response, url, policy)) return true;
  if (url.pathname === "/api/map/health") {
    const health = await inspectPlatformMapRuntime(policy);
    response.statusCode = health.status === "unavailable" ? 503 : 200;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.end(JSON.stringify(health));
    return true;
  }
  if (url.pathname === "/api/map/basemaps") {
    response.statusCode = 200;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "private, max-age=60");
    response.end(JSON.stringify(platformMapBasemapCatalog(policy)));
    return true;
  }
  const upstreamPath = mapUpstreamPath(url.pathname, policy);
  if (!upstreamPath) {
    response.writeHead(404).end();
    return true;
  }
  const upstream = new URL(upstreamPath, platformMapRuntimeBaseUrl(policy));
  upstream.search = url.search;
  try {
    const result = await fetch(upstream, { signal: AbortSignal.timeout(policy.upstream.timeoutMs) });
    const emptyVectorTile = result.status === 204 && isMapTilePath(url.pathname);
    response.statusCode = emptyVectorTile ? 200 : result.status;
    if (emptyVectorTile) {
      response.setHeader("Content-Type", "application/x-protobuf");
      response.setHeader("X-Map-Tile-Empty", "true");
    } else {
      copyHeader(result, response, "content-type");
    }
    copyHeader(result, response, "etag");
    copyHeader(result, response, "last-modified");
    response.setHeader(
      "Cache-Control",
      emptyVectorTile
        ? "no-store"
        : result.ok
          ? "public, max-age=3600, stale-while-revalidate=86400"
          : "no-store"
    );
    response.end(emptyVectorTile ? Buffer.alloc(0) : Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    logPlatformHttpError(error, {
      event: "map_tile_upstream_error",
      sourcePath: url.pathname,
      statusCode: 502
    });
    response.statusCode = 502;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.end(JSON.stringify({ error: "map tile service unavailable" }));
  }
  return true;
}

function isMapTilePath(pathname: string): boolean {
  return /^\/api\/map\/[^/]+\/\d{1,2}\/\d+\/\d+$/.test(pathname);
}

export function mapUpstreamPath(
  pathname: string,
  policy: PlatformMapRuntimePolicy = platformMapRuntimePolicy()
): string | undefined {
  const tileSources = new Set(policy.tileSources);
  const tile = /^\/api\/map\/([^/]+)\/(\d{1,2})\/(\d+)\/(\d+)$/.exec(pathname);
  if (tile) {
    const [, source, rawZ, rawX, rawY] = tile;
    if (!source || !tileSources.has(source)) return undefined;
    const z = Number(rawZ);
    const x = Number(rawX);
    const y = Number(rawY);
    const dimension = 2 ** z;
    if (!Number.isInteger(z) || z < 0 || z > 19 || x < 0 || y < 0 || x >= dimension || y >= dimension) return undefined;
    return `/${source}/${z}/${x}/${y}`;
  }
  const font = /^\/api\/map\/font\/([^/]+)\/(\d+-\d+)$/.exec(pathname);
  if (!font) return undefined;
  const requestedFontStack = decodeURIComponent(font[1] ?? "");
  const range = font[2];
  const fontstack = policy.fontStacks.includes(requestedFontStack)
    ? requestedFontStack
    : requestedFontStack === MAPLIBRE_DEFAULT_FONT_STACK
      ? policy.fontStacks[0]
      : undefined;
  if (!fontstack || !range) return undefined;
  return `/font/${encodeURIComponent(fontstack)}/${range}`;
}

function copyHeader(upstream: Response, response: ServerResponse, name: string): void {
  const value = upstream.headers.get(name);
  if (value) response.setHeader(name, value);
}

const PUBLIC_MAP_METADATA_PATHS = new Set([
  "/api/map/health",
  "/api/map/basemaps",
  "/api/map/geocoding/status"
]);

const PUBLIC_MAP_TILE_PATH = /^\/api\/map\/[^/]+\/\d{1,2}\/\d+\/\d+$/u;
const PUBLIC_MAP_FONT_PATH = /^\/api\/map\/font\/[^/]+\/\d+-\d+$/u;

export function isPublicPlatformMapRoute(method: string | undefined, pathname: string): boolean {
  if (method !== "GET") return false;
  return PUBLIC_MAP_METADATA_PATHS.has(pathname)
    || PUBLIC_MAP_TILE_PATH.test(pathname)
    || PUBLIC_MAP_FONT_PATH.test(pathname);
}

export function isPublicPlatformMapAssetRoute(method: string | undefined, pathname: string): boolean {
  if (method !== "GET") return false;
  return pathname === "/api/map/health"
    || pathname === "/api/map/basemaps"
    || pathname === "/api/map/geocoding/status"
    || PUBLIC_MAP_TILE_PATH.test(pathname)
    || PUBLIC_MAP_FONT_PATH.test(pathname);
}

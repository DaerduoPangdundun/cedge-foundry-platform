import { sendJson } from "./http.js";
import {
  buildPlatformRouteEntries,
  buildPlatformRouteAuthentication,
  refreshPlatformRuntimePluginOperations,
  type PlatformApiHandler,
  type PlatformApiRouterContext
} from "./platform_route_registry.js";

export function createPlatformApiRouter(context: PlatformApiRouterContext): PlatformApiHandler {
  const routes = buildPlatformRouteEntries(context);
  const authenticate = buildPlatformRouteAuthentication(context);
  return async (request, response, url) => {
    if (!await authenticate(request, response, url)) return;
    await refreshPlatformRuntimePluginOperations(context);
    for (const route of routes) {
      if (!apiRouteEntryMatchesPath(route, url.pathname)) {
        continue;
      }
      if (await route.handle(request, response, url)) {
        return;
      }
    }
    sendJson(response, { error: "not found" }, 404);
  };
}

export function apiRouteEntryMatchesPath(route: { pathPrefixes?: string[] }, pathname: string): boolean {
  return !route.pathPrefixes?.length || route.pathPrefixes.some((prefix) => matchesPathPrefix(pathname, prefix));
}

function matchesPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

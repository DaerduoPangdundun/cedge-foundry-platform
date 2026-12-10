import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../http/route_helpers.js";
import type { PlatformApplicationRegistryService } from "../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../platform/projects/platform_project_contract.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode
} from "./access/route_project_access.js";
import {
  handleOperationalApplicationRoutes,
  type OperationalApplicationProjectAccess,
  type OperationalApplicationRouteContext
} from "./applications/operational_application_routes.js";
import { handlePlatformApplicationDirectoryRoutes } from "./applications/platform_application_directory.js";
import { handleFreeApplicationRoutes } from "./free_applications.js";

interface ApplicationRouteContext extends OperationalApplicationRouteContext {
  applications: PlatformApplicationRegistryService;
}

export { operationalApplicationFocusFromUrl } from "./applications/operational_application_routes.js";

export async function handleApplicationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ApplicationRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/apps") && !url.pathname.startsWith("/api/operational-apps") && !url.pathname.startsWith("/api/free-apps")) {
    return false;
  }

  try {
    if (await handleFreeApplicationRoutes(request, response, url, context)) return true;
    if (await handlePlatformApplicationDirectoryRoutes(request, response, url, context)) return true;
    if (await handleOperationalApplicationRoutes(request, response, url, context, {
      requireApplicationProjectAccess,
      applicationRouteTenant,
      optionalQueryValue
    })) return true;

    if (url.pathname === "/api/apps" && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      sendJson(response, await context.applications.list({
        limit: readPositiveIntegerQueryParam(url, "limit", 100),
        producer: url.searchParams.get("producer"),
        ...filters,
        ...applicationRouteTenant(projectAccess.accessOptions)
      }));
      return true;
    }

    const appRoute = matchRoutePath(url, "/api/apps/:appId");
    if (appRoute && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      const at = optionalQueryValue(url, "at");
      sendJson(response, at
        ? await context.applications.getAt(appRoute.appId, at, { ...filters, ...applicationRouteTenant(projectAccess.accessOptions) })
        : await context.applications.get(appRoute.appId, { ...filters, ...applicationRouteTenant(projectAccess.accessOptions) }));
      return true;
    }

    sendJson(response, { error: "application endpoint not found" }, 404);
    return true;
  } catch (error) {
    if (response.destroyed || response.writableEnded) return true;
    sendRouteError(response, error);
    return true;
  }
}

function optionalQueryValue(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  return value || undefined;
}

function applicationRouteTenant(access: PlatformProjectAccessOptions): PlatformProjectAccessOptions {
  return access;
}

async function requireApplicationProjectAccess(
  request: IncomingMessage,
  context: OperationalApplicationRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode = "read"
): Promise<OperationalApplicationProjectAccess> {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "application"
  });
}

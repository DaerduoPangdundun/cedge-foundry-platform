import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { sendRouteError } from "../http/route_helpers.js";
import type { PlatformAnalysisService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./route_project_access.js";
import { requireRoutePermission } from "./route_auth.js";
import { routeObjectReadAccessRequest } from "./route_object_set_principal.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../platform/identity/platform_auth.js";

interface AnalysisRouteContext {
  analysis: PlatformAnalysisService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

class AnalysisRouteError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

async function assertAnalysisProjectResourceAccess(
  request: IncomingMessage,
  url: URL,
  context: AnalysisRouteContext
): Promise<void> {
  const scope = projectContextFiltersFromUrl(url);
  if (!scope.projectId && (scope.resourceId || scope.resourceType)) {
    throw new AnalysisRouteError("analysis project resource scope requires projectId", 400);
  }
  await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode: "read",
    area: "analysis"
  });
}

export async function handleAnalysisRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AnalysisRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/analysis") {
    try {
      const filters = projectContextFiltersFromUrl(url);
      if (filters.projectId) {
        await assertAnalysisProjectResourceAccess(request, url, context);
      } else if (filters.resourceId || filters.resourceType) {
        throw new AnalysisRouteError("analysis project resource scope requires projectId", 400);
      } else {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "analysis global access requires platform admin permission"
        );
      }
      const objectSetAccess = await routeObjectReadAccessRequest(request, url, context);
      sendJson(response, await context.analysis.workspace({
        ...objectSetAccess,
        locale: url.searchParams.get("locale") ?? undefined,
        persistObjectSets: url.searchParams.get("persistObjectSets") === "true"
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

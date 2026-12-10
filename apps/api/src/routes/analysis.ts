import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { sendRouteError } from "../http/route_helpers.js";
import type { PlatformAnalysisService } from "../platform/analysis/analysis_read_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { requireRouteSessionUser } from "./route_auth.js";
import {bindToolRouteModelAccess} from "./capabilities/tool_model_access.js";
import { routeObjectReadAccessRequest } from "./access/route_object_set_principal.js";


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
      const session = await requireRouteSessionUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      if (url.searchParams.get("persistObjectSets") === "true") throw new AnalysisRouteError("Analysis reads cannot persist ObjectSets", 400);
      if (!filters.projectId) throw new AnalysisRouteError(filters.resourceId || filters.resourceType ? "analysis project resource scope requires projectId" : "Analysis requires an explicit projectId", 400);
      await assertAnalysisProjectResourceAccess(request, url, context);
      const objectSetAccess = await routeObjectReadAccessRequest(request, url, context);
      bindToolRouteModelAccess(request, context.auth, session, objectSetAccess,
        () => assertAnalysisProjectResourceAccess(request, url, context));
      sendJson(response, await context.analysis.workspace({
        ...objectSetAccess,
        locale: url.searchParams.get("locale") ?? undefined,
        persistObjectSets: false
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

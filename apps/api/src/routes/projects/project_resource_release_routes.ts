import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformProjectResourceReleaseCreateRequest,
  PlatformProjectResourceReleasePublishRequest,
  PlatformProjectResourceReleaseRollbackRequest,
  PlatformProjectResourceReleaseValidationRequest,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformControlPanelService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import {
  executeProjectResourceReleaseRollback,
  listProjectResourceReleases,
  publishProjectResourceRelease,
  requestProjectResourceRelease,
  requestProjectResourceReleaseRollback,
  validateProjectResourceRelease
} from "../../platform/projects/resources/platform_project_resource_release.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import { sendJson } from "../../http/http.js";
import {
  projectAccessOptions,
  projectReadOptions,
  projectRouteActorContext
} from "./project_route_common.js";
import {
  projectResourceReleaseCreateRequestBodySchema,
  projectResourceReleasePublishRequestBodySchema,
  projectResourceReleaseRollbackRequestBodySchema,
  projectResourceReleaseValidationRequestBodySchema
} from "./project_resource_release_request_schemas.js";

export interface ProjectResourceReleaseRouteContext {
  projects: PlatformProjectService;
  controlPanel?: PlatformControlPanelService;
  auth?: PlatformAuthService;
}

function isProjectResourceReleaseRoute(url: URL): boolean {
  return url.pathname.startsWith("/api/projects/") && url.pathname.includes("/resource-releases");
}

function requireReleaseApprovals(context: ProjectResourceReleaseRouteContext): PlatformControlPanelService {
  if (!context.controlPanel) {
    throw new HttpRouteError("project resource release approval service is unavailable", 503);
  }
  return context.controlPanel;
}

export async function handleProjectResourceReleaseRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ProjectResourceReleaseRouteContext
): Promise<boolean> {
  if (!isProjectResourceReleaseRoute(url)) return false;

  const resourceReleaseValidationRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases/validate");
  if (resourceReleaseValidationRoute && request.method === "POST") {
    const approvals = requireReleaseApprovals(context);
    const body = await readJsonBodyWithSchema(request, projectResourceReleaseValidationRequestBodySchema) as PlatformProjectResourceReleaseValidationRequest;
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await validateProjectResourceRelease(
      { projects: context.projects, approvals: approvals.forTenant(access) },
      resourceReleaseValidationRoute.projectId,
      body,
      access
    ));
    return true;
  }

  const resourceReleasePublishRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases/:releaseId/publish");
  if (resourceReleasePublishRoute && request.method === "POST") {
    const approvals = requireReleaseApprovals(context);
    await readJsonBodyWithSchema(request, projectResourceReleasePublishRequestBodySchema) as PlatformProjectResourceReleasePublishRequest;
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await publishProjectResourceRelease(
      { projects: context.projects, approvals: approvals.forTenant(access) },
      resourceReleasePublishRoute.projectId,
      resourceReleasePublishRoute.releaseId,
      access
    ));
    return true;
  }

  const resourceReleaseRollbackExecuteRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases/:releaseId/rollback/execute");
  if (resourceReleaseRollbackExecuteRoute && request.method === "POST") {
    const approvals = requireReleaseApprovals(context);
    await readJsonBodyWithSchema(request, projectResourceReleaseRollbackRequestBodySchema) as PlatformProjectResourceReleaseRollbackRequest;
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await executeProjectResourceReleaseRollback(
      { projects: context.projects, approvals: approvals.forTenant(access) },
      resourceReleaseRollbackExecuteRoute.projectId,
      resourceReleaseRollbackExecuteRoute.releaseId,
      access
    ));
    return true;
  }

  const resourceReleaseRollbackRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases/:releaseId/rollback");
  if (resourceReleaseRollbackRoute && request.method === "POST") {
    const approvals = requireReleaseApprovals(context);
    const body = await readJsonBodyWithSchema(request, projectResourceReleaseRollbackRequestBodySchema) as PlatformProjectResourceReleaseRollbackRequest;
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await requestProjectResourceReleaseRollback(
      { projects: context.projects, approvals: approvals.forTenant(access) },
      resourceReleaseRollbackRoute.projectId,
      resourceReleaseRollbackRoute.releaseId,
      body,
      access
    ), 201);
    return true;
  }

  const resourceReleasesRoute = matchRoutePath(url, "/api/projects/:projectId/resource-releases");
  if (resourceReleasesRoute && request.method === "GET") {
    const approvals = requireReleaseApprovals(context);
    const actorOptions = await projectReadOptions(request, url, context.auth);
    sendJson(response, await listProjectResourceReleases(
      { projects: context.projects, approvals: approvals.forTenant(actorOptions) },
      resourceReleasesRoute.projectId,
      actorOptions
    ));
    return true;
  }
  if (resourceReleasesRoute && request.method === "POST") {
    const approvals = requireReleaseApprovals(context);
    const body = await readJsonBodyWithSchema(request, projectResourceReleaseCreateRequestBodySchema) as PlatformProjectResourceReleaseCreateRequest;
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await requestProjectResourceRelease(
      { projects: context.projects, approvals: approvals.forTenant(access) },
      resourceReleasesRoute.projectId,
      body,
      access
    ), 201);
    return true;
  }

  return false;
}

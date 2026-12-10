import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineEventReplaySourceApprovalRequest,
  PipelineEventReplaySourceOnboardRequest,
  PipelineGraphRequest,
  PipelineMappingBlueprintMaterializeRequest,
  PipelinePreviewRequest,
  PipelineVersionControlMutationRequest,
  PipelineWorkspaceDeployRequest,
  PipelineWorkspaceSaveRequest
} from "#shared/pipeline";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithLimitAndSchema,
  readJsonBodyWithSchema,
  sendRouteError
} from "../http/route_helpers.js";
import type { PlatformPipelineService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "./access/route_project_access.js";
import { queryPipelineGeotemporalSeries } from "../pipeline/outputs/geotemporal_series_query.js";
import { resolveRouteOntologyProjectAccess } from "./ontology/ontology_project_access.js";
import {
  pipelineBuildScheduleMutationRequestBodySchema,
  pipelineEventReplaySourceApprovalRequestBodySchema,
  pipelineEventReplaySourceOnboardRequestBodySchema,
  pipelineGraphRequestBodySchema,
  pipelineMappingBlueprintMaterializeRequestBodySchema,
  pipelinePreviewRequestBodySchema,
  pipelineVersionControlMutationRequestBodySchema,
  pipelineWorkspaceDeployRequestBodySchema,
  pipelineWorkspaceSaveRequestBodySchema
} from "./pipeline/pipeline_request_schemas.js";

interface PipelineRouteContext {
  pipeline: PlatformPipelineService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const PIPELINE_WORKSPACE_REQUEST_BODY_BYTES = 8 * 1024 * 1024;

export async function handlePipelineRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PipelineRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/pipeline")) {
    return false;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/graph") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelineGraphRequestBodySchema) as PipelineGraphRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.graph(body, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/preview") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelinePreviewRequestBodySchema) as PipelinePreviewRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.preview(body, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const geotemporalQueryRoute = matchRoutePath(url, "/api/pipeline/geotemporal-series/:syncId/query");
  if (request.method === "GET" && geotemporalQueryRoute) {
    try {
      if (!context.projects) throw new HttpRouteError("project service is unavailable", 503);
      const filters = projectContextFiltersFromUrl(url);
      if (!filters.projectId || !filters.resourceId) throw new HttpRouteError("projectId and Pipeline resourceId are required", 422);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      const result = await queryPipelineGeotemporalSeries({
        projects: context.projects,
        projectId: filters.projectId,
        pipelineResourceId: filters.resourceId,
        syncId: geotemporalQueryRoute.syncId,
        query: url.searchParams,
        accessOptions: access.accessOptions
      });
      sendJson(response, url.searchParams.get("format") === "geojson" ? result.data : result);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/pipeline/workspace") {
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.workspace({
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/pipeline/version-control") {
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.versionControl({
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/pipeline/schedules") {
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.schedules({
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/schedules") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelineBuildScheduleMutationRequestBodySchema) as unknown as PipelineBuildScheduleMutationRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.mutateSchedule(
        body,
        requirePipelineActor(access),
        {
          ...filters,
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/version-control") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelineVersionControlMutationRequestBodySchema) as unknown as PipelineVersionControlMutationRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.mutateVersionControl(
        body,
        requirePipelineActor(access),
        {
          ...filters,
          ...access.accessOptions
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/pipeline/event-replay-sources/governance") {
    try {
      if (!context.pipeline.eventReplaySourceGovernance) {
        throw new HttpRouteError("pipeline event replay source governance is unavailable", 503);
      }
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "read");
      sendJson(response, await context.pipeline.eventReplaySourceGovernance({
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if ((request.method === "PUT" || request.method === "POST") && url.pathname === "/api/pipeline/workspace") {
    try {
      const body = await readJsonBodyWithLimitAndSchema(
        request,
        PIPELINE_WORKSPACE_REQUEST_BODY_BYTES,
        pipelineWorkspaceSaveRequestBodySchema
      ) as unknown as PipelineWorkspaceSaveRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.saveWorkspace({
        ...body,
        savedBy: requirePipelineActor(access)
      }, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/mapping-blueprints/materialize") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelineMappingBlueprintMaterializeRequestBodySchema) as PipelineMappingBlueprintMaterializeRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.materializeMappingBlueprint({
        ...body,
        materializedBy: requirePipelineActor(access)
      }, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/event-replay-sources/onboard") {
    try {
      const body = await readJsonBodyWithSchema(request, pipelineEventReplaySourceOnboardRequestBodySchema) as unknown as PipelineEventReplaySourceOnboardRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.onboardEventReplaySource({
        ...body,
        registeredBy: requirePipelineActor(access)
      }, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/event-replay-sources/approval-requests") {
    try {
      if (!context.pipeline.requestEventReplaySourceApproval) {
        throw new HttpRouteError("pipeline event replay source approvals are unavailable", 503);
      }
      const body = await readJsonBodyWithSchema(request, pipelineEventReplaySourceApprovalRequestBodySchema) as unknown as PipelineEventReplaySourceApprovalRequest;
      const filters = projectContextFiltersFromUrl(url);
      const access = await requirePipelineProjectAccess(request, url, context, "write");
      sendJson(response, await context.pipeline.requestEventReplaySourceApproval({
        ...body,
        requestedBy: requirePipelineActor(access)
      }, {
        ...filters,
        ...access.accessOptions
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/pipeline/deploy") {
    try {
      // Governed mapping outputs can legitimately carry a bounded inline
      // snapshot in the workspace posted by Pipeline Builder. Keep the wider
      // allowance local to deployment instead of relaxing every JSON route.
      const body = await readJsonBodyWithLimitAndSchema(
        request,
        PIPELINE_WORKSPACE_REQUEST_BODY_BYTES,
        pipelineWorkspaceDeployRequestBodySchema
      ) as unknown as PipelineWorkspaceDeployRequest;
      const filters = projectContextFiltersFromUrl(url);
      const ontologyAccess = await resolveRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        area: "pipeline"
      });
      const access = ontologyAccess.access;
      const ontologyAuthorization = access.principalSource === "verified_session" || access.principalSource === "api_key"
        ? {
            principalId: requirePipelineActor(access),
            source: access.principalSource,
            capabilities: {
              edit: ontologyAccess.capabilities.edit,
              review: ontologyAccess.capabilities.review,
              publish: ontologyAccess.capabilities.publish
            }
          }
        : undefined;
      sendJson(response, await context.pipeline.deployWorkspace({
        ...body,
        deployedBy: requirePipelineActor(access)
      }, {
        ...filters,
        ...access.accessOptions
      }, ontologyAuthorization));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  sendJson(response, { error: "pipeline endpoint not found" }, 404);
  return true;
}

function requirePipelineActor(access: RouteProjectAccessResult): string {
  if (!access.actor) {
    throw new HttpRouteError("pipeline verified actor is required", 401);
  }
  return access.actor;
}

async function requirePipelineProjectAccess(
  request: IncomingMessage,
  url: URL,
  context: PipelineRouteContext,
  mode: RouteProjectAccessMode
) {
  const filters = projectContextFiltersFromUrl(url);
  if (context.auth && !filters.projectId) {
    throw new HttpRouteError(`pipeline ${mode} access requires projectId`, 400);
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "pipeline"
  });
}

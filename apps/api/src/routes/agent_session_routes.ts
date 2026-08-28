import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentTestRunResponse,
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCleanupResponse,
  PlatformAgentSessionCloseRequest,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionProjectFilesImportRequest,
  PlatformAgentSessionResponse
} from "#shared/agents";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../http/route_helpers.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";
import {
  PLATFORM_PERMISSION_AGENT_RUN,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../platform/identity/platform_auth.js";
import {
  applyAgentResourceScope,
  type AgentRouteContext,
  requireAgentProjectAccess,
  standardAgentRunRequestBody,
  streamAgentRuntimeRun,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agent_route_common.js";
import { requireRoutePermission } from "./route_auth.js";
import {
  agentRunRequestBodySchema,
  agentSessionCleanupRequestBodySchema,
  agentSessionCreateRequestBodySchema,
  agentSessionFileUploadRequestBodySchema,
  agentSessionHeartbeatRequestBodySchema,
  agentSessionProjectFilesImportRequestBodySchema
} from "./agent_request_schemas.js";

export async function handleAgentSessionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  if (url.pathname === "/api/agents/sessions/cleanup" && request.method === "POST") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "agent session cleanup requires platform admin permission"
    );
    const body = await readJsonBodyWithSchema(request, agentSessionCleanupRequestBodySchema) as PlatformAgentSessionCleanupRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const queryLimit = url.searchParams.has("limit")
      ? readPositiveIntegerQueryParam(url, "limit", 100)
      : undefined;
    const { resourceType, ...cleanupFilters } = projectContextFiltersFromUrl(url);
    if (resourceType && resourceType !== "runtime-agent") {
      throw new HttpRouteError("agent session cleanup resourceType must be runtime-agent", 400);
    }
    if (!context.agents.cleanupSessions) {
      throw new HttpRouteError("agent session cleanup is not available", 501);
    }
    const responseBody: PlatformAgentSessionCleanupResponse = await context.agents.cleanupSessions({
      ...routedBody,
      ...cleanupFilters,
      ...(resourceType ? { resourceType: "runtime-agent" as const } : {}),
      limit: queryLimit ?? routedBody.limit
    });
    sendJson(response, responseBody);
    return true;
  }

  const sessionDetailRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId");
  const sessionFilesRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/files");
  const sessionProjectFilesRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/project-files");
  const sessionHeartbeatRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/heartbeat");
  const sessionIngestJobRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/ingest-jobs/:jobId");
  const sessionRunsStreamRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/runs/stream");
  const sessionRunsRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/runs");
  const sessionsRoute = matchRoutePath(url, "/api/agents/:agentId/sessions");

  if (sessionsRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent sessions require agent run permission");
    const body = await readJsonBodyWithSchema(request, agentSessionCreateRequestBodySchema) as PlatformAgentSessionCreateRequest;
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.createSession) throw new HttpRouteError("agent sessions are not available", 501);
    const responseBody: PlatformAgentSessionResponse = await context.agents.createSession(
      sessionsRoute.agentId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody, 201);
    return true;
  }

  if (sessionFilesRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session file uploads require agent run permission");
    const body = await readJsonBodyWithSchema(request, agentSessionFileUploadRequestBodySchema) as PlatformAgentSessionFileUploadRequest;
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.uploadSessionFiles) throw new HttpRouteError("agent session files are not available", 501);
    const responseBody: PlatformAgentSessionFilesResponse = await context.agents.uploadSessionFiles(
      sessionFilesRoute.agentId,
      sessionFilesRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody, responseBody.job ? 202 : 200);
    return true;
  }

  if (sessionProjectFilesRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session project file imports require agent run permission");
    const body = await readJsonBodyWithSchema(request, agentSessionProjectFilesImportRequestBodySchema) as PlatformAgentSessionProjectFilesImportRequest;
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.importSessionProjectFiles) {
      throw new HttpRouteError("agent session project file imports are not available", 501);
    }
    const responseBody = await context.agents.importSessionProjectFiles(
      sessionProjectFilesRoute.agentId,
      sessionProjectFilesRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody, responseBody.job ? 202 : 200);
    return true;
  }

  if (sessionFilesRoute && request.method === "GET") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session files require agent run permission");
    const routedBody = await withCurrentAgentActor<PlatformAgentSessionFilesListRequest>(
      request,
      context.auth,
      {} as PlatformAgentSessionFilesListRequest
    );
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.listSessionFiles) throw new HttpRouteError("agent session files are not available", 501);
    const responseBody: PlatformAgentSessionFilesResponse = await context.agents.listSessionFiles(
      sessionFilesRoute.agentId,
      sessionFilesRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (sessionIngestJobRoute && request.method === "GET") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session ingest jobs require agent run permission");
    const routedBody = await withCurrentAgentActor<PlatformAgentSessionGetRequest>(request, context.auth, {} as PlatformAgentSessionGetRequest);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.getSessionIngestJob) throw new HttpRouteError("agent session ingest jobs are not available", 501);
    const responseBody: PlatformAgentSessionIngestJobResponse = await context.agents.getSessionIngestJob(
      sessionIngestJobRoute.agentId,
      sessionIngestJobRoute.sessionId,
      sessionIngestJobRoute.jobId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (sessionRunsStreamRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session runs require agent run permission");
    const body = standardAgentRunRequestBody(await readJsonBodyWithSchema(request, agentRunRequestBodySchema) as PlatformAgentRunRequest);
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.runSession) throw new HttpRouteError("agent session runs are not available", 501);
    await streamAgentRuntimeRun(response, (runtime) => context.agents.runSession!(
      sessionRunsStreamRoute.agentId,
      sessionRunsStreamRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      { objects: context.objects, tools: context.tools, logic: context.logic, projectAccess: access.accessOptions },
      { runtime }
    ));
    return true;
  }

  if (sessionRunsRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session runs require agent run permission");
    const body = standardAgentRunRequestBody(await readJsonBodyWithSchema(request, agentRunRequestBodySchema) as PlatformAgentRunRequest);
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.runSession) throw new HttpRouteError("agent session runs are not available", 501);
    const responseBody: PlatformAgentRunResponse | PlatformAgentTestRunResponse = await context.agents.runSession(
      sessionRunsRoute.agentId,
      sessionRunsRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      { objects: context.objects, tools: context.tools, logic: context.logic, projectAccess: access.accessOptions }
    );
    sendJson(response, responseBody);
    return true;
  }

  if (sessionHeartbeatRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session heartbeat requires agent run permission");
    const body = await readJsonBodyWithSchema(request, agentSessionHeartbeatRequestBodySchema) as PlatformAgentSessionHeartbeatRequest;
    const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body));
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.heartbeatSession) throw new HttpRouteError("agent sessions are not available", 501);
    const responseBody: PlatformAgentSessionResponse = await context.agents.heartbeatSession(
      sessionHeartbeatRoute.agentId,
      sessionHeartbeatRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (sessionDetailRoute && request.method === "GET") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session reads require agent run permission");
    const routedBody = await withCurrentAgentActor<PlatformAgentSessionGetRequest>(request, context.auth, {} as PlatformAgentSessionGetRequest);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.getSession) throw new HttpRouteError("agent sessions are not available", 501);
    const responseBody: PlatformAgentSessionResponse = await context.agents.getSession(
      sessionDetailRoute.agentId,
      sessionDetailRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  if (sessionDetailRoute && request.method === "DELETE") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session close requires agent run permission");
    const routedBody = await withCurrentAgentActor<PlatformAgentSessionCloseRequest>(request, context.auth, {} as PlatformAgentSessionCloseRequest);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
    if (!context.agents.closeSession) throw new HttpRouteError("agent sessions are not available", 501);
    const responseBody: PlatformAgentSessionResponse = await context.agents.closeSession(
      sessionDetailRoute.agentId,
      sessionDetailRoute.sessionId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  return false;
}

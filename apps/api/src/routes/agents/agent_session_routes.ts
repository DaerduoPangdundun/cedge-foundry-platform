import {bindAgentMemoryInvocation} from "../../platform/agents/access/platform_agent_memory_access.js";
import {bindVerifiedAgentObjectAccess} from "../../platform/agents/access/platform_agent_object_access.js";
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
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionProjectFilesImportRequest,
  PlatformAgentSessionResponse
} from "#shared/agents";
import { sendJson } from "../../http/http.js";
import { optionalMultipartBooleanField, requireMultipartFile } from "../../http/multipart.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import type { PlatformAgentSessionFileBufferUploadRequest } from "../../platform/agents/platform_agent_contract.js";
import { platformAgentSessionMaxUploadedFileBytes } from "../../platform/agents/sessions/platform_agent_session_file_store.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import {
  PLATFORM_PERMISSION_AGENT_RUN,
  PLATFORM_PERMISSION_PLATFORM_ADMIN
} from "../../platform/identity/platform_auth.js";
import {
  applyAgentResourceScope,
  currentAgentObjectSecurityContext,
  type AgentRouteContext,
  requireAgentProjectAccess,
  standardAgentRunRequestBody,
  streamAgentRuntimeRun,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agent_route_common.js";
import { createRouteAipModelAccess } from "../../http/route_aip_model_access.js";
import { requireRouteSessionUser } from "../route_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import {
  agentRunRequestBodySchema,
  agentSessionCleanupRequestBodySchema,
  agentSessionCadPreviewRequestBodySchema,
  agentSessionCreateRequestBodySchema,
  agentSessionHeartbeatRequestBodySchema,
  agentSessionProjectFilesImportRequestBodySchema
} from "./agent_request_schemas.js";

export async function handleAgentSessionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  async function memoryRequest<T extends object>(value: T): Promise<T> {
    const session = await requireRouteSessionUser(request, context.auth);
    if (!context.auth) throw new HttpRouteError("Agent memory credential service unavailable", 503);
    return bindAgentMemoryInvocation(value, {
      modelAccess: createRouteAipModelAccess(request, context.auth, session),
      ...(context.auth.captureModelAuthorityCredential ? {credential: await context.auth.captureModelAuthorityCredential(request)} : {})
    });
  }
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
  const cadPreviewRoute = matchRoutePath(url, "/api/agents/:agentId/sessions/:sessionId/files/:fileId/cad-preview");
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
    );
    sendJson(response, responseBody, 201);
    return true;
  }

  if (sessionFilesRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "agent session file uploads require agent run permission");
    const multipart = String(request.headers["content-type"] ?? "").toLowerCase().startsWith("multipart/form-data");
    if (multipart) {
      if (!context.agents.uploadSessionFilesBinary) {
        throw new HttpRouteError("agent session binary file uploads are not available", 501);
      }
      const maxFileBytes = platformAgentSessionMaxUploadedFileBytes();
      const file = requireMultipartFile(request, maxFileBytes, "agent session file");
      const fileName = file.fileName.trim();
      if (!fileName || fileName.length > 255) {
        throw new HttpRouteError("agent session file has an invalid name", 400);
      }
      const mimeType = file.mimeType.trim();
      const embed = optionalMultipartBooleanField(file.fields, "embed", "agent session file");
      const body = {
        files: [{
          fileName,
          ...(mimeType ? { mimeType: mimeType.slice(0, 255) } : {}),
          content: await file.readBuffer(maxFileBytes)
        }],
        ...(embed === undefined ? {} : { embed })
      } as unknown as PlatformAgentSessionFileBufferUploadRequest;
      const scopedBody = applyAgentResourceScope(url, await withCurrentAgentActor(request, context.auth, body)) as PlatformAgentSessionFileBufferUploadRequest;
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const responseBody: PlatformAgentSessionFilesResponse = await context.agents.uploadSessionFilesBinary(
        sessionFilesRoute.agentId,
        sessionFilesRoute.sessionId,
        await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
      );
      sendJson(response, responseBody, responseBody.job ? 202 : 200);
      return true;
    }
    throw new HttpRouteError("agent session file uploads require multipart/form-data", 415);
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
    );
    sendJson(response, responseBody, responseBody.job ? 202 : 200);
    return true;
  }

  if (cadPreviewRoute && request.method === "POST") {
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_AGENT_RUN, "CAD preview requires agent run permission");
    const body = await readJsonBodyWithSchema(request, agentSessionCadPreviewRequestBodySchema);
    const scoped = await withCurrentAgentActor<PlatformAgentSessionGetRequest>(request, context.auth,
      applyAgentResourceScope(url, body));
    const access = await requireAgentProjectAccess(request, context, scoped, "read");
    const security = await currentAgentObjectSecurityContext(request, url, context);
    if (!context.agents.previewSessionCad) throw new HttpRouteError("Session CAD preview is unavailable", 501);
    const abort = new AbortController();
    const cancel = () => { if (!response.writableEnded) abort.abort(); };
    response.once("close", cancel);
    try {
      const result = await context.agents.previewSessionCad(cadPreviewRoute.agentId, cadPreviewRoute.sessionId, cadPreviewRoute.fileId,
        bindVerifiedAgentObjectAccess(withVerifiedAgentProjectAccess(scoped, access.accessOptions), security.objectAccess), context.tools, abort.signal);
      sendJson(response, result);
    } finally { response.off("close", cancel); }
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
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
    const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
    await streamAgentRuntimeRun(response, async (runtime) => context.agents.runSession!(
      sessionRunsStreamRoute.agentId,
      sessionRunsStreamRoute.sessionId,
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)),
      { objects: context.objects, tools: context.tools, logic: context.logic, projectAccess: access.accessOptions, ...objectSecurity },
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
    const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
    const responseBody: PlatformAgentRunResponse | PlatformAgentTestRunResponse = await context.agents.runSession(
      sessionRunsRoute.agentId,
      sessionRunsRoute.sessionId,
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)),
      { objects: context.objects, tools: context.tools, logic: context.logic, projectAccess: access.accessOptions, ...objectSecurity }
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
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
      await memoryRequest(withVerifiedAgentProjectAccess(scopedBody, access.accessOptions))
    );
    sendJson(response, responseBody);
    return true;
  }

  return false;
}

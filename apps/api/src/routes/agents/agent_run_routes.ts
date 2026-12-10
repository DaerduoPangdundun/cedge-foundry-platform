import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAgentConversationDeleteResponse,
  PlatformAgentJobResponse,
  PlatformAgentRunFeedbackRequest,
  PlatformAgentRunFeedbackResponse,
  PlatformAgentRunJobEnqueueRequest,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentRunsResponse,
  PlatformAgentRuntimeSessionResponse
} from "#shared/agents";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import { projectContextMatches } from "../../platform/projects/access/project_context_filtering.js";
import { PLATFORM_PERMISSION_AGENT_RUN } from "../../platform/identity/platform_auth.js";
import { requireRoutePermission, requireRouteUser } from "../route_auth.js";
import {
  applyAgentResourceScope,
  assertAgentProjectContext,
  currentAgentObjectSecurityContext,
  currentAgentReadFilters,
  type AgentRouteContext,
  requireAgentProjectAccess,
  requireAgentResourceScope,
  standardAgentRunRequestBody,
  streamAgentRuntimeRun,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agent_route_common.js";
import type { PlatformAgentProjectResourceFilters } from "../../platform/agents/platform_agent_contract.js";
import {
  agentRunFeedbackRequestBodySchema,
  agentRunJobEnqueueRequestBodySchema,
  agentRunRequestBodySchema
} from "./agent_request_schemas.js";

export async function handleAgentRunRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  const runtimeSessionRoute = matchRoutePath(url, "/api/agents/:agentId/runs/:runId/runtime-session");
  if (runtimeSessionRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const draft = await context.agents.get(runtimeSessionRoute.agentId, {
      ...filters,
      ...access.accessOptions
    });
    if (!draft) throw new HttpRouteError("agent draft not found", 404);
    assertAgentProjectContext(draft, filters);
    if (!context.agents.getRuntimeSession) {
      throw new HttpRouteError("Agent runtime session reads are unavailable", 501);
    }
    const responseBody: PlatformAgentRuntimeSessionResponse = await context.agents.getRuntimeSession(
      runtimeSessionRoute.agentId,
      runtimeSessionRoute.runId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions),await currentAgentObjectSecurityContext(request,url,context)
    );
    sendJson(response, responseBody);
    return true;
  }

  const conversationDeleteRoute = matchRoutePath(url, "/api/agents/:agentId/conversations/:conversationId");
  if (conversationDeleteRoute && request.method === "DELETE") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_AGENT_RUN,
      "deleting an Agent Studio conversation requires agent run permission"
    );
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "write");
    if (!context.agents.deleteConversation) {
      throw new HttpRouteError("Agent Studio conversation deletion is unavailable", 501);
    }
    const responseBody: PlatformAgentConversationDeleteResponse = await context.agents.deleteConversation(
      conversationDeleteRoute.agentId,
      conversationDeleteRoute.conversationId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  const runDeleteRoute = matchRoutePath(url, "/api/agents/:agentId/runs/:runId");
  if (runDeleteRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    if (!context.agents.getRun) throw new HttpRouteError("Agent run lookup unavailable", 501);
    const run = await context.agents.getRun(runDeleteRoute.agentId, runDeleteRoute.runId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions),await currentAgentObjectSecurityContext(request,url,context));
    if (!run) throw new HttpRouteError("Agent run not found", 404);
    sendJson(response, { ok: true, kind: "agent_run", run });
    return true;
  }
  if (runDeleteRoute && request.method === "DELETE") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_AGENT_RUN,
      "deleting an Agent Studio test run requires agent run permission"
    );
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "write");
    if (!context.agents.deleteTestRun) {
      throw new HttpRouteError("Agent Studio test-run deletion is unavailable", 501);
    }
    const responseBody = await context.agents.deleteTestRun(
      runDeleteRoute.agentId,
      runDeleteRoute.runId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions)
    );
    sendJson(response, responseBody);
    return true;
  }

  const runFeedbackRoute = matchRoutePath(url, "/api/agents/:agentId/runs/:runId/feedback");
  if (runFeedbackRoute && request.method === "POST") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_AGENT_RUN,
      "agent run feedback requires agent run permission"
    );
    const body = (await readJsonBodyWithSchema(
      request,
      agentRunFeedbackRequestBodySchema
    )) as PlatformAgentRunFeedbackRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const responseBody: PlatformAgentRunFeedbackResponse = await context.agents.submitRunFeedback(
      runFeedbackRoute.agentId,
      runFeedbackRoute.runId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    sendJson(response, responseBody);
    return true;
  }

  const runJobsRoute = matchRoutePath(url, "/api/agents/:agentId/runs/jobs");
  if (runJobsRoute && request.method === "POST") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_AGENT_RUN,
      "agent run jobs require agent run permission"
    );
    const body = (await readJsonBodyWithSchema(
      request,
      agentRunJobEnqueueRequestBodySchema
    )) as PlatformAgentRunJobEnqueueRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const responseBody: PlatformAgentJobResponse = await context.agents.enqueueRunJob(
      runJobsRoute.agentId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      await currentAgentObjectSecurityContext(request, url, context)
    );
    sendJson(response, responseBody, 202);
    return true;
  }

  const runsStreamRoute = matchRoutePath(url, "/api/agents/:agentId/runs/stream");
  const runsRoute = matchRoutePath(url, "/api/agents/:agentId/runs");
  if (runsStreamRoute && request.method === "POST") {
    const { agentId } = runsStreamRoute;
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_AGENT_RUN,
      "agent runs require agent run permission"
    );
    const body = standardAgentRunRequestBody(
      (await readJsonBodyWithSchema(request, agentRunRequestBodySchema)) as PlatformAgentRunRequest
    );
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
    await streamAgentRuntimeRun(response, (runtime) =>
      context.agents.run(
        agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
        {
          objects: context.objects,
          tools: context.tools,
          logic: context.logic,
          projectAccess: access.accessOptions,
          ...objectSecurity
        },
        { runtime }
      )
    );
    return true;
  }
  if (runsRoute) {
    const { agentId } = runsRoute;
    if (request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      if (url.searchParams.has("conversationId")) {
        const conversationId = url.searchParams.get("conversationId") ?? "";
        if (!conversationId.trim() || conversationId !== conversationId.trim() || conversationId.length > 200) {
          throw new HttpRouteError("Invalid conversationId", 400);
        }
        Object.assign(filters, { conversationId });
      }
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const draft = await context.agents.get(agentId, {
        ...filters,
        ...access.accessOptions
      });
      if (!draft) throw new HttpRouteError("agent draft not found", 404);
      assertAgentProjectContext(draft, filters);
      const body: PlatformAgentRunsResponse = filterAgentRunsResponse(
        await context.agents.listRuns(
          agentId,
          readPositiveIntegerQueryParam(url, "limit", 20),
          withVerifiedAgentProjectAccess(filters, access.accessOptions),await currentAgentObjectSecurityContext(request,url,context)
        ),
        filters
      );
      sendJson(response, body);
      return true;
    }
    if (request.method === "POST") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_AGENT_RUN,
        "agent runs require agent run permission"
      );
      const body = standardAgentRunRequestBody(
        (await readJsonBodyWithSchema(request, agentRunRequestBodySchema)) as PlatformAgentRunRequest
      );
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
      const responseBody: PlatformAgentRunResponse = await context.agents.run(
        agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
        {
          objects: context.objects,
          tools: context.tools,
          logic: context.logic,
          projectAccess: access.accessOptions,
          ...objectSecurity
        }
      );
      sendJson(response, responseBody);
      return true;
    }
  }

  return false;
}

function filterAgentRunsResponse(
  response: PlatformAgentRunsResponse,
  filters: PlatformAgentProjectResourceFilters
): PlatformAgentRunsResponse {
  const runs = response.runs.filter((run) => projectContextMatches(run, filters));
  return {
    ...response,
    total: runs.length,
    runs
  };
}

import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAgentHarnessRunRequest,
  PlatformAgentHarnessRunResponse,
  PlatformAgentHarnessRunsResponse,
  PlatformAgentHarnessSuiteResponse,
  PlatformAgentHarnessSuitesResponse,
  PlatformAgentHarnessSuiteUpsertRequest,
  PlatformAgentJobEnqueueRequest,
  PlatformAgentJobResponse
} from "#shared/agents";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import {
  applyAgentResourceScope,
  currentAgentReadFilters,
  requireAgentProjectAccess,
  requireAgentResourceScope,
  type AgentRouteContext,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agent_route_common.js";
import { requireRouteUser } from "../route_auth.js";
import {
  agentHarnessJobEnqueueRequestBodySchema,
  agentHarnessRunRequestBodySchema,
  agentHarnessSuiteRunRequestBodySchema,
  agentHarnessSuiteUpsertRequestBodySchema
} from "./agent_request_schemas.js";

export async function handleAgentHarnessRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  const harnessSuitesRoute = matchRoutePath(url, "/api/agents/:agentId/harness-suites");
  const harnessSuiteJobRoute = matchRoutePath(url, "/api/agents/:agentId/harness-suites/:suiteId/jobs");
  const harnessSuiteRunRoute = matchRoutePath(url, "/api/agents/:agentId/harness-suites/:suiteId/run");
  const harnessSuiteDetailRoute = matchRoutePath(url, "/api/agents/:agentId/harness-suites/:suiteId");
  if (harnessSuiteJobRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, agentHarnessJobEnqueueRequestBodySchema) as PlatformAgentJobEnqueueRequest;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const responseBody: PlatformAgentJobResponse = await context.agents.enqueueHarnessSuiteJob(
      harnessSuiteJobRoute.agentId,
      harnessSuiteJobRoute.suiteId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
    );
    sendJson(response, responseBody, 202);
    return true;
  }
  if (harnessSuiteRunRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, agentHarnessSuiteRunRequestBodySchema) as Omit<PlatformAgentHarnessRunRequest, "cases">;
    const routedBody = await withCurrentAgentActor(request, context.auth, body);
    const scopedBody = applyAgentResourceScope(url, routedBody);
    const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
    const responseBody: PlatformAgentHarnessRunResponse = await context.agents.runHarnessSuite(
      harnessSuiteRunRoute.agentId,
      harnessSuiteRunRoute.suiteId,
      withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
      {
        objects: context.objects,
        tools: context.tools,
        projectAccess: access.accessOptions
      }
    );
    sendJson(response, responseBody);
    return true;
  }
  if (harnessSuiteDetailRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const responseBody = await context.agents.getHarnessSuite(
      harnessSuiteDetailRoute.agentId,
      harnessSuiteDetailRoute.suiteId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions)
    );
    if (!responseBody) throw new HttpRouteError("agent harness suite not found", 404);
    sendJson(response, {
      ok: true,
      kind: "agent_harness_suite",
      generatedAt: new Date().toISOString(),
      suite: responseBody
    } satisfies PlatformAgentHarnessSuiteResponse);
    return true;
  }
  if (harnessSuitesRoute) {
    if (request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const responseBody: PlatformAgentHarnessSuitesResponse = await context.agents.listHarnessSuites(
        harnessSuitesRoute.agentId,
        readPositiveIntegerQueryParam(url, "limit", 20),
        withVerifiedAgentProjectAccess(filters, access.accessOptions)
      );
      sendJson(response, responseBody);
      return true;
    }
    if (request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, agentHarnessSuiteUpsertRequestBodySchema) as PlatformAgentHarnessSuiteUpsertRequest;
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const responseBody: PlatformAgentHarnessSuiteResponse = await context.agents.upsertHarnessSuite(
        harnessSuitesRoute.agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
      );
      sendJson(response, responseBody, 201);
      return true;
    }
  }

  const harnessRoute = matchRoutePath(url, "/api/agents/:agentId/harness");
  const harnessDetailRoute = matchRoutePath(url, "/api/agents/:agentId/harness/:harnessRunId");
  if (harnessDetailRoute && request.method === "GET") {
    await requireRouteUser(request, context.auth);
    const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
    const access = await requireAgentProjectAccess(request, context, filters, "read");
    const responseBody = await context.agents.getHarnessRun(
      harnessDetailRoute.agentId,
      harnessDetailRoute.harnessRunId,
      withVerifiedAgentProjectAccess(filters, access.accessOptions)
    );
    if (!responseBody) throw new HttpRouteError("agent harness run not found", 404);
    sendJson(response, responseBody);
    return true;
  }
  if (harnessRoute) {
    if (request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const responseBody: PlatformAgentHarnessRunsResponse = await context.agents.listHarnessRuns(
        harnessRoute.agentId,
        readPositiveIntegerQueryParam(url, "limit", 20),
        withVerifiedAgentProjectAccess(filters, access.accessOptions)
      );
      sendJson(response, responseBody);
      return true;
    }
    if (request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, agentHarnessRunRequestBodySchema) as PlatformAgentHarnessRunRequest;
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const responseBody: PlatformAgentHarnessRunResponse = await context.agents.runHarness(
        harnessRoute.agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
        {
          objects: context.objects,
          tools: context.tools,
          projectAccess: access.accessOptions
        }
      );
      sendJson(response, responseBody);
      return true;
    }
  }

  return false;
}

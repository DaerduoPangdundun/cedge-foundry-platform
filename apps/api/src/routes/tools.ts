import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ToolDescriptorResponse,
  ToolboxListResponse,
  ToolboxToolsResponse,
  ToolboxId,
  ToolResultRecord,
  ToolResultResponse,
  ToolRunRequest,
  ToolRunResponse
} from "#shared";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { requestIdSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformToolService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import { bindVerifiedAgentObjectAccess } from "../platform/agents/platform_agent_object_access.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import {
  projectContextFiltersFromUrl,
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../platform/projects/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./route_project_access.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  requireRouteUser,
  routeSessionTenantScope
} from "./route_auth.js";
import {
  routeObjectSetAccessRequest,
  routeObjectSetPrincipal
} from "./route_object_set_principal.js";

interface ToolRouteContext {
  tools: PlatformToolService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const toolRunRequestSchema: z.ZodType<ToolRunRequest> = requestStrictObject({
  name: requestIdSchema,
  input: z.json().optional()
});

function requiresScopedToolResult(record: ToolResultRecord): boolean {
  return Boolean(record.projectId && record.resourceId && record.resourceType);
}

function toolResultMatchesScope(
  record: ToolResultRecord,
  filters: PlatformProjectContextFilters
): boolean {
  return projectContextMatches({
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType
  }, filters);
}

function assertToolResultScope(record: ToolResultRecord, filters: PlatformProjectContextFilters): void {
  const requestedScopedRead = Boolean(filters.projectId || filters.resourceId || filters.resourceType);
  if (!requiresScopedToolResult(record)) {
    if (requestedScopedRead) {
      const error = new Error("tool result not found in requested project scope") as Error & { status: number };
      error.status = 404;
      throw error;
    }
    return;
  }
  if (!filters.projectId || !filters.resourceId || !filters.resourceType) {
    const error = new Error("tool result read requires projectId, resourceId, and resourceType") as Error & { status: number };
    error.status = 400;
    throw error;
  }
  if (!toolResultMatchesScope(record, filters)) {
    const error = new Error("tool result not found in requested project scope") as Error & { status: number };
    error.status = 404;
    throw error;
  }
}

async function requireUnscopedToolResultAccess(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<void> {
  await requireRoutePermission(
    request,
    auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "unscoped tool result access requires platform admin permission"
  );
}

async function requireUnscopedToolRunAccess(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<string> {
  return (await requireRoutePermission(
    request,
    auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "unscoped tool execution requires platform admin permission"
  )).userId;
}

function hasProjectContextFilters(filters: PlatformProjectContextFilters): boolean {
  return Boolean(filters.projectId || filters.resourceId || filters.resourceType);
}

function toolInputWithVerifiedActor(
  input: unknown,
  actor: string | undefined,
  objectAccess: PlatformObjectSetAccessRequest
): unknown {
  if (!actor || !input || typeof input !== "object" || Array.isArray(input)) return input;
  return bindVerifiedAgentObjectAccess({
    ...(input as Record<string, unknown>),
    actor
  }, objectAccess);
}

async function requireToolProjectAccess(
  request: IncomingMessage,
  context: ToolRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "tool"
  });
}

export async function handleToolRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ToolRouteContext
): Promise<boolean> {
  const { tools } = context;

  if (request.method === "GET" && url.pathname === "/api/tools") {
    await requireRouteUser(request, context.auth);
    sendJson(response, {
      error: "full tool listing has been removed; use /api/toolboxes and /api/toolboxes/:toolboxId/tools"
    }, 410);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/toolboxes") {
    await requireRouteUser(request, context.auth);
    const body: ToolboxListResponse = { toolboxes: tools.listToolboxes() };
    sendJson(response, body);
    return true;
  }

  const toolboxRoute = matchRoutePath(url, "/api/toolboxes/:toolboxId/tools");
  if (request.method === "GET" && toolboxRoute) {
    await requireRouteUser(request, context.auth);
    const toolboxId = toolboxRoute.toolboxId as ToolboxId;
    const toolboxTools = tools.listByToolbox(toolboxId);
    if (!toolboxTools) {
      sendJson(response, { error: "unknown toolbox" }, 404);
      return true;
    }
    const body: ToolboxToolsResponse = toolboxTools;
    sendJson(response, body);
    return true;
  }

  const toolDetailRoute = matchRoutePath(url, "/api/tools/:toolName");
  if (request.method === "GET" && toolDetailRoute) {
    await requireRouteUser(request, context.auth);
    const { toolName } = toolDetailRoute;
    const tool = tools.describe(toolName);
    if (!tool) {
      sendJson(response, { error: "unknown tool" }, 404);
      return true;
    }
    const body: ToolDescriptorResponse = { tool };
    sendJson(response, body);
    return true;
  }

  const toolResultRoute = matchRoutePath(url, "/api/tool-results/:resultId");
  if (request.method === "GET" && toolResultRoute) {
    const { resultId } = toolResultRoute;
    const filters = projectContextFiltersFromUrl(url);
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      let resultScope = {
        ...filters,
        ...routeSessionTenantScope(session)
      };
      if (hasProjectContextFilters(filters)) {
        const access = await requireToolProjectAccess(request, context, filters, "read");
        resultScope = {
          ...resultScope,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        };
      }
      const record = await tools.getResult(resultId, resultScope);
      if (!record) {
        sendJson(response, { error: "tool result not found" }, 404);
        return true;
      }
      assertToolResultScope(record, filters);
      if (!requiresScopedToolResult(record)) {
        await requireUnscopedToolResultAccess(request, context.auth);
      }
      const body: ToolResultResponse = { record };
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/tools/run") {
    const body = await readJsonBodyWithSchema(request, toolRunRequestSchema);
    if (!body.name) {
      const payload: ToolRunResponse = { ok: false, compact: true, error: "name is required" };
      sendJson(response, payload, 400);
      return true;
    }
    try {
      const filters = projectContextFiltersFromUrl(url);
      let actor: string | undefined;
      const session = await requireRouteSessionUser(request, context.auth);
      let resultScope = {
        ...filters,
        ...routeSessionTenantScope(session)
      };
      if (hasProjectContextFilters(filters)) {
        const access = await requireToolProjectAccess(request, context, filters, "write");
        actor = access.actor;
        resultScope = {
          ...resultScope,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        };
      } else {
        actor = await requireUnscopedToolRunAccess(request, context.auth);
      }

      const input = body.input as Record<string, unknown> | undefined;
      const inputProjectId = input?.projectId ?? (input?.projectBinding as Record<string, unknown> | undefined)?.projectId;
      if (typeof inputProjectId === "string" && inputProjectId.trim() && inputProjectId !== filters.projectId) {
        throw new HttpRouteError("tool input projectId must match route scope", 403);
      }

      const principal = await routeObjectSetPrincipal(request, url, context);
      const objectAccess = await routeObjectSetAccessRequest(request, url, "use", context, principal);
      const payload = await tools.runAndStore(body.name, toolInputWithVerifiedActor(body.input ?? {}, actor, objectAccess), {
        scope: resultScope
      });
      sendJson(response, payload);
    } catch (error) {
      const status = routeErrorStatus(error);
      const payload: ToolRunResponse = {
        ok: false,
        compact: true,
        error: routeErrorBody(error).error
      };
      sendJson(response, payload, status);
    }
    return true;
  }

  return false;
}

import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformIdentityService,
  PlatformLogicService,
  PlatformMcpService,
  PlatformObjectService
} from "../core/runtime/platform_runtime_services.js";
import { sendJson } from "../http/http.js";
import { readJsonValue, sendRouteError } from "../http/route_helpers.js";
import { handlePlatformMcpJsonRpc } from "../platform/mcp/platform_mcp_protocol.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  routeSessionTenantScope
} from "./route_auth.js";
import { requireRouteProjectAccess } from "./route_project_access.js";
import {
  objectSetPrincipalFromSession,
  routeObjectReadAccessRequest
} from "./route_object_set_principal.js";

interface McpRouteContext {
  mcp: PlatformMcpService;
  logic?: PlatformLogicService;
  objects?: PlatformObjectService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

export async function handleMcpRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: McpRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/mcp")) {
    return false;
  }

  if (request.method === "GET" && url.pathname === "/api/mcp/tool-surface") {
    const session = await requireRouteSessionUser(request, context.auth);
    const filters = projectContextFiltersFromUrl(url);
    if (filters.projectId) {
      await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "mcp tool surface"
      });
    }
    const scope = routeScope(url);
    if (scope === "all") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "platform admin permission is required for full MCP tool-surface scope"
      );
    }
    if (includeRuntimeTools(url)) {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "platform admin permission is required for internal MCP runtime tools"
      );
    }
    sendJson(response, await context.mcp.toolSurface({
      ...filters,
      ...mcpRouteTenant(session),
      ...(scope ? { scope } : {}),
      includeRuntimeTools: includeRuntimeTools(url)
    }));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/mcp/rpc") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      const filters = projectContextFiltersFromUrl(url);
      await requireMcpScopeAccess(request, url, context, filters);
      const result = await handlePlatformMcpJsonRpc(await readJsonValue(request), {
        mcp: context.mcp,
        logic: context.logic,
        objects: context.objects,
        surfaceOptions: {
          ...filters,
          ...mcpRouteTenant(session),
          ...(routeScope(url) ? { scope: routeScope(url) } : {}),
          includeRuntimeTools: includeRuntimeTools(url)
        },
        objectAccess: context.objects
          ? await routeObjectReadAccessRequest(request, url, context)
          : undefined,
        principal: objectSetPrincipalFromSession(session),
        actor: {
          userId: session.user.userId,
          username: session.user.username,
          displayName: session.user.displayName,
          ...mcpRouteTenant(session)
        }
      });
      if (!result.body) {
        response.writeHead(result.status);
        response.end();
        return true;
      }
      sendJson(response, result.body, result.status);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function mcpRouteTenant(
  session: Awaited<ReturnType<typeof requireRouteSessionUser>>
) {
  return routeSessionTenantScope(session);
}

async function requireMcpScopeAccess(
  request: IncomingMessage,
  url: URL,
  context: McpRouteContext,
  filters: PlatformProjectContextFilters
): Promise<void> {
  if (filters.projectId) {
    await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: "read",
      area: "mcp protocol"
    });
  }
  if (routeScope(url) === "all") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "platform admin permission is required for full MCP protocol scope"
    );
  }
  if (includeRuntimeTools(url)) {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "platform admin permission is required for internal MCP runtime tools"
    );
  }
}

function routeScope(url: URL): "all" | "global" | "project" | undefined {
  const scope = url.searchParams.get("scope")?.trim();
  return scope === "all" || scope === "global" || scope === "project" ? scope : undefined;
}

function includeRuntimeTools(url: URL): boolean {
  return url.searchParams.get("includeRuntimeTools") === "true";
}

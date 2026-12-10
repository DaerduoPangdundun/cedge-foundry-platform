import type { IncomingMessage } from "node:http";
import { isDeepStrictEqual } from "node:util";
import type { McpToolSurfaceRecord, McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformOperationDefinition } from "#shared/platform-operations";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import { summarizeMcpToolSurfaces } from "../../platform/mcp/platform_mcp_projection.js";
import { HttpRouteError, routeErrorStatus } from "../../http/route_helpers.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { isNativeProjectCommand } from "../projects/project_command_lifecycle_access.js";
import { resolveRouteOntologyProjectResourceVisibility } from "../ontology/ontology_project_access.js";
import { applicationOperationCatalog, authorizeOperationApplicationCatalogEntry,
  type OperationApplicationRouteContext } from "../applications/platform_operation_application_access.js";
import { requestHasApplicationToken } from "../applications/application_restrictions.js";
import { routeObjectSetAccessRequest, routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import { refreshRouteSession } from "../route_auth.js";
import { intersectPlatformPrincipal } from "../../platform/identity/access/platform_principal_authority.js";
import { hasMcpOAuthRequest, authorizeMcpOAuthCatalogEntry, projectMcpOAuthToolInput, reauthorizeMcpOAuthRequest } from "../mcp_oauth_access.js";
import { boundedMcpReads } from "../../platform/mcp/platform_mcp_bounded_reads.js";

/** Apply the same current resource checks to both discovery and call-time lookup. */
export async function authorizeMcpToolSurface(
  request: IncomingMessage,
  url: URL,
  context: OperationApplicationRouteContext & { auth?: PlatformAuthService; projects?: PlatformProjectService; tools?: PlatformToolService },
  surface: McpToolSurfaceResponse
): Promise<McpToolSurfaceResponse> {
  const original = await routeObjectSetPrincipal(request, url, context);
  const filters = projectContextFiltersFromUrl(url);
  const deliveryScopes = new Map<string, Parameters<typeof requireRouteProjectAccess>[1]>();
  function retainScope(scope: PlatformProjectContextFilters, mode: "read" | "write" = "read", definition?: Readonly<PlatformOperationDefinition>) {
    const projectCommand = definition && isNativeProjectCommand(definition) ? definition : undefined;
    deliveryScopes.set(JSON.stringify({ scope, mode, command: Boolean(projectCommand) }), {
      ...context, scope, mode, area: "mcp catalog delivery", ...(projectCommand ? { projectCommand } : {})
    });
  }
  if (filters.projectId) retainScope(filters);
  const catalog = await applicationOperationCatalog(request, url, context);
  const visibility = new Map<string, ReturnType<typeof resolveRouteOntologyProjectResourceVisibility>>();
  const resources = new Map<string, Promise<boolean>>();
  async function canSee(tool: McpToolSurfaceRecord): Promise<boolean> {
    if (hasMcpOAuthRequest(request) && (tool.kind !== "platform_operation" || !await authorizeMcpOAuthCatalogEntry(request, tool.source.id, context.tools?.operations?.describe(tool.source.id) ?? undefined))) return false;
    if (requestHasApplicationToken(request)) {
      if (!catalog || tool.kind !== "platform_operation") return false;
      if (!await authorizeOperationApplicationCatalogEntry(request, url, context, tool.source.id, catalog)) return false;
    }
    const binding = tool.projectBinding ?? tool.source.projectBinding;
    if (filters.projectId && binding?.projectId && filters.projectId !== binding.projectId) return false;
    if (filters.resourceId && binding?.resourceId && filters.resourceId !== binding.resourceId) return false;
    if (filters.resourceType && binding?.resourceType && filters.resourceType !== binding.resourceType) return false;
    const projectId = filters.projectId ?? binding?.projectId;
    if (projectId && tool.kind === "platform_operation" && context.tools?.operations?.describe(tool.source.id)?.projectAccess === "write") {
      await requireRouteProjectAccess(request, { ...context, scope: { ...filters, projectId, ...(binding?.resourceId ? { resourceId: binding.resourceId } : {}) },
        mode: "write", area: "mcp task lifecycle",projectCommand:context.tools.operations.describe(tool.source.id) ?? undefined });
    }
    if (tool.kind === "platform_operation" && context.tools?.operations) {
      const write = context.tools.operations.describe(tool.source.id)?.projectAccess === "write";
      await context.tools.operations.authorizeScope(tool.source.id,
        await routeObjectSetAccessRequest(request, url, write ? "use" : "read", context), "mcp");
    }
    if (tool.kind === "agent_function" || tool.kind === "logic_function") {
      if (tool.source.resourceScope === "system" || tool.source.resourceScope === "tenant") return !binding;
      if (tool.source.resourceScope !== "project" || !binding?.projectId || !binding.resourceId) return false;
    }
    if (!projectId) return true;
    {
      const scope = { ...filters, projectId, ...(binding?.resourceId ? { resourceId: binding.resourceId, resourceType: binding.resourceType } : {}) };
      const key = JSON.stringify(scope);
      if (!resources.has(key)) resources.set(key, requireRouteProjectAccess(request, {
        ...context, scope, mode: "read", area: "mcp tool resource"
      }).then(() => true));
      await resources.get(key);
    }
    if (tool.kind === "ontology_object_query" || tool.kind === "ontology_action") {
      if (!visibility.has(projectId)) visibility.set(projectId, resolveRouteOntologyProjectResourceVisibility(request, {
        ...context, scope: { projectId }, area: "mcp tool visibility"
      }));
      const access = await visibility.get(projectId)!;
      return access.canView({
        resourceKind: tool.kind === "ontology_object_query" ? "object_type" : "action_type",
        resourceId: tool.source.objectTypeId ?? tool.source.actionTypeId ?? tool.source.id
      });
    }
    return true;
  }
  const reads = await boundedMcpReads(surface.tools, async tool => {
    try {
      if (!await canSee(tool)) return undefined;
      const projected = projectMcpOAuthToolInput(request, tool);
      const binding = tool.projectBinding ?? tool.source.projectBinding, projectId = filters.projectId ?? binding?.projectId;
      if (projectId) {
        retainScope({ ...filters, projectId, ...(binding?.resourceId ? { resourceId: binding.resourceId, resourceType: binding.resourceType } : {}) });
        const definition = tool.kind === "platform_operation" ? context.tools?.operations?.describe(tool.source.id) : undefined;
        if (definition?.projectAccess === "write") retainScope({ ...filters, projectId, ...(binding?.resourceId ? { resourceId: binding.resourceId } : {}) }, "write", definition);
      }
      return projected;
    } catch (error) {
      if (![403, 404, 410, ...(catalog || hasMcpOAuthRequest(request) ? [409] : [])].includes(routeErrorStatus(error))) throw error;
      return undefined;
    }
  });
  const tools = reads.filter((tool): tool is McpToolSurfaceRecord => tool !== undefined);
  if (catalog) await applicationOperationCatalog(request, url, context);
  // Check each distinct scope once, rather than repeating domain authorization for every tool.
  await boundedMcpReads([...deliveryScopes.values()], scope => requireRouteProjectAccess(request, scope));
  if (hasMcpOAuthRequest(request)) await reauthorizeMcpOAuthRequest(request);
  else {
    if (!context.auth) throw new HttpRouteError("authentication required", 401);
    await refreshRouteSession(request, context.auth);
  }
  const fresh = await routeObjectSetPrincipal(request, url, context);
  if (fresh.id !== original.id || fresh.source !== original.source
    || !isDeepStrictEqual(intersectPlatformPrincipal(fresh, original), intersectPlatformPrincipal(original, original)))
    throw new HttpRouteError("MCP credential changed before catalog delivery", 403);
  return { ...surface, tools, summary: summarizeMcpToolSurfaces(tools) };
}

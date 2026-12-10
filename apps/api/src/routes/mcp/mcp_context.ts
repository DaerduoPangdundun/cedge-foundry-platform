import type { IncomingMessage } from "node:http";
import type { PlatformIdentityService, PlatformLogicService, PlatformMcpService, PlatformObjectService, PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import { routeErrorBody } from "../../http/route_helpers.js";
import { callPlatformMcpTool, type PlatformMcpProtocolContext } from "../../platform/mcp/platform_mcp_protocol.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN, type PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { requireRoutePermission, requireRouteSessionUser, routeSessionTenantScope } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { objectSetPrincipalFromSession, routeObjectReadAccessRequest } from "../access/route_object_set_principal.js";
import { runAuthorizedPlatformTool, readAuthorizedPlatformToolResult, readAuthorizedPlatformToolArtifact } from "../tools.js";
import { authorizeMcpToolSurface } from "./mcp_tool_access.js";
import { isReadOnlyPlatformOperation, isSupportedPlatformMcpComputeOperation, isSupportedPlatformMcpLifecycleOperation, isSupportedPlatformGovernedOperation, isSupportedPlatformNativeCommand } from "#shared/platform-operations";
import { HttpRouteError } from "../../http/route_helpers.js";
import { applicationOperationCatalog, type OperationApplicationRouteContext } from "../applications/platform_operation_application_access.js";
import { requestHasApplicationToken } from "../applications/application_restrictions.js";
import {authorizedMcpTasksExchange} from "../capabilities/mcp_tasks_access.js";
import { PROJECT_OPERATIONS } from "../../platform/projects/operations/project_operation_contract.js";
import { platformMcpAppsScopedUrl, readPlatformMcpAppsWorkspace } from "../../platform/mcp/apps/platform_mcp_apps_workspace.js";
import { readPlatformMcpDrawingPreview } from "../../platform/mcp/apps/platform_mcp_apps_drawing.js";
import {hasMcpAccountRequest,rememberMcpOAuthResultScope} from '../mcp_oauth_access.js';
import {isCoreMcpTool} from '../../platform/mcp/platform_mcp_catalog_priority.js';
import {createMcpAccountScopeContext} from './mcp_account_scope.js';
import {mcpOperationFailure} from './mcp_operation_failure.js';
import {mcpCadDeliveryAccess} from "./mcp_cad_delivery.js";
import type {FileUploadStore} from "../../platform/projects/file-operations/file_upload_store.js";

export interface McpRouteContext extends OperationApplicationRouteContext {
  mcp: PlatformMcpService;
  logic?: PlatformLogicService;
  objects?: PlatformObjectService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  tools?: PlatformToolService;
  savedCadUploads?: FileUploadStore;
  mcpTasks?: import("../../platform/mcp/tasks/platform_mcp_tasks_service.js").PlatformMcpTasksService;
}

/** Both transports derive authority from the same verified HTTP request. */
export async function createAuthorizedMcpProtocolContext(request: IncomingMessage, url: URL, context: McpRouteContext): Promise<PlatformMcpProtocolContext> {
  const session = await requireRouteSessionUser(request, context.auth);
  const filters = projectContextFiltersFromUrl(url);
  if (filters.projectId) await requireRouteProjectAccess(request, { auth: context.auth, projects: context.projects,
    scope: filters, mode: "read", area: "mcp protocol" });
  await applicationOperationCatalog(request, url, context);
  const scope = url.searchParams.get("scope")?.trim();
  const includeRuntimeTools = url.searchParams.get("includeRuntimeTools") === "true";
  if (requestHasApplicationToken(request) && (scope === "all" || includeRuntimeTools)) throw new HttpRouteError("Application SDKs require explicit business operation scope", 403);
  if (scope === "all") await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "platform admin permission is required for full MCP protocol scope");
  if (includeRuntimeTools) await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "platform admin permission is required for internal MCP runtime tools");
  const objectAccess = await routeObjectReadAccessRequest(request, url, context);
  const surfaceOptions: NonNullable<PlatformMcpProtocolContext["surfaceOptions"]> = { ...filters, ...routeSessionTenantScope(session),
    ...(scope === "all" || scope === "global" || scope === "project" ? { scope } : {}), includeRuntimeTools, objectAccess };
  const protocol:PlatformMcpProtocolContext={
    capabilityDiscovery: true,
    ...(hasMcpAccountRequest(request) && scope !== "all" && !includeRuntimeTools ? { focusedToolCatalog: true } : {}),
    ...(context.projects && context.tools?.operations?.describe(PROJECT_OPERATIONS.catalog) ? { apps: {
      read: (input, signal) => readPlatformMcpAppsWorkspace(input,
        selected => createAuthorizedMcpProtocolContext(request, platformMcpAppsScopedUrl(url, selected), context), filters, signal),
      previewDrawing: async (input, signal) => {
        const scoped = await createAuthorizedMcpProtocolContext(request, platformMcpAppsScopedUrl(url, input), context);
        return readPlatformMcpDrawingPreview(input, input.drawingPreview, (name, args) =>
          callPlatformMcpTool({...scoped, signal}, {name, arguments: args}));
      }
    } } : {}),
    mcp: { toolSurface: async (options) => {
      const surface = await context.mcp.toolSurface(options);
      return authorizeMcpToolSurface(request, url, context, options?.coreToolsOnly
        ? { ...surface, tools: surface.tools.filter(isCoreMcpTool) } : surface);
    } },
    toolSurfaceForCall: async (name, signal) => {
      signal?.throwIfAborted();
      const surface = context.mcp.toolSurfaceForCall ? await context.mcp.toolSurfaceForCall(name, surfaceOptions)
        : await context.mcp.toolSurface(surfaceOptions);
      signal?.throwIfAborted();
      const tools = surface.tools.filter(tool => tool.name === name || tool.aliases?.includes(name));
      const authorized = await authorizeMcpToolSurface(request, url, context, {...surface, tools});
      signal?.throwIfAborted();
      return authorized;
    },
    findReadOperationTool: async (operationId, signal) => {
      signal?.throwIfAborted();
      const surface = context.mcp.toolSurfaceForCall ? await context.mcp.toolSurfaceForCall(operationId, surfaceOptions)
        : await context.mcp.toolSurface(surfaceOptions);
      signal?.throwIfAborted();
      // Preserve native metadata and the same authorization chain, without reauthorizing unrelated tools for each panel read.
      const tools = surface.tools.filter(tool => tool.kind === "platform_operation" && tool.source.id === operationId
        && tool.governance.permission === "read" && !tool.governance.destructive);
      const authorized = await authorizeMcpToolSurface(request, url, context, { ...surface, tools });
      signal?.throwIfAborted();
      return authorized.tools[0];
    },
    standardTasks: authorizedMcpTasksExchange(request,url,context),
    logic: context.logic, objects: context.objects, objectAccess,
    principal: objectSetPrincipalFromSession(session),
    actor: { userId: session.user.userId, username: session.user.username, displayName: session.user.displayName, ...routeSessionTenantScope(session) },
    surfaceOptions,
    ...(context.tools?.operations ? { resources: {
      actor: { userId: session.user.userId, ...routeSessionTenantScope(session) }, scope: filters,
      cadDelivery: mcpCadDeliveryAccess(request,url,context,selected=>createAuthorizedMcpProtocolContext(request,selected,context)),
      readResult: (resultId: string, signal?: AbortSignal) => readAuthorizedPlatformToolResult(request, url, { ...context, tools: context.tools! }, resultId, { operationOnly: true, signal, surface: "mcp" }),
      ...(context.tools.getResultArtifact ? { readArtifact: (resultId: string, artifactIndex: number, signal?: AbortSignal) =>
        readAuthorizedPlatformToolArtifact(request, url, { ...context, tools: context.tools! }, resultId, artifactIndex, { operationOnly: true, signal, surface: "mcp" }) } : {})
    } } : {}),
    runOperationTool: context.tools?.operations ? async (tool, input, signal) => {
      try {
        if (!tool.source.operationVersion || !tool.source.registryGeneration) throw new Error("Missing operation identity");
        const definition = context.tools!.operations!.describe(tool.source.id);
        if (!definition || !isReadOnlyPlatformOperation(definition) && !isSupportedPlatformMcpComputeOperation(definition) && !isSupportedPlatformMcpLifecycleOperation(definition) && !isSupportedPlatformGovernedOperation(definition) && !isSupportedPlatformNativeCommand(definition)) {
          throw new HttpRouteError("Operation is not available through this MCP connection", 403);
        }
        const result=await runAuthorizedPlatformTool(request, url, { tools: context.tools!, projects: context.projects, auth: context.auth, developerApplications: context.developerApplications },
          tool.source.id, input, { readOnly: isReadOnlyPlatformOperation(definition), signal, operation: { surface: "mcp", expected: {
            version: tool.source.operationVersion, generation: tool.source.registryGeneration
          } } });
        await rememberMcpOAuthResultScope(request,filters,result);
        return result;
      } catch (error) { return mcpOperationFailure(error); }
    } : undefined,
    runRuntimeTool: context.tools && includeRuntimeTools ? async (name, input, signal) => {
      try { return await runAuthorizedPlatformTool(request, url, { tools: context.tools!, projects: context.projects, auth: context.auth },
        name, input, { readOnly: true, signal }); }
      catch (error) { return { ok: false, compact: true, error: routeErrorBody(error).error }; }
    } : undefined
  };
  return hasMcpAccountRequest(request)&&!filters.projectId
    ? createMcpAccountScopeContext(request,url,context,protocol,selected=>createAuthorizedMcpProtocolContext(request,selected,context)) : protocol;
}

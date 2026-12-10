import {isNativeProjectCommand} from "./projects/project_command_lifecycle_access.js";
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
import { logProjectFileStorageQuotaDenied } from "../http/platform_http_observability.js";
import { PROJECT_FILE_STORAGE_QUOTA_EXCEEDED } from "#shared/projects";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { requestIdSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformMemoryService, PlatformToolService } from "../core/runtime/platform_runtime_services.js";
import {authorizeStoredMemoryToolResult} from "../memory/retrieval/memory_tool_result_authority.js";
import type { PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "#shared/objects";
import { isDeepStrictEqual } from "node:util";
import { intersectPlatformPrincipal } from "../platform/identity/access/platform_principal_authority.js";
import type { PlatformOperationInvocation } from "../platform/operations/platform_operation_registry.js";
import { authorizeOperationToolResult } from "../platform/operations/platform_operation_tool_adapter.js";
import { validateOperationSchema } from "../platform/operations/platform_operation_schema_validation.js";
import { rejectApplicationTokenForUnsupportedRoute, requestHasApplicationToken } from "./applications/application_restrictions.js";
import { hasMcpOAuthRequest, authorizeMcpOAuthOperation, refreshMcpOAuthNativeCadOperationCredential,authorizeMcpOAuthStoredResult } from "./mcp_oauth_access.js";
import { isNativeCadCredentialRefreshOperation } from "../platform/mcp/oauth/platform_mcp_oauth_native_cad.js";
import { createPlatformOperationFinalizers } from "../platform/operations/platform_operation_finalizers.js";
import { bindVerifiedPlatformObjectAccess } from "../platform/identity/access/platform_verified_object_access.js";
import { createRouteAipModelAccess } from "../http/route_aip_model_access.js";
import {bindToolRouteModelAccess} from "./capabilities/tool_model_access.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import {
  projectContextFiltersFromUrl,
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./access/route_project_access.js";
import {requireDrawingDocumentResultSourceAccess} from "./capabilities/drawing_document_result_access.js";
import {requireOptionalToolResultSourceAccess} from "./capabilities/optional_tool_result_access.js";
import {requireReadonlyTaskResultSourceAccess} from "./capabilities/readonly_task_result_access.js";
import {requireDrawingGeoreferenceResultSourceAccess} from "./capabilities/drawing_georeference_result_access.js";
import type {PlatformAgentStudioService} from "../platform/agents/platform_agent_contract.js";
import type {FreeApplicationTaskService} from "../platform/applications/tasks/free_application_task_service.js";
import {publicFreeApplicationTaskResult} from "../platform/applications/tasks/free_application_task_result_projection.js";
import {canonicalApplicationJson} from "../platform/applications/runtime/free_application_json.js";
import {freeApplicationTaskInvocation} from "./free-applications/free_application_task_invocation.js";
import { applicationOperationCatalog, authorizeOperationApplicationCatalogEntry, requireOperationApplicationAccess, reauthorizeOperationApplicationBinding,
  type OperationApplicationRouteContext } from "./applications/platform_operation_application_access.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  requireRouteUser,
  refreshRouteSession,
  routeSessionTenantScope
} from "./route_auth.js";
import {
  routeObjectSetAccessRequest,
  routeObjectSetPrincipal
} from "./access/route_object_set_principal.js";

export interface ToolRouteContext extends OperationApplicationRouteContext {
  tools: PlatformToolService;
  projects?: PlatformProjectService;
  memory?: PlatformMemoryService;
  auth?: PlatformAuthService;
  agents?: Pick<PlatformAgentStudioService,"getPublishedApp">;
  applicationTasks?: Pick<FreeApplicationTaskService,"authorizeStoredResult">;
  applicationResults?: (request: IncomingMessage, record: ToolResultRecord) => Promise<unknown>;
}

const toolRunRequestSchema: z.ZodType<ToolRunRequest> = requestStrictObject({
  name: requestIdSchema,
  input: z.json().optional()
});

function requiresScopedToolResult(record: ToolResultRecord): boolean {
  return Boolean(record.projectId);
}

function isTenantOperationResult(context: ToolRouteContext, record: ToolResultRecord): boolean {
  return (record.result as { kind?: string } | null)?.kind === "platform_operation_result"
    && context.tools.operations?.describe(record.tool.name)?.scope === "tenant";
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
  if (!filters.projectId || (record.resourceId && !filters.resourceId) || (record.resourceType && !filters.resourceType)) {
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
  return bindVerifiedPlatformObjectAccess({
    ...(input as Record<string, unknown>),
    actor
  }, objectAccess);
}

async function requireToolProjectAccess(
  request: IncomingMessage,
  context: ToolRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode,
  projectCommand?: Readonly<import("#shared/platform-operations").PlatformOperationDefinition>
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "tool", projectCommand
  });
}

/** Shared by HTTP tools and MCP so both use the same project, identity and result-storage checks. */
export async function runAuthorizedPlatformTool(
  request: IncomingMessage,
  url: URL,
  context: ToolRouteContext,
  name: string,
  inputValue: unknown,
  options: { readOnly?: boolean; signal?: AbortSignal; operation?: Omit<PlatformOperationInvocation, "signal"> } = {}
): Promise<ToolRunResponse> {
  options.signal?.throwIfAborted();
  const filters = projectContextFiltersFromUrl(url);
  const session = await requireRouteSessionUser(request, context.auth);
  const operation = context.tools.operations?.describe(name);
  if (requestHasApplicationToken(request) && !operation) {
    throw new HttpRouteError("Application SDKs require an explicitly registered operation grant", 403);
  }
  if (operation) {
    if (!validateOperationSchema(operation.inputSchema, inputValue ?? {}).valid) {
      throw new HttpRouteError("Invalid operation arguments", 400);
    }
  }
  let actor: string | undefined;
  let resultScope = { ...filters, ...routeSessionTenantScope(session) };
  if (hasProjectContextFilters(filters)) {
    const access = await requireToolProjectAccess(request, context, filters, operation ? operation.projectAccess ?? "read" : "write",operation ?? undefined);
    actor = access.actor;
    resultScope = { ...resultScope, organizationId: access.organizationId, spaceId: access.spaceId };
  } else {
    actor = operation?.scope === "tenant" ? session.user.userId : await requireUnscopedToolRunAccess(request, context.auth);
  }
  if (options.readOnly && context.tools.describe(name)?.permission !== "read") {
    throw new HttpRouteError("MCP runtime execution requires a registered read-only tool", 403);
  }
  const input = inputValue as Record<string, unknown> | undefined;
  const inputProjectId = input?.projectId ?? (input?.projectBinding as Record<string, unknown> | undefined)?.projectId;
  if (typeof inputProjectId === "string" && inputProjectId.trim() && inputProjectId !== filters.projectId) {
    throw new HttpRouteError("tool input projectId must match route scope", 403);
  }
  const principal = await routeObjectSetPrincipal(request, url, context);
  const objectAccess = await routeObjectSetAccessRequest(request, url, operation && operation.projectAccess !== "write" ? "read" : "use", context, principal);
  const sdkBinding = operation ? await requireOperationApplicationAccess(request, url, context, name, inputValue) : null;
  const oauthIdentity = hasMcpOAuthRequest(request) ? context.tools.operations?.list(objectAccess, "mcp").find(entry => entry.definition.apiName === name)?.identity : undefined;
  if (hasMcpOAuthRequest(request)) {
    if (!oauthIdentity || options.operation?.surface !== "mcp") throw new HttpRouteError("OAuth requires an exact MCP operation grant", 403);
    await authorizeMcpOAuthOperation(request, oauthIdentity, inputValue as Record<string, unknown> ?? {}, url);
  }
  bindToolRouteModelAccess(request, context.auth, session, objectAccess, async refresh => {
    if (sdkBinding) await reauthorizeOperationApplicationBinding(request, url, context, sdkBinding);
    if (oauthIdentity) {
      if (operation && isNativeCadCredentialRefreshOperation(operation))
        return refreshMcpOAuthNativeCadOperationCredential(request, oauthIdentity, inputValue as Record<string, unknown> ?? {}, url, refresh);
      else await authorizeMcpOAuthOperation(request, oauthIdentity, inputValue as Record<string, unknown> ?? {}, url);
    }
  });
  const finalizers = operation && isNativeCadCredentialRefreshOperation(operation)
    && ["platform.cad.modeling.result.revise.v1", "platform.cad.modeling.source.result.revise.v1",
      "platform.cad.modeling.preview.v1", "platform.cad.modeling.from-source.v1",
      "platform.cad.modeling.result.release.v1", "platform.cad.modeling.source.result.release.v1",
      "platform.cad.modeling.live.open.v1", "platform.cad.modeling.source.live.open.v1"].includes(operation.apiName)
    ? createPlatformOperationFinalizers(objectAccess) : undefined;
  try {
    options.signal?.throwIfAborted();
    const response = await context.tools.runAndStore(name, toolInputWithVerifiedActor(inputValue ?? {}, actor, objectAccess), {
      scope: resultScope,
      ...(sdkBinding ? { preserveResultReference: true } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(operation ? { operation: options.operation ?? { surface: "http" as const } } : {})
    });
    if (sdkBinding) await reauthorizeOperationApplicationBinding(request, url, context, sdkBinding);
    if (oauthIdentity) await authorizeMcpOAuthOperation(request, oauthIdentity, inputValue as Record<string, unknown> ?? {}, url);
    if (operation && principal) await reauthorizeOperationCredential(request, url, context, principal);
    options.signal?.throwIfAborted();
    if (response.ok) finalizers?.commit(); else finalizers?.abort();
    if (response.failure?.code === PROJECT_FILE_STORAGE_QUOTA_EXCEEDED && response.failure.limitBytes !== undefined) {
      logProjectFileStorageQuotaDenied(response.failure.limitBytes);
    }
    return response;
  } catch (error) {
    finalizers?.abort(); throw error;
  }
}

async function reauthorizeOperationCredential(request: IncomingMessage, url: URL, context: ToolRouteContext, original: PlatformObjectSetPrincipal): Promise<void> {
  if (!context.auth) throw new HttpRouteError("authentication required", 401);
  await refreshRouteSession(request, context.auth);
  const fresh = await routeObjectSetPrincipal(request, url, context);
  if (!fresh || fresh.id !== original.id || !isDeepStrictEqual(intersectPlatformPrincipal(fresh, original), intersectPlatformPrincipal(original, original)))
    throw new HttpRouteError("Operation credential changed before result delivery", 403);
}

async function operationVisibility(request: IncomingMessage, url: URL, context: ToolRouteContext) {
  const operations = context.tools.operations;
  const all = new Set(operations?.snapshot().definitions.map((definition) => definition.apiName));
  const catalog = await applicationOperationCatalog(request, url, context), restricted = requestHasApplicationToken(request);
  if (!all.size) return { all, visible: new Set<string>(), restricted };
  const filters = projectContextFiltersFromUrl(url);
  if (hasProjectContextFilters(filters)) await requireToolProjectAccess(request, context, filters, "read");
  const access = await routeObjectSetAccessRequest(request, url, "read", context);
  const visible = new Set<string>();
  for (const { definition } of operations!.list(access, "http")) {
    if (catalog) {
      if (!await authorizeOperationApplicationCatalogEntry(request, url, context, definition.apiName, catalog)) continue;
    }
    if (definition.projectAccess === "write") {
      try { await requireToolProjectAccess(request, context, filters, "write",definition); }
      catch (error) { if ([403, 404, 410].includes(routeErrorStatus(error))) continue; throw error; }
    }
    try { await operations!.authorizeScope(definition.apiName, { ...access, ...(definition.projectAccess === "write" ? { mode: "use" as const } : {}) }, "http"); }
    catch (error) { if ([403, 404, 410].includes(routeErrorStatus(error))) continue; throw error; }
    visible.add(definition.apiName);
  }
  if (catalog) await applicationOperationCatalog(request, url, context);
  return { all, visible, restricted };
}

async function requireOperationResultAccess(request: IncomingMessage, url: URL, context: ToolRouteContext, record: ToolResultRecord,
  options: {surface?: "http" | "mcp"; signal?: AbortSignal} = {}) {
  if ((record.result as { kind?: string } | null)?.kind !== "platform_operation_result") {
    rejectApplicationTokenForUnsupportedRoute(request, "Application SDK result access requires an explicitly registered operation");
    return;
  }
  const original = record.input && typeof record.input === "object" && !Array.isArray(record.input) ? record.input as Record<string, unknown> : {};
  const { actor: _actor, ...input } = original;
  if (record.tool.name === "platform.files.upload.chunk.v1") delete input.nativeUploadReceiptInputSha256;
  await authorizeMcpOAuthOperation(request, (record.result as import("#shared/platform-operations").PlatformOperationResult).operation, input, url);
  const sdkBinding = await requireOperationApplicationAccess(request, url, context, record.tool.name, input,
    { identity: (record.result as import("#shared/platform-operations").PlatformOperationResult).operation });
  const resultDefinition = context.tools.operations?.describe(record.tool.name);
  const write = resultDefinition?.projectAccess === "write" && !isNativeProjectCommand(resultDefinition);
  if (write) await requireToolProjectAccess(request, context, projectContextFiltersFromUrl(url), "write");
  const access = await routeObjectSetAccessRequest(request, url, write ? "use" : "read", context);
  bindToolRouteModelAccess(request, context.auth, await requireRouteSessionUser(request, context.auth), access, async refresh => {
    const identity = (record.result as import("#shared/platform-operations").PlatformOperationResult).operation;
    let refreshed;
    if (hasMcpOAuthRequest(request) && resultDefinition && isNativeCadCredentialRefreshOperation(resultDefinition))
      refreshed = await refreshMcpOAuthNativeCadOperationCredential(request, identity, input, url, refresh);
    else await authorizeMcpOAuthOperation(request, identity, input, url);
    if (sdkBinding) await reauthorizeOperationApplicationBinding(request, url, context, sdkBinding);
    return refreshed;
  });
  await authorizeOperationToolResult(context.tools.operations, record, access, {surface: options.surface ?? "http", signal: options.signal});
  await authorizeMcpOAuthOperation(request, (record.result as import("#shared/platform-operations").PlatformOperationResult).operation, input, url);
  if (sdkBinding) await reauthorizeOperationApplicationBinding(request, url, context, sdkBinding);
  if (access.principal) await reauthorizeOperationCredential(request, url, context, access.principal);
}

async function requireApplicationTaskResultAccess(request: IncomingMessage, context: ToolRouteContext, record: ToolResultRecord, legacyDomainAuthorized: boolean,
  surface: "http" | "mcp" = "http"): Promise<unknown> {
  const input = record.input as Record<string, unknown> | undefined;
  if (!input?.taskBinding && input?.applicationBinding === undefined) return undefined;
  rejectApplicationTokenForUnsupportedRoute(request, "Application task SDK publication authorization is unavailable");
  const session = await requireRouteSessionUser(request, context.auth);
  if (session.principal?.source === "function_runtime") throw new HttpRouteError("Application task results require a primary platform identity", 403);
  if (!input?.taskBinding) {
    if (context.applicationResults) return context.applicationResults(request, record);
    // A legacy App binding cannot substitute for a receipt-bound task or an independently authorized domain result.
    if (!legacyDomainAuthorized) throw new HttpRouteError("Open this result through its application's authorized result endpoint", 404);
    return publicFreeApplicationTaskResult(record.result, record.resultId);
  }
  if (!context.applicationTasks) throw new HttpRouteError("Application task result authorization is unavailable", 503);
  const task = input.taskBinding as { jobId?: unknown; stepId?: unknown }, application = input.applicationBinding as { resourceId?: unknown } | undefined;
  const valid = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 256;
  if (!record.projectId || input.actor !== session.user.userId || !valid(application?.resourceId) || !valid(task.jobId) || !valid(task.stepId)) {
    throw new HttpRouteError("Application task result is not available to this caller", 404);
  }
  const scope = {...routeSessionTenantScope(session), actor: session.user.userId, projectId: record.projectId, applicationResourceId: application.resourceId};
  const invocation = await freeApplicationTaskInvocation(request, context, scope, "readResult", surface);
  return context.applicationTasks.authorizeStoredResult(scope, task.jobId, task.stepId, record.resultId, record.sha256, invocation);
}

/** Read policy shared with MCP resources; result identifiers never grant access. */
export async function readAuthorizedPlatformToolResult(request: IncomingMessage, url: URL, context: ToolRouteContext, resultId: string,
  options: { operationOnly?: boolean; signal?: AbortSignal; forArtifact?: boolean; surface?: "http" | "mcp" } = {}): Promise<ToolResultResponse> {
  options.signal?.throwIfAborted();
  const filters = projectContextFiltersFromUrl(url), session = await requireRouteSessionUser(request, context.auth);
  let resultScope = { ...filters, ...routeSessionTenantScope(session) };
  if (hasProjectContextFilters(filters)) {
    const access = await requireToolProjectAccess(request, context, filters, "read");
    resultScope = { ...resultScope, organizationId: access.organizationId, spaceId: access.spaceId };
  }
  const record = await context.tools.getResult(resultId, resultScope);
  if (!record) throw new HttpRouteError("tool result not found", 404);
  await authorizeMcpOAuthStoredResult(request,resultId,record.sha256,filters,record.result);
  assertToolResultScope(record, filters);
  if (options.operationOnly && ((record.result as { kind?: string } | null)?.kind !== "platform_operation_result"
    || !context.tools.operations?.describe(record.tool.name)?.surfaces.includes("mcp"))) throw new HttpRouteError("MCP operation result not found", 404);
  if (!requiresScopedToolResult(record) && !isTenantOperationResult(context, record)) await requireUnscopedToolResultAccess(request, context.auth);
  await requireOperationResultAccess(request, url, context, record, options);
  const legacyDomainAuthorized = await requireReadonlyTaskResultSourceAccess(request, context, record);
  const taskValue = await requireApplicationTaskResultAccess(request, context, record, legacyDomainAuthorized, options.surface);
  await requireDrawingDocumentResultSourceAccess(request, context, record);
  await requireOptionalToolResultSourceAccess(request, context, record);
  await requireDrawingGeoreferenceResultSourceAccess(request, context, record);
  await authorizeStoredMemoryToolResult(context.memory, record.tool.name, record.result, record.input,
    context.auth ? createRouteAipModelAccess(request, context.auth, session) : undefined, options.signal);
  const applicationBound = Boolean((record.input as { taskBinding?: unknown } | undefined)?.taskBinding)
    || (record.input as { applicationBinding?: unknown } | undefined)?.applicationBinding !== undefined;
  if (applicationBound && !options.forArtifact && canonicalApplicationJson(record.result) !== canonicalApplicationJson(taskValue)) {
    throw new HttpRouteError("Open this result through its application's task result endpoint", 403);
  }
  options.signal?.throwIfAborted();
  return { record: applicationBound ? { ...record, input: publicFreeApplicationTaskResult(record.input, record.resultId),
    toolCall: { ...record.toolCall, input: publicFreeApplicationTaskResult(record.toolCall.input, record.resultId) } } : record };
}

/** Binary delivery rechecks the same native result authority after blob storage returns. */
export async function readAuthorizedPlatformToolArtifact(request: IncomingMessage, url: URL, context: ToolRouteContext, resultId: string, artifactIndex: number,
  options: { operationOnly?: boolean; signal?: AbortSignal; surface?: "http" | "mcp" } = {}) {
  if (!Number.isInteger(artifactIndex) || artifactIndex < 0 || artifactIndex > 1000) throw new HttpRouteError("invalid tool result artifact index", 400);
  const before = await readAuthorizedPlatformToolResult(request, url, context, resultId, { ...options, forArtifact: true });
  const session = await requireRouteSessionUser(request, context.auth);
  const artifact = await context.tools.getResultArtifact?.(resultId, artifactIndex, { ...projectContextFiltersFromUrl(url), ...routeSessionTenantScope(session) });
  if (!artifact) throw new HttpRouteError("tool result artifact not found", 404);
  const after = await readAuthorizedPlatformToolResult(request, url, context, resultId, { ...options, forArtifact: true });
  if (before.record.sha256 !== after.record.sha256) throw new HttpRouteError("tool result changed before artifact delivery", 409);
  return artifact;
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
    const visibility = await operationVisibility(request, url, context);
    const body: ToolboxListResponse = { toolboxes: tools.listToolboxes().flatMap((toolbox) => {
      if (!visibility.restricted && (!visibility.all.size || !toolbox.toolNames?.some((name) => visibility.all.has(name)))) return [toolbox];
      const toolNames = (toolbox.toolNames ?? []).filter((name) => !visibility.restricted && !visibility.all.has(name) || visibility.visible.has(name));
      return toolNames.length ? [{ ...toolbox, toolNames, toolCount: toolNames.length }] : [];
    }) };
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
    const visibility = await operationVisibility(request, url, context);
    const visible = toolboxTools.tools.filter((tool) => !visibility.restricted && !visibility.all.has(tool.name) || visibility.visible.has(tool.name));
    const body: ToolboxToolsResponse = { ...toolboxTools, tools: visible,
      ...(toolboxTools.toolbox ? { toolbox: { ...toolboxTools.toolbox, toolCount: visible.length, toolNames: visible.map((tool) => tool.name) } } : {}) };
    sendJson(response, body);
    return true;
  }

  const toolDetailRoute = matchRoutePath(url, "/api/tools/:toolName");
  if (request.method === "GET" && toolDetailRoute) {
    await requireRouteUser(request, context.auth);
    const { toolName } = toolDetailRoute;
    const tool = tools.describe(toolName);
    const visibility = await operationVisibility(request, url, context);
    if (!tool || ((visibility.restricted || visibility.all.has(toolName)) && !visibility.visible.has(toolName))) {
      sendJson(response, { error: "unknown tool" }, 404);
      return true;
    }
    const body: ToolDescriptorResponse = { tool };
    sendJson(response, body);
    return true;
  }

  const toolResultArtifactRoute = matchRoutePath(url, "/api/tool-results/:resultId/artifacts/:artifactIndex");
  if (request.method === "GET" && toolResultArtifactRoute) {
    response.setHeader("cache-control","private, no-store");
    const { resultId, artifactIndex: artifactIndexText } = toolResultArtifactRoute;
    const artifactIndex = Number(artifactIndexText);
    try {
      const artifact = await readAuthorizedPlatformToolArtifact(request, url, context, resultId, artifactIndex);
      response.statusCode = 200;
      response.setHeader("content-type", artifact.mediaType);
      response.setHeader("content-length", String(artifact.sizeBytes));
      response.setHeader("x-content-sha256", artifact.sha256);
      response.setHeader("cache-control", "private, no-store");
      response.end(artifact.content);
    } catch (error) {
      sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    }
    return true;
  }

  const toolResultRoute = matchRoutePath(url, "/api/tool-results/:resultId");
  if (request.method === "GET" && toolResultRoute) {
    response.setHeader("cache-control","private, no-store");
    const { resultId } = toolResultRoute;
    try {
      const body = await readAuthorizedPlatformToolResult(request, url, context, resultId);
      sendJson(response, body);
    } catch (error) {
      sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/tools/run") {
    const disconnected = new AbortController();
    const onDisconnect = () => { if (!response.writableEnded) disconnected.abort(); };
    response.once("close", onDisconnect);
    try {
      const body = await readJsonBodyWithSchema(request, toolRunRequestSchema);
      if (!body.name) {
        const payload: ToolRunResponse = { ok: false, compact: true, error: "name is required" };
        sendJson(response, payload, 400);
        return true;
      }
      try {
        const payload = await runAuthorizedPlatformTool(request, url, context, body.name, body.input, { signal: disconnected.signal });
        disconnected.signal.throwIfAborted();
        sendJson(response, payload, payload.failure?.status ?? 200);
      } catch (error) {
        if (response.destroyed || response.writableEnded) return true;
        const status = routeErrorStatus(error);
        const payload: ToolRunResponse = {
          ok: false,
          compact: true,
          error: routeErrorBody(error).error
        };
        sendJson(response, payload, status);
      }
    } finally { response.off("close", onDisconnect); }
    return true;
  }

  return false;
}

import type { FunctionModelAuthorityService } from "../platform/model-resources/platform_function_model_authority.js";
import { resolveFunctionRuntimeModelPublication, authorizeFunctionRuntimeModelPublication, refreshFunctionRuntimeModelToken } from "./logic/logic_function_model_runtime_authority.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  LogicFunctionDefinition,
  LogicFunctionId,
  LogicFunctionMonitoringResponse,
  LogicFunctionMonitorResponse,
  LogicFunctionMonitorsResponse,
  LogicFunctionMonitorUpsertRequest,
  LogicFunctionAlertSubscriptionResponse,
  LogicFunctionAlertSubscriptionUpsertRequest,
  LogicFunctionPreviewRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionPublicationSurfacesUpdateRequest,
  LogicFunctionResponse,
  LogicFunctionRuntimeConfigurationUpdateRequest,
  LogicFunctionVersionsResponse,
  LogicPublicationSurface,
  LogicRegistryResponse
} from "#shared/logic";
import { isLogicPublicationSurface } from "#shared/logic";
import type { PlatformSecretActor } from "#shared/secrets";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectFilterExpression,
  PlatformObjectTraversalDirection
} from "#shared/objects";
import { validatePlatformObjectFilterExpression } from "#shared/objects";
import { sendJson } from "../http/http.js";
import { readJsonBodyWithSchema, routeErrorBody } from "../http/route_helpers.js";
import { requestIdSchema, requestStrictObject, requestStringListSchema, requestTextSchema } from "../http/request_schema.js";
import { LogicServiceError } from "../platform/logic/platform_logic.js";
import { assertOntologyQueryDefinition } from "../platform/logic/functions/platform_logic_function_model.js";
import { issueLogicProjectExecutionRuntimeAuthority } from "../platform/logic/access/platform_logic_project_execution_credential.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../platform/projects/access/project_context_filtering.js";
import type {
  PlatformCodeService,
  PlatformLogicService,
  PlatformObjectService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import {
  PLATFORM_PERMISSION_LOGIC_MANAGE,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  requireRouteUser,
  routeSessionTenantScope
} from "./route_auth.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "./access/route_project_access.js";
import {
  rejectApplicationTokenForUnsupportedRoute,
  requestHasApplicationToken
} from "./applications/application_restrictions.js";
import {
  routeLogicBranchContext,
  routeLogicRuntimeConfiguration,
  type RouteLogicBranchContext
} from "./logic/logic_function_route_model.js";
import {
  logicFunctionVisibleInScope,
  requireLogicFunctionInRequestedProject
} from "./logic/logic_function_project_access.js";
import { handleLogicQueryGatewayRoutes } from "./logic/logic_query_gateway_routes.js";
import { handleLogicFunctionManagementRoutes } from "./logic/logic_function_management_routes.js";
import { handleLogicRunHistoryRoutes } from "./logic/logic_run_history_routes.js";
import { handleLogicDraftRoutes } from "./logic/logic_draft_routes.js";
import {
  objectSetPrincipalFromSession,
  routeObjectSetAccessRequest
} from "./access/route_object_set_principal.js";

interface LogicRouteContext {
  functionModelAuthority?: FunctionModelAuthorityService;
  logic: PlatformLogicService;
  code?: PlatformCodeService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
}

type LogicActorRoutedBody = {
  actor?: string;
  credentialActor?: PlatformSecretActor;
  organizationId?: string;
  spaceId?: string;
};

type FunctionRuntimeBrokerBody = {
  functionId: string;
  buildId: string;
  artifactSha256: string;
  kind: "webhook" | "sourceHttp" | "model" | "objectAggregate" | "objectQuery" | "objectTraverse";
  webhookId?: string;
  sourceId?: string;
  modelId?: string;
  operation?: "chat.completions.create" | "embeddings.create";
  input?: Record<string, unknown>;
  request?: Record<string, unknown>;
  objectTypeId?: string;
  objectId?: string;
  linkTypeId?: string;
  direction?: PlatformObjectTraversalDirection;
  limit?: number;
  aggregation?: Omit<PlatformObjectAggregationRequest, "objectTypeId">;
};

const functionModelRefreshBodySchema = requestStrictObject({});
const functionRuntimeBrokerBodySchema = requestStrictObject({
  functionId: requestIdSchema,
  buildId: requestIdSchema,
  artifactSha256: z.string().trim().regex(/^(?:sha256:)?[a-f0-9]{64}$/i),
  kind: z.enum(["webhook", "sourceHttp", "model", "objectAggregate", "objectQuery", "objectTraverse"]),
  webhookId: requestIdSchema.optional(),
  sourceId: requestIdSchema.optional(),
  modelId: requestIdSchema.optional(),
  operation: z.enum(["chat.completions.create", "embeddings.create"]).optional(),
  input: z.record(z.string(), z.json()).optional(),
  request: z.record(z.string(), z.json()).optional(),
  objectTypeId: requestIdSchema.optional(),
  objectId: requestIdSchema.optional(),
  linkTypeId: requestIdSchema.optional(),
  direction: z.enum(["outgoing", "incoming"]).optional(),
  limit: z.number().int().positive().max(100).optional(),
  aggregation: z.record(z.string(), z.json()).optional()
});

const logicPreviewSecretActorSchema = requestStrictObject({
  userId: requestIdSchema.optional(),
  username: requestIdSchema.optional(),
  displayName: requestTextSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  teamId: requestIdSchema.optional(),
  teamIds: requestStringListSchema.optional()
});

const logicFunctionPreviewRequestSchema = requestStrictObject({
  functionId: requestIdSchema.optional(),
  version: requestTextSchema.optional(),
  branchName: requestIdSchema.optional(),
  versionTarget: requestTextSchema.optional(),
  function: z.record(z.string(), z.json()).optional(),
  input: z.record(z.string(), z.json()),
  mode: z.enum(["read_only", "proposal", "auto_execute"]).optional(),
  actor: requestIdSchema.optional(),
  credentialActor: logicPreviewSecretActorSchema.optional(),
  dryRun: z.boolean().optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
});

function routeErrorStatus(error: unknown): number {
  if (error instanceof LogicServiceError) {
    return error.status;
  }
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}

function logicFunctionNotFoundMessage(url: URL): string {
  return projectContextFiltersFromUrl(url).projectId
    ? "logic function not found in requested project scope"
    : "logic function not found";
}

function routeLogicPublicationSurfaces(value: unknown): LogicPublicationSurface[] {
  if (!Array.isArray(value)) {
    throw new LogicServiceError("logic function publication surfaces must be an array", 400);
  }
  const surfaces: LogicPublicationSurface[] = [];
  const seen = new Set<LogicPublicationSurface>();
  for (const item of value) {
    if (typeof item !== "string" || !isLogicPublicationSurface(item)) {
      throw new LogicServiceError(`unsupported logic function publication surface: ${String(item)}`, 400);
    }
    if (!seen.has(item)) {
      seen.add(item);
      surfaces.push(item);
    }
  }
  if (!surfaces.length) {
    throw new LogicServiceError("logic function publication surfaces cannot be empty", 400);
  }
  return surfaces;
}

function logicMonitoringWindow(url: URL, now = new Date()): { from: string; to: string } {
  const to = url.searchParams.get("to") ? new Date(url.searchParams.get("to")!) : now;
  const from = url.searchParams.get("from")
    ? new Date(url.searchParams.get("from")!)
    : new Date(to.getTime() - 24 * 60 * 60 * 1000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
    throw new LogicServiceError("logic function monitoring from/to must be ISO timestamps", 400);
  }
  if (from.getTime() > to.getTime()) {
    throw new LogicServiceError("logic function monitoring from must not be after to", 400);
  }
  if (to.getTime() - from.getTime() > 31 * 24 * 60 * 60 * 1000) {
    throw new LogicServiceError("logic function monitoring window cannot exceed 31 days", 400);
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

async function logicRouteActor(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<Awaited<ReturnType<typeof requireRouteSessionUser>>> {
  return requireRouteSessionUser(request, auth);
}

function secretActorFromAuthUser(
  user: PlatformAuthUser,
  tenant: { organizationId: string; spaceId: string }
): PlatformSecretActor {
  const teamIds = Array.from(new Set(user.groups.filter((group) => group.trim())));
  return {
    userId: user.userId,
    username: user.username,
    displayName: user.displayName,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    ...(teamIds[0] ? { teamId: teamIds[0], teamIds } : {})
  };
}

async function withCurrentLogicActor<T extends LogicActorRoutedBody>(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  body: T
): Promise<T> {
  const session = await logicRouteActor(request, auth);
  const actor = session.user;
  const tenant = routeSessionTenantScope(session);
  const safeBody: T & LogicActorRoutedBody = { ...body };
  delete safeBody.credentialActor;
  delete safeBody.organizationId;
  delete safeBody.spaceId;
  return {
    ...safeBody,
    actor: actor.userId,
    credentialActor: secretActorFromAuthUser(actor, tenant),
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId
  } as T;
}

async function functionPlatformRunOptions(
  request: IncomingMessage,
  context: LogicRouteContext,
  definition: LogicFunctionDefinition,
  url: URL
) {
  const binding = definition.projectBinding;
  if (binding?.projectId && binding.resourceId) {
    await requireLogicProjectAccess(request, context, {
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType
    }, "read");
  }
  const session = await requireRouteSessionUser(request, context.auth);
  const initiatingPrincipal = objectSetPrincipalFromSession(session);
  const projectAuthority = definition.execution.scope === "project_scoped"
    ? await issueLogicProjectExecutionRuntimeAuthority({
        definition,
        projects: context.projects,
        initiatingPrincipal,
        tenant: routeSessionTenantScope(session)
      })
    : undefined;
  const principal = projectAuthority?.principal ?? initiatingPrincipal;
  const objectAccess = projectAuthority?.objectAccess
    ?? await routeObjectSetAccessRequest(request, url, "use", context, principal);
  const artifact = definition.source?.artifact;
  if (definition.runtime?.deployment !== "deployed" || !artifact) {
    return {
      principal,
      modelPrincipal: initiatingPrincipal,
      modelAccess: session.principal?.id === session.user.userId
        ? createRouteAipModelAccess(request, context.auth!, session)
        : undefined,
      objectAccess,
      ...(projectAuthority ? { projectCredential: projectAuthority.projectCredential } : {})
    };
  }
  const sourceBuild = await context.code?.forTenant(routeSessionTenantScope(session)).builds?.getBuild(artifact.buildId);
  const modelPublication = sourceBuild?.artifact?.aliases?.models.length
    ? await resolveFunctionRuntimeModelPublication(context, session, definition)
    : undefined;
  const runId = randomUUID();
  const modelAuthority = modelPublication
    ? await context.functionModelAuthority?.admit({request,session,publication:modelPublication,runId})
    : undefined;
  if (modelPublication && !modelAuthority) throw new LogicServiceError("Durable original model authority admission is unavailable",503);
  const grant = context.auth!.issueFunctionRuntimeToken(session.user, {
    functionId: definition.id,
    runId,
    ...(modelPublication ? { modelPublication } : {}),
    ...(modelAuthority ? {modelAuthority:modelAuthority.reference,notAfter:modelAuthority.expiresAt} : {}),
    tenant: routeSessionTenantScope(session),
    ...(projectAuthority ? {
      projectScope: {
        kind: "project_scope" as const,
        projectId: projectAuthority.projectCredential.projectId,
        principalId: projectAuthority.projectCredential.principalId
      }
    } : {})
  });
  const configuredBaseUrl = process.env.FOUNDRY_FUNCTIONS_PLATFORM_API_BASE_URL?.trim();
  const baseUrl = new URL(configuredBaseUrl || url.origin);
  if (!["http:", "https:"].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
    throw new LogicServiceError("Functions Platform API base URL is invalid", 503);
  }
  if (!configuredBaseUrl && ["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname)) {
    baseUrl.hostname = "host.docker.internal";
  }
  const client = {
    baseUrl: baseUrl.origin,
    accessToken: grant.token
  };
  return {
    principal,
    modelPrincipal: initiatingPrincipal,
      modelAccess: session.principal?.id === session.user.userId
        ? createRouteAipModelAccess(request, context.auth!, session)
        : undefined,
    objectAccess,
    ...(projectAuthority ? { projectCredential: projectAuthority.projectCredential } : {}),
    brokerClient: {
      ...client,
      functionId: definition.id,
      buildId: artifact.buildId,
      artifactSha256: artifact.artifactSha256
    },
    ...(definition.platformSdk ? { platformClient: {
      ...client,
      baseUrl: baseUrl.origin,
      scopes: grant.scopes
    } } : {})
  };
}

async function functionRuntimeProjectAuthority(
  context: LogicRouteContext,
  session: Awaited<ReturnType<typeof requireRouteSessionUser>>,
  functionId: string
) {
  const attributes = session.principal?.attributes;
  if (attributes?.authority !== "project_scope") return undefined;
  const projectId = typeof attributes.projectId === "string" ? attributes.projectId.trim() : "";
  const tenant = routeSessionTenantScope(session);
  const definition = await context.logic.getFunction(functionId, tenant);
  if (
    !projectId
    || !definition
    || definition.execution.scope !== "project_scoped"
    || definition.runtime?.deployment !== "deployed"
    || definition.projectBinding?.projectId !== projectId
  ) {
    throw new LogicServiceError("Function runtime project scope does not match the deployed Function", 403);
  }
  const initiatingPrincipal = await context.auth?.resolveObjectSecurityPrincipal?.(
    session.user.userId,
    tenant
  );
  if (!initiatingPrincipal) {
    throw new LogicServiceError("Function runtime project initiator is disabled or unavailable", 403);
  }
  const authority = await issueLogicProjectExecutionRuntimeAuthority({
    definition,
    projects: context.projects,
    initiatingPrincipal: { ...initiatingPrincipal, source: "verified_session" },
    tenant
  });
  if (authority.principal.id !== session.principal?.id) {
    throw new LogicServiceError("Function runtime project principal does not match current Project authority", 403);
  }
  return authority;
}

function functionRuntimeTokenFunctionId(request: IncomingMessage): string | undefined {
  const authorization = Array.isArray(request.headers.authorization)
    ? request.headers.authorization[0]
    : request.headers.authorization;
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token?.startsWith("fprt1.")) return undefined;
  const payload = token.split(".")[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { functionId?: unknown };
    return typeof claims.functionId === "string" ? claims.functionId : undefined;
  } catch {
    return undefined;
  }
}

/** Called only after primary session authentication verifies the signed grant. */
function functionRuntimeModelExecution(request:IncomingMessage,actor:string,artifactSha256:string,tenant:{organizationId:string;spaceId:string},projectId?:string,authorityExpiresAt?:string){
  const header=Array.isArray(request.headers.authorization)?request.headers.authorization[0]:request.headers.authorization;
  const token=header?.match(/^Bearer\s+(.+)$/iu)?.[1];
  try{
    if(!token?.startsWith("fprt1."))throw new Error();
    const claims=JSON.parse(Buffer.from(token.split(".")[1]!,"base64url").toString("utf8"));
    const deadline=claims.executionNotAfter??claims.exp;
    if(typeof claims.functionId!=="string"||!claims.functionId.trim()||typeof claims.runId!=="string"||!claims.runId.trim()||!Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(deadline)||deadline<claims.exp||claims.sub!==actor||claims.org!==tenant.organizationId||claims.space!==tenant.spaceId)throw new Error();
    const expiry=Math.min(deadline*1000,authorityExpiresAt===undefined?Infinity:Date.parse(authorityExpiresAt));if(!Number.isFinite(expiry))throw new Error();
    return {...tenant,functionId:claims.functionId,runId:claims.runId,actor,artifactSha256,expiresAt:new Date(expiry).toISOString(),...(projectId?{projectId}:{}),...(claims.modelExecution?{parentExecution:claims.modelExecution}:{})};
  }catch{throw new LogicServiceError("A verified Function model execution grant is required",403);}
}

function functionRuntimeBrokerRequest(body: FunctionRuntimeBrokerBody) {
  if (
    !body
    || typeof body !== "object"
    || typeof body.functionId !== "string"
    || typeof body.buildId !== "string"
    || typeof body.artifactSha256 !== "string"
  ) {
    throw new LogicServiceError("Function runtime broker identity is invalid", 400);
  }
  if (
    body.kind === "webhook"
    && typeof body.webhookId === "string"
    && body.input
    && typeof body.input === "object"
    && !Array.isArray(body.input)
  ) {
    return { kind: body.kind, webhookId: body.webhookId, input: body.input } as const;
  }
  if (
    body.kind === "sourceHttp"
    && typeof body.sourceId === "string"
    && body.request
    && typeof body.request === "object"
    && !Array.isArray(body.request)
    && typeof body.request.url === "string"
  ) {
    return {
      kind: body.kind,
      sourceId: body.sourceId,
      request: body.request as {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: unknown;
      }
    } as const;
  }
  if (
    body.kind === "model"
    && typeof body.modelId === "string"
    && (body.operation === "chat.completions.create" || body.operation === "embeddings.create")
    && body.request
    && typeof body.request === "object"
    && !Array.isArray(body.request)
  ) {
    return {
      kind: body.kind,
      modelId: body.modelId,
      operation: body.operation,
      request: body.request
    } as const;
  }
  throw new LogicServiceError("Function runtime broker request is invalid", 400);
}

function validatedFunctionObjectAggregation(
  value: Omit<PlatformObjectAggregationRequest, "objectTypeId">,
  imported: { properties: Array<{ id: string; type: string }> }
): Omit<PlatformObjectAggregationRequest, "objectTypeId"> {
  const propertyIds = new Set(imported.properties.map((property) => property.id));
  const grouping = (candidate: unknown, name: string) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new LogicServiceError(`Function Object aggregation ${name} is invalid`, 400);
    }
    const item = candidate as Record<string, unknown>;
    if (typeof item.propertyId !== "string" || !propertyIds.has(item.propertyId)) {
      throw new LogicServiceError(`Function Object aggregation ${name} property is not imported`, 403);
    }
    if (
      item.kind === "values"
      && (item.selection === "top" || item.selection === "exact")
    ) {
      return candidate as NonNullable<PlatformObjectAggregationRequest["groupBy"]>;
    }
    if (
      item.kind === "temporal"
      && item.unit === "month"
      && (item.valueType === "date" || item.valueType === "timestamp")
    ) {
      return candidate as NonNullable<PlatformObjectAggregationRequest["groupBy"]>;
    }
    throw new LogicServiceError(`Function Object aggregation ${name} is unsupported`, 400);
  };
  if (!value.metric || typeof value.metric !== "object" || value.metric.operation !== "sum") {
    throw new LogicServiceError("Function Object aggregation metric is unsupported", 400);
  }
  if (!value.metric.propertyId || !propertyIds.has(value.metric.propertyId)) {
    throw new LogicServiceError("Function Object aggregation metric property is not imported", 403);
  }
  return {
    groupBy: grouping(value.groupBy, "groupBy"),
    ...(value.segmentBy ? { segmentBy: grouping(value.segmentBy, "segmentBy") } : {}),
    metric: {
      operation: "sum",
      propertyId: value.metric.propertyId
    },
    limit: 1000
  };
}

async function requireLogicProjectAccess(
  request: IncomingMessage,
  context: LogicRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "logic"
  });
}

async function handleLogicRoutesInternal(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicRouteContext
): Promise<boolean> {
  const { logic } = context;

  if (requestHasApplicationToken(request) && !(request.method === "POST" && url.pathname === "/api/logic/runs")) {
    rejectApplicationTokenForUnsupportedRoute(request, "application token can only run selected Logic functions");
  }

  if (request.method === "POST" && url.pathname === "/api/logic/runtime-model-token/refresh") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      await readJsonBodyWithSchema(request, functionModelRefreshBodySchema);
      const renewed = await refreshFunctionRuntimeModelToken(request, context, session);
      sendJson(response, {ok:true,...renewed});
    } catch (error) {sendJson(response, routeErrorBody(error), routeErrorStatus(error));}
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/logic/runtime-broker") {
    try {
      const session = await requireRouteSessionUser(request, context.auth);
      if (session.principal?.source !== "function_runtime") {
        throw new LogicServiceError("Function runtime credential is required", 403);
      }
      const body = await readJsonBodyWithSchema(request, functionRuntimeBrokerBodySchema) as unknown as FunctionRuntimeBrokerBody;
      const tokenFunctionId = functionRuntimeTokenFunctionId(request);
      if (!tokenFunctionId || tokenFunctionId !== body.functionId) {
        throw new LogicServiceError("Function runtime credential does not match the deployed Function", 403);
      }
      const projectAuthority = await functionRuntimeProjectAuthority(context, session, body.functionId);
      const builds = context.code?.forTenant(routeSessionTenantScope(session)).builds;
      const broker = builds?.executeFunctionRuntimeBroker;
      if (!builds) throw new LogicServiceError("Function runtime broker is unavailable", 503);
      if (body.kind === "objectQuery") {
        if (
          typeof body.objectTypeId !== "string"
          || !body.request
          || typeof body.request !== "object"
          || Array.isArray(body.request)
        ) {
          throw new LogicServiceError("Function Object query broker request is invalid", 400);
        }
        const build = await builds.getBuild(body.buildId);
        const artifact = build.artifact;
        if (!artifact || artifact.sha256 !== body.artifactSha256) {
          throw new LogicServiceError("Function runtime broker artifact identity does not match the immutable build", 403);
        }
        const importedObjectType = artifact.ontologyImports?.objectTypes.find(
          (item) => item.id === body.objectTypeId
        );
        if (!importedObjectType) {
          throw new LogicServiceError("Function Object query type is not imported by this build", 403);
        }
        const query = validatedFunctionObjectQuery(body.request, importedObjectType);
        if (!context.objects?.query) {
          throw new LogicServiceError("Function Object query broker is unavailable", 503);
        }
        const value = await context.objects.query({
          ...query,
          objectTypeId: body.objectTypeId,
          ...(projectAuthority ? { projectId: projectAuthority.projectCredential.projectId } : {})
        }, projectAuthority?.objectAccess ?? {
          ...routeSessionTenantScope(session),
          mode: "read",
          principal: {
            id: session.principal?.id ?? session.user.userId,
            displayName: session.principal?.displayName ?? session.user.displayName,
            roles: session.principal?.roles ?? session.user.roles,
            groups: session.principal?.groups ?? session.user.groups,
            permissions: session.principal?.permissions ?? session.user.permissions,
            source: "function_runtime"
          }
        }, { maximumResponseRecords: 100 });
        sendJson(response, { ok: true, value });
        return true;
      }
      if (body.kind === "objectTraverse") {
        if (
          typeof body.objectTypeId !== "string"
          || typeof body.objectId !== "string"
          || typeof body.linkTypeId !== "string"
        ) {
          throw new LogicServiceError("Function Object traversal broker request is invalid", 400);
        }
        const build = await builds.getBuild(body.buildId);
        const artifact = build.artifact;
        if (!artifact || artifact.sha256 !== body.artifactSha256) {
          throw new LogicServiceError("Function runtime broker artifact identity does not match the immutable build", 403);
        }
        const importedObjectType = artifact.ontologyImports?.objectTypes.find(
          (item) => item.id === body.objectTypeId
        );
        const importedLinkType = artifact.ontologyImports?.linkTypes.find(
          (item) => item.id === body.linkTypeId
        );
        if (!importedObjectType || !importedLinkType) {
          throw new LogicServiceError("Function Object traversal types are not imported by this build", 403);
        }
        const expectedDirection = importedLinkType.fromObjectTypeId === body.objectTypeId
          ? "outgoing"
          : importedLinkType.toObjectTypeId === body.objectTypeId
            ? "incoming"
            : undefined;
        if (!expectedDirection || (body.direction && body.direction !== expectedDirection)) {
          throw new LogicServiceError("Function Object traversal direction does not match the imported link", 403);
        }
        if (!context.objects?.traverse) {
          throw new LogicServiceError("Function Object traversal broker is unavailable", 503);
        }
        const value = await context.objects.traverse({
          objectTypeId: body.objectTypeId,
          objectId: body.objectId,
          linkTypeId: body.linkTypeId,
          direction: expectedDirection,
          limit: Math.min(body.limit ?? 100, 100),
          ...(projectAuthority ? { projectId: projectAuthority.projectCredential.projectId } : {})
        }, projectAuthority?.objectAccess ?? {
          ...routeSessionTenantScope(session),
          mode: "read",
          principal: {
            id: session.principal?.id ?? session.user.userId,
            displayName: session.principal?.displayName ?? session.user.displayName,
            roles: session.principal?.roles ?? session.user.roles,
            groups: session.principal?.groups ?? session.user.groups,
            permissions: session.principal?.permissions ?? session.user.permissions,
            source: "function_runtime"
          }
        });
        sendJson(response, { ok: true, value });
        return true;
      }
      if (body.kind === "objectAggregate") {
        if (
          typeof body.objectTypeId !== "string"
          || !body.aggregation
          || typeof body.aggregation !== "object"
          || Array.isArray(body.aggregation)
          || !body.aggregation.groupBy
          || !body.aggregation.metric
        ) {
          throw new LogicServiceError("Function Object aggregation broker request is invalid", 400);
        }
        const build = await builds.getBuild(body.buildId);
        const artifact = build.artifact;
        if (!artifact || artifact.sha256 !== body.artifactSha256) {
          throw new LogicServiceError("Function runtime broker artifact identity does not match the immutable build", 403);
        }
        const importedObjectType = artifact.ontologyImports?.objectTypes.find((item) => item.id === body.objectTypeId);
        if (!importedObjectType) {
          throw new LogicServiceError("Function Object aggregation type is not imported by this build", 403);
        }
        if (!context.objects?.aggregate) {
          throw new LogicServiceError("Function Object aggregation broker is unavailable", 503);
        }
        const value = await context.objects.aggregate({
          ...validatedFunctionObjectAggregation(body.aggregation, importedObjectType),
          objectTypeId: body.objectTypeId
        }, projectAuthority?.objectAccess ?? {
          ...routeSessionTenantScope(session),
          mode: "read",
          principal: {
            id: session.principal?.id ?? session.user.userId,
            displayName: session.principal?.displayName ?? session.user.displayName,
            roles: session.principal?.roles ?? session.user.roles,
            groups: session.principal?.groups ?? session.user.groups,
            permissions: session.principal?.permissions ?? session.user.permissions,
            source: "function_runtime"
          }
        });
        sendJson(response, { ok: true, value });
        return true;
      }
      if (!broker) throw new LogicServiceError("Function runtime broker is unavailable", 503);
      const modelSource = body.kind === "model"
        ? await authorizeFunctionRuntimeModelPublication(request, context, session, body)
        : undefined;
      const value = await broker.call(
        builds,
        body.buildId,
        body.artifactSha256,
        functionRuntimeBrokerRequest(body),
        projectAuthority?.principal.id ?? session.user.userId,
        undefined,
        modelSource?.modelAccess,
        modelSource ? functionRuntimeModelExecution(request, session.user.userId, modelSource.publication.artifactSha256, routeSessionTenantScope(session), modelSource.publication.projectId,modelSource.modelAccess.authorityExpiresAt) : undefined,
        modelSource
      );
      sendJson(response, { ok: true, value });
    } catch (error) {
      sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/logic/functions") {
    await requireRouteUser(request, context.auth);
    const filters = projectContextFiltersFromUrl(url);
    const access = await requireLogicProjectAccess(request, context, filters, "read");
    const registry = await logic.registry({
      ...filters,
      ...routeLogicBranchContext(url),
      ...access.accessOptions
    });
    const body: LogicRegistryResponse = {
      ...registry,
      functions: registry.functions.filter((definition) => logicFunctionVisibleInScope(definition, filters)),
      evalSuites: registry.evalSuites.filter((suite) => {
        const functionId = suite.functionId;
        const definition = registry.functions.find((candidate) => candidate.id === functionId);
        return !definition || logicFunctionVisibleInScope(definition, filters);
      })
    };
    sendJson(response, body);
    return true;
  }

  if (await handleLogicDraftRoutes(request, response, url, context, {
    requireProjectAccess: requireLogicProjectAccess,
    withCurrentActor: withCurrentLogicActor,
    routeErrorStatus
  })) return true;

  if (await handleLogicRunHistoryRoutes(request, response, url, context, {
    requireProjectAccess: requireLogicProjectAccess,
    withCurrentActor: withCurrentLogicActor,
    requireFunction: (routeLogic, functionId, routeUrl, access, branchContext) =>
      requireLogicFunctionInRequestedProject(routeLogic, functionId, routeUrl, access, branchContext, context.projects),
    functionRunOptions: functionPlatformRunOptions,
    functionVisibleInScope: logicFunctionVisibleInScope,
    notFoundMessage: logicFunctionNotFoundMessage,
    routeErrorStatus
  })) return true;

  if (await handleLogicQueryGatewayRoutes(request, response, url, context, {
    requireProjectAccess: requireLogicProjectAccess,
    withCurrentActor: withCurrentLogicActor,
    functionRunOptions: functionPlatformRunOptions,
    routeErrorStatus,
    functionVisibleInScope: logicFunctionVisibleInScope
  })) return true;

  if (request.method === "POST" && url.pathname === "/api/logic/previews") {
    try {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_LOGIC_MANAGE,
        "logic previews require logic management permission"
      );
      const body = await readJsonBodyWithSchema(request, logicFunctionPreviewRequestSchema) as LogicFunctionPreviewRequest;
      const routedBody = await withCurrentLogicActor(request, context.auth, body);
      const access = await requireLogicProjectAccess(request, context, projectContextFiltersFromUrl(url), "write");
      let previewDefinition = routedBody.function;
      if (routedBody.functionId) {
        previewDefinition = await requireLogicFunctionInRequestedProject(
          logic,
          routedBody.functionId,
          url,
          access,
          routedBody,
          context.projects
        ) ?? undefined;
        if (!previewDefinition) {
          sendJson(response, { error: logicFunctionNotFoundMessage(url) }, 404);
          return true;
        }
      }
      if (!previewDefinition) {
        sendJson(response, { error: logicFunctionNotFoundMessage(url) }, 404);
        return true;
      }
      const result: LogicFunctionPreviewResponse = await logic.previewFunction(
        routedBody,
        await functionPlatformRunOptions(request, context, previewDefinition, url)
      );
      sendJson(response, result);
    } catch (error) {
      sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    }
    return true;
  }

  if (await handleLogicFunctionManagementRoutes(request, response, url, context, {
    requireProjectAccess: requireLogicProjectAccess,
    requireFunction: (routeLogic, functionId, routeUrl, access, branchContext, repositoryAction) =>
      requireLogicFunctionInRequestedProject(
        routeLogic,
        functionId,
        routeUrl,
        access,
        branchContext,
        context.projects,
        repositoryAction
      ),
    notFoundMessage: logicFunctionNotFoundMessage,
    publicationSurfaces: routeLogicPublicationSurfaces,
    monitoringWindow: logicMonitoringWindow,
    routeErrorStatus
  })) return true;

  return false;
}

function validatedFunctionObjectQuery(
  value: Record<string, unknown>,
  imported: { properties: Array<{ id: string }> }
): {
  filters?: Record<string, unknown>;
  filterExpression?: PlatformObjectFilterExpression;
  limit: number;
} {
  if (Object.keys(value).some((key) => !["filters", "filterExpression", "limit"].includes(key))) {
    throw new LogicServiceError("Function Object query contains unsupported fields", 400);
  }
  const propertyIds = new Set(imported.properties.map((property) => property.id));
  const filters = value.filters;
  if (filters !== undefined) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
      throw new LogicServiceError("Function Object query filters are invalid", 400);
    }
    for (const propertyId of Object.keys(filters)) {
      if (!propertyIds.has(propertyId)) {
        throw new LogicServiceError("Function Object query filter property is not imported", 403);
      }
    }
  }
  const filterExpression = value.filterExpression;
  const filterError = validatePlatformObjectFilterExpression(filterExpression);
  if (filterError) throw new LogicServiceError(`Function Object query ${filterError}`, 400);
  requireImportedFilterExpressionProperties(filterExpression, propertyIds);
  const requestedLimit = value.limit === undefined ? 100 : value.limit;
  if (!Number.isInteger(requestedLimit) || (requestedLimit as number) < 1) {
    throw new LogicServiceError("Function Object query limit is invalid", 400);
  }
  return {
    ...(filters ? { filters: filters as Record<string, unknown> } : {}),
    ...(filterExpression ? { filterExpression: filterExpression as PlatformObjectFilterExpression } : {}),
    limit: Math.min(requestedLimit as number, 100)
  };
}

function requireImportedFilterExpressionProperties(value: unknown, propertyIds: Set<string>): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) requireImportedFilterExpressionProperties(item, propertyIds);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.propertyId === "string" && !propertyIds.has(record.propertyId)) {
    throw new LogicServiceError("Function Object query expression property is not imported", 403);
  }
  for (const nested of Object.values(record)) {
    requireImportedFilterExpressionProperties(nested, propertyIds);
  }
}

export async function handleLogicRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: LogicRouteContext
): Promise<boolean> {
  try {
    return await handleLogicRoutesInternal(request, response, url, context);
  } catch (error) {
    if (!response.writableEnded) sendJson(response, routeErrorBody(error), routeErrorStatus(error));
    return true;
  }
}

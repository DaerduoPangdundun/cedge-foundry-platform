import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentResourceScope,
  PlatformAgentRunRequest,
  PlatformAgentRuntimeDynamicNodeArtifactRef
} from "#shared/agents";
import type { PlatformSecretActor } from "#shared/secrets";
import type {
  PlatformLogicService,
  PlatformObjectService,
  PlatformProjectService,
  PlatformToolService
} from "../../core/runtime/platform_runtime_services.js";
import {
  HttpRouteError,
  routeErrorBody,
  routeErrorStatus
} from "../../http/route_helpers.js";
import type {
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../../platform/agents/platform_agent_contract.js";
import type { PlatformAgentRuntimeProgressEvent } from "../../platform/agents/runtime/platform_agent_runtime_types.js";
import type { PlatformAuthService, PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type { DataConnectionStreamKernel } from "../../data_connection/streaming/stream_kernel.js";
import {
  projectContextMatches,
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";

export function assertAgentProjectContext(
  draft: PlatformAgentDraftRecord,
  filters: PlatformProjectContextFilters
): void {
  if (!projectContextMatches(draft, filters)) {
    throw new HttpRouteError("agent draft not found in requested project scope", 404);
  }
}
import {
  requireRouteSessionUser,
  routeSessionTenantScope
} from "../route_auth.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "../access/route_project_access.js";
import {
  routeObjectSetAccessRequest,
  routeObjectSetPrincipal
} from "../access/route_object_set_principal.js";

export interface AgentRouteContext {
  agentJobReviews?: import("../../platform/agents/jobs/platform_agent_job_review.js").PlatformAgentJobReviewService;
  agents: PlatformAgentStudioService;
  objects?: PlatformObjectService;
  tools?: PlatformToolService;
  logic?: PlatformLogicService;
  projects?: PlatformProjectService;
  dataConnectionStreamKernel?: DataConnectionStreamKernel;
  auth?: PlatformAuthService;
  readVoiceMedia?: (blobRef: string) => Promise<Uint8Array>;
  agentArtifactBodyResolver?: (
    artifactRef: PlatformAgentRuntimeDynamicNodeArtifactRef,
    filters: PlatformProjectContextFilters,
    accessOptions: PlatformProjectAccessOptions
  ) => Promise<unknown | undefined> | unknown | undefined;
}

type AgentActorRoutedBody = {
  actor?: string;
  actorGroups?: string[];
  actorPermissions?: string[];
  credentialActor?: PlatformSecretActor;
  elevation?: PlatformProjectAccessOptions["elevation"];
  organizationId?: string;
  permissions?: string[];
  principal?: unknown;
  projectAccess?: PlatformProjectAccessOptions;
  roles?: string[];
  spaceId?: string;
  unrestricted?: boolean;
};

export function requireAgentResourceScope(filters: PlatformProjectContextFilters): PlatformProjectContextFilters {
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== "runtime-agent") {
    throw new HttpRouteError("agent resource read requires projectId, resourceId, and resourceType runtime-agent", 400);
  }
  return filters;
}

function agentResourceScopeFromUrl(url: URL): PlatformAgentResourceScope {
  const filters = requireAgentResourceScope(projectContextFiltersFromUrl(url));
  const projectId = filters.projectId;
  const resourceId = filters.resourceId;
  if (!projectId || !resourceId) {
    throw new HttpRouteError("agent resource scope requires projectId and resourceId", 400);
  }
  const scope = { projectId, resourceId, resourceType: "runtime-agent" as const };
  return { ...scope, projectBinding: scope };
}

export function applyAgentResourceScope<T extends object>(url: URL, body: T): T & PlatformAgentResourceScope {
  return { ...body, ...agentResourceScopeFromUrl(url) };
}

function secretActorFromAuthUser(
  user: PlatformAuthUser,
  tenantScope: { organizationId: string; spaceId: string }
): PlatformSecretActor {
  const teamIds = Array.from(new Set(user.groups.filter((group) => group.trim())));
  return {
    userId: user.userId,
    username: user.username,
    displayName: user.displayName,
    organizationId: tenantScope.organizationId,
    spaceId: tenantScope.spaceId,
    ...(teamIds[0] ? { teamId: teamIds[0], teamIds } : {})
  };
}

export async function withCurrentAgentActor<T extends AgentActorRoutedBody>(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  body: T
): Promise<T> {
  const session = await requireRouteSessionUser(request, auth);
  const actor = session.user;
  const tenantScope = routeSessionTenantScope(session);
  const safeBody: T & AgentActorRoutedBody = { ...body };
  delete safeBody.actorGroups;
  delete safeBody.actorPermissions;
  delete safeBody.credentialActor;
  delete safeBody.elevation;
  delete safeBody.organizationId;
  delete safeBody.permissions;
  delete safeBody.principal;
  delete safeBody.projectAccess;
  delete safeBody.roles;
  delete safeBody.spaceId;
  delete safeBody.unrestricted;
  return {
    ...safeBody,
    actor: actor.userId,
    credentialActor: secretActorFromAuthUser(actor, tenantScope),
    ...tenantScope
  } as T;
}

export function withVerifiedAgentProjectAccess<T extends object>(
  value: T,
  access: PlatformProjectAccessOptions
): T & PlatformProjectAccessOptions {
  return { ...value, ...access };
}

export async function currentAgentObjectSecurityContext(
  request: IncomingMessage,
  url: URL,
  context: Pick<AgentRouteContext, "auth">
): Promise<Pick<PlatformAgentOperationContext, "principal" | "objectAccess" | "modelAccess">> {
  const principal = await routeObjectSetPrincipal(request, url, context);
  const session = await requireRouteSessionUser(request, context.auth);
  const modelAccess = context.auth && session.principal?.id === session.user.userId
    ? createRouteAipModelAccess(request, context.auth, session) : undefined;
  const objectAccess = await routeObjectSetAccessRequest(request, url, "read", context, principal);
  if (modelAccess) bindPlatformModelAccessContext(objectAccess, modelAccess,
    context.auth?.captureModelAuthorityCredential ? () => context.auth!.captureModelAuthorityCredential!(request) : undefined);
  return {principal, ...(modelAccess ? {modelAccess} : {}), objectAccess};
}

export async function currentAgentReadFilters(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  url: URL
): Promise<PlatformAgentProjectResourceFilters> {
  const session = await requireRouteSessionUser(request, auth);
  return {
    ...projectContextFiltersFromUrl(url),
    ...routeSessionTenantScope(session)
  };
}

export async function requireAgentProjectAccess(
  request: IncomingMessage,
  context: AgentRouteContext,
  filters: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "agent"
  });
}

export function standardAgentRunRequestBody(body: PlatformAgentRunRequest): PlatformAgentRunRequest {
  const safeBody = { ...body };
  delete safeBody.sessionId;
  delete safeBody.runtimeRetrievalContexts;
  delete safeBody.runtimeRetrievalMode;
  delete safeBody.runtimeInstructionMode;
  delete safeBody.runtimeSessionContext;
  delete safeBody.disabledRuntimeToolNames;
  delete safeBody.ignorePublishedKnowledgeSources;
  return safeBody;
}

export async function streamAgentRuntimeRun<T extends { runId?: string }>(
  response: ServerResponse,
  execute: (runtime: { signal: AbortSignal; progress: (event: PlatformAgentRuntimeProgressEvent) => Promise<void> }) => Promise<T>,
  transforms: {
    progress?: (event: PlatformAgentRuntimeProgressEvent) => unknown | null;
    result?: (result: T) => unknown;
    error?: (error: unknown) => unknown;
  } = {}
): Promise<void> {
  let closed = false;
  let progressIndex = 0;
  const abortController = new AbortController();
  const close = () => {
    closed = true;
    abortController.abort();
  };
  response.on("close", close);
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const writeEvent = (event: string, data: unknown, id?: string): void => {
    if (closed || response.destroyed) return;
    if (id) response.write(`id: ${id}\n`);
    response.write(`event: ${event}\n`);
    response.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const responseBody = await execute({
      signal: abortController.signal,
      progress: async (event: PlatformAgentRuntimeProgressEvent) => {
        progressIndex += 1;
        const transformed = transforms.progress ? transforms.progress(event) : event;
        if (transformed !== null) writeEvent("progress", transformed, `run-progress-${progressIndex}`);
      }
    });
    writeEvent(
      "result",
      transforms.result ? transforms.result(responseBody) : responseBody,
      `run-result-${responseBody.runId ?? "completed"}`
    );
  } catch (error) {
    writeEvent("error", transforms.error ? transforms.error(error) : {
      status: routeErrorStatus(error),
      ...routeErrorBody(error)
    });
  } finally {
    response.off("close", close);
    if (!response.destroyed) response.end();
  }
}

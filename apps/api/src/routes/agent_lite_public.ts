import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  PlatformAgentPublishedAppSummary,
  PlatformAgentRunRequest,
  PlatformAgentSessionFileUploadInput,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionCloseRequest
} from "#shared/agents";
import { sendJson } from "../http/http.js";
import {
  createInMemoryPlatformRateLimitService,
  type PlatformRateLimitDecision,
  type PlatformRateLimitService
} from "../core/limits/platform_rate_limit.js";
import {
  envValue,
  PLATFORM_AGENT_LITE_RUNS_PER_MINUTE_ENV_FLAG,
  PLATFORM_AGENT_LITE_VISITOR_RUNS_PER_MINUTE_ENV_FLAG
} from "../core/runtime/runtime_env.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  routeErrorStatus,
  sendRouteError
} from "../http/route_helpers.js";
import {
  requestLongTextSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestTextSchema
} from "../http/request_schema.js";
import type {
  PlatformLogicService,
  PlatformObjectService,
  PlatformToolService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import {
  markPlatformAgentLitePublicRequest,
  platformAgentLiteAppResponse,
  platformAgentLitePublisherCredentialActor,
  platformAgentLiteRunResponse,
  platformAgentLiteSessionFilesResponse,
  platformAgentLiteSessionIngestJobResponse,
  platformAgentLiteSessionResponse,
  platformAgentLiteVisitorActor,
  PLATFORM_AGENT_LITE_ACCESS_TOKEN_HEADER,
  PLATFORM_AGENT_LITE_VISITOR_TOKEN_HEADER,
  verifyPlatformAgentLiteAccessToken
} from "../platform/agents/platform_agent_lite_public_access.js";
import type { PlatformAgentRuntimeProgressEvent } from "../platform/agents/platform_agent_runtime_types.js";
import {
  projectContextFiltersFromUrl,
  type PlatformProjectContextFilters
} from "../platform/projects/project_context_filtering.js";
import { projectServiceAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import { streamAgentRuntimeRun } from "./agents.js";

interface PublicAgentLiteRouteContext {
  agents: PlatformAgentStudioService;
  rateLimits?: PlatformRateLimitService;
  objects?: PlatformObjectService;
  tools?: PlatformToolService;
  logic?: PlatformLogicService;
}

interface PublicAgentLiteAccess {
  app: PlatformAgentPublishedAppSummary;
  accessToken: string;
  scope: {
    organizationId: string;
    spaceId: string;
    projectId: string;
    resourceId: string;
    resourceType: "runtime-agent";
    projectBinding: PlatformAgentPublishedAppSummary["projectBinding"];
  };
}

const PUBLIC_AGENT_LITE_TTL_SECONDS = 2 * 60 * 60;
const PUBLIC_AGENT_LITE_MIN_TTL_SECONDS = 5 * 60;
const PUBLIC_AGENT_LITE_MAX_FILES = 8;
const PUBLIC_AGENT_LITE_MAX_INPUT_CHARS = 20_000;
const PUBLIC_AGENT_LITE_RATE_LIMIT_WINDOW_SECONDS = 60;
const publicAgentLiteSessionCreateSchema = requestStrictObject({
  ttlSeconds: requestPositiveIntegerSchema.optional()
});
const publicAgentLiteFileSchema = requestStrictObject({
  fileName: requestRequiredTextSchema.max(255),
  mimeType: requestTextSchema.max(255).optional(),
  contentBase64: z.string().max(16 * 1024 * 1024).optional(),
  text: requestLongTextSchema.optional()
}).refine((value) => Boolean(value.contentBase64 || value.text), "file content is required");
const publicAgentLiteFileUploadSchema = requestStrictObject({
  files: z.array(publicAgentLiteFileSchema).min(1).max(PUBLIC_AGENT_LITE_MAX_FILES)
});
const publicAgentLiteRunSchema = requestStrictObject({
  input: requestRequiredTextSchema.max(PUBLIC_AGENT_LITE_MAX_INPUT_CHARS)
});
const publicAgentLiteHeartbeatSchema = requestStrictObject({
  extendTtlSeconds: requestPositiveIntegerSchema.optional()
});
const publicAgentLiteEmptyBodySchema = requestStrictObject({});

function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(envValue(name));
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

const PUBLIC_AGENT_LITE_RUNS_PER_MINUTE = positiveIntegerEnv(
  PLATFORM_AGENT_LITE_RUNS_PER_MINUTE_ENV_FLAG,
  60
);
const PUBLIC_AGENT_LITE_VISITOR_RUNS_PER_MINUTE = positiveIntegerEnv(
  PLATFORM_AGENT_LITE_VISITOR_RUNS_PER_MINUTE_ENV_FLAG,
  10
);
const fallbackRunRateLimits = createInMemoryPlatformRateLimitService();

async function consumePublicAgentLiteRunRateLimit(
  rateLimits: PlatformRateLimitService | undefined,
  key: string,
  limit: number
): Promise<PlatformRateLimitDecision> {
  if (rateLimits) {
    try {
      return await rateLimits.consume(key, {
        limit,
        windowSeconds: PUBLIC_AGENT_LITE_RATE_LIMIT_WINDOW_SECONDS
      });
    } catch {
      // Local fallback keeps the public boundary bounded when Redis is unavailable.
    }
  }
  return fallbackRunRateLimits.consume(key, {
    limit,
    windowSeconds: PUBLIC_AGENT_LITE_RATE_LIMIT_WINDOW_SECONDS
  });
}

async function enforcePublicAgentLiteRunRateLimit(
  response: ServerResponse,
  context: PublicAgentLiteRouteContext,
  access: PublicAgentLiteAccess,
  actor: string
): Promise<void> {
  const publicationKey = [
    access.scope.organizationId,
    access.scope.spaceId,
    access.scope.projectId,
    access.scope.resourceId,
    access.app.agentId,
    access.app.publishedAt
  ].join(":");
  const decisions = await Promise.all([
    consumePublicAgentLiteRunRateLimit(
      context.rateLimits,
      `agent-lite:run:publication:${publicationKey}`,
      PUBLIC_AGENT_LITE_RUNS_PER_MINUTE
    ),
    consumePublicAgentLiteRunRateLimit(
      context.rateLimits,
      `agent-lite:run:visitor:${publicationKey}:${actor}`,
      PUBLIC_AGENT_LITE_VISITOR_RUNS_PER_MINUTE
    )
  ]);
  const denied = decisions.filter((decision) => !decision.allowed);
  if (!denied.length) return;
  response.setHeader("Retry-After", String(Math.max(...denied.map((decision) => decision.retryAfterSeconds))));
  throw new HttpRouteError("Agent Lite is busy. Please try again shortly.", 429);
}

function publicAgentLiteTtl(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return PUBLIC_AGENT_LITE_TTL_SECONDS;
  return Math.max(
    PUBLIC_AGENT_LITE_MIN_TTL_SECONDS,
    Math.min(Math.floor(value), PUBLIC_AGENT_LITE_TTL_SECONDS)
  );
}

function publicAgentLiteFiles(value: unknown): PlatformAgentSessionFileUploadInput[] {
  if (!Array.isArray(value) || !value.length) {
    throw new HttpRouteError("Agent Lite files are required", 400);
  }
  if (value.length > PUBLIC_AGENT_LITE_MAX_FILES) {
    throw new HttpRouteError(`Agent Lite accepts up to ${PUBLIC_AGENT_LITE_MAX_FILES} files per upload`, 400);
  }
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new HttpRouteError(`Agent Lite file ${index + 1} is invalid`, 400);
    }
    const record = entry as Record<string, unknown>;
    const fileName = typeof record.fileName === "string" ? record.fileName.trim() : "";
    if (!fileName || fileName.length > 255) {
      throw new HttpRouteError(`Agent Lite file ${index + 1} has an invalid name`, 400);
    }
    const mimeType = typeof record.mimeType === "string" ? record.mimeType.trim() : "";
    const contentBase64 = typeof record.contentBase64 === "string" ? record.contentBase64 : undefined;
    const text = typeof record.text === "string" ? record.text : undefined;
    if (!contentBase64 && !text) {
      throw new HttpRouteError(`Agent Lite file ${index + 1} has no content`, 400);
    }
    return {
      fileName,
      ...(mimeType ? { mimeType: mimeType.slice(0, 255) } : {}),
      ...(contentBase64 ? { contentBase64 } : {}),
      ...(text ? { text } : {})
    };
  });
}

function publicAgentLiteProgress(event: PlatformAgentRuntimeProgressEvent): {
  phase: PlatformAgentRuntimeProgressEvent["phase"];
  status: PlatformAgentRuntimeProgressEvent["status"];
  message: string;
} {
  const messageByPhase: Record<PlatformAgentRuntimeProgressEvent["phase"], string> = {
    schema_context: "Preparing context",
    retrieval_context: "Reviewing governed context",
    long_turn_memory: "Reviewing session knowledge",
    evidence: "Reading governed evidence",
    model_turn: "Working on your request",
    output_validation: "Checking the answer",
    tool_call: "Using an approved capability",
    post_query_command: "Finalizing retrieved data",
    final_answer: "Preparing the answer",
    runtime_error: "The run could not be completed"
  };
  return {
    phase: event.phase,
    status: event.status,
    message: messageByPhase[event.phase]
  };
}

function publicAgentLiteStreamError(error: unknown): { status: number; error: string } {
  const status = routeErrorStatus(error);
  return status === 429
    ? { status, error: "Agent Lite is busy. Please try again shortly." }
    : { status: status >= 400 && status < 500 ? status : 500, error: "Agent Lite run failed." };
}

function requestHeader(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0]?.trim() || undefined;
  return value?.trim() || undefined;
}

function requirePublicAgentLiteScope(url: URL): PlatformProjectContextFilters & {
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
} {
  const filters = projectContextFiltersFromUrl(url);
  const organizationId = url.searchParams.get("organizationId")?.trim();
  const spaceId = url.searchParams.get("spaceId")?.trim();
  if (
    !organizationId
    || !spaceId
    || !filters.projectId
    || !filters.resourceId
    || filters.resourceType !== "runtime-agent"
  ) {
    throw new HttpRouteError("Agent Lite link is missing its tenant or published app scope", 400);
  }
  return {
    ...filters,
    organizationId,
    spaceId,
    projectId: filters.projectId,
    resourceId: filters.resourceId,
    resourceType: "runtime-agent"
  };
}

async function requirePublicAgentLiteAccess(
  request: IncomingMessage,
  url: URL,
  agentId: string,
  context: PublicAgentLiteRouteContext
): Promise<PublicAgentLiteAccess> {
  const filters = requirePublicAgentLiteScope(url);
  const published = await context.agents.getPublishedApp(agentId, {
    ...filters,
    ...projectServiceAccessElevation("platform-agent-lite-public-link", "verify governed Agent Lite public link", {
      projectId: filters.projectId,
      resourceId: filters.resourceId,
      resourceType: filters.resourceType
    })
  });
  const app = published.app;
  const accessToken = requestHeader(request, PLATFORM_AGENT_LITE_ACCESS_TOKEN_HEADER);
  if (!app || !verifyPlatformAgentLiteAccessToken(app, accessToken, filters)) {
    throw new HttpRouteError("Agent Lite link is invalid or no longer active", 404);
  }
  return {
    app,
    accessToken: accessToken ?? "",
    scope: {
      organizationId: filters.organizationId,
      spaceId: filters.spaceId,
      projectId: app.projectId,
      resourceId: app.resourceId,
      resourceType: "runtime-agent",
      projectBinding: app.projectBinding
    }
  };
}

function publicAgentLiteActor(request: IncomingMessage, access: PublicAgentLiteAccess): string {
  const actor = platformAgentLiteVisitorActor(
    access.app,
    access.accessToken,
    requestHeader(request, PLATFORM_AGENT_LITE_VISITOR_TOKEN_HEADER)
  );
  if (!actor) throw new HttpRouteError("Agent Lite visitor context is missing or invalid", 400);
  return actor;
}

function publicSessionRequest<T extends object>(
  access: PublicAgentLiteAccess,
  actor: string,
  body: T
): T & PublicAgentLiteAccess["scope"] & { actor: string } {
  return markPlatformAgentLitePublicRequest({
    ...body,
    ...access.scope,
    actor
  });
}

function publicAgentLiteObjectSecurity(access: PublicAgentLiteAccess, actor: string) {
  const principal = {
    id: actor,
    displayName: "Agent Lite visitor",
    roles: [],
    groups: [],
    permissions: [],
    organizationIds: [access.scope.organizationId],
    attributes: {
      accessChannel: "agent_lite_public",
      publishedAgentId: access.app.agentId
    },
    source: "unknown" as const
  };
  return {
    principal,
    objectAccess: {
      ...access.scope,
      mode: "read" as const,
      scope: "project" as const,
      principal
    }
  };
}

export async function handlePublicAgentLiteRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PublicAgentLiteRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/public/agent-lite/")) return false;
  response.setHeader("Cache-Control", "private, no-store");

  try {
    const appRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/app");
    if (appRoute && request.method === "GET") {
      const access = await requirePublicAgentLiteAccess(request, url, appRoute.agentId, context);
      sendJson(response, platformAgentLiteAppResponse(access.app));
      return true;
    }

    const sessionDetailRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions/:sessionId");
    const sessionFilesRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions/:sessionId/files");
    const sessionHeartbeatRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions/:sessionId/heartbeat");
    const sessionIngestJobRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions/:sessionId/ingest-jobs/:jobId");
    const sessionRunsStreamRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions/:sessionId/runs/stream");
    const sessionsRoute = matchRoutePath(url, "/api/public/agent-lite/:agentId/sessions");

    const matchedAgentId = sessionsRoute?.agentId
      ?? sessionDetailRoute?.agentId
      ?? sessionFilesRoute?.agentId
      ?? sessionHeartbeatRoute?.agentId
      ?? sessionIngestJobRoute?.agentId
      ?? sessionRunsStreamRoute?.agentId;
    if (!matchedAgentId) {
      sendJson(response, { error: "Agent Lite endpoint not found" }, 404);
      return true;
    }

    const access = await requirePublicAgentLiteAccess(request, url, matchedAgentId, context);
    const actor = publicAgentLiteActor(request, access);

    if (sessionsRoute && request.method === "POST") {
      if (!context.agents.createSession) throw new HttpRouteError("Agent Lite sessions are not available", 501);
      const body = await readJsonBodyWithSchema(request, publicAgentLiteSessionCreateSchema);
      const scopedBody = publicSessionRequest(access, actor, {
        ttlSeconds: publicAgentLiteTtl(body.ttlSeconds),
        metadata: { accessMode: "anonymous_link" }
      });
      const result = await context.agents.createSession(sessionsRoute.agentId, scopedBody);
      sendJson(response, platformAgentLiteSessionResponse(result), 201);
      return true;
    }

    if (sessionFilesRoute && request.method === "POST") {
      if (!context.agents.uploadSessionFiles) throw new HttpRouteError("Agent Lite file uploads are not available", 501);
      const body = await readJsonBodyWithSchema(request, publicAgentLiteFileUploadSchema);
      const scopedBody = publicSessionRequest(access, actor, {
        files: publicAgentLiteFiles(body.files)
      });
      const result = await context.agents.uploadSessionFiles(
        sessionFilesRoute.agentId,
        sessionFilesRoute.sessionId,
        scopedBody
      );
      sendJson(response, platformAgentLiteSessionFilesResponse(result), result.job ? 202 : 200);
      return true;
    }

    if (sessionFilesRoute && request.method === "GET") {
      if (!context.agents.listSessionFiles) throw new HttpRouteError("Agent Lite session files are not available", 501);
      const scopedBody = publicSessionRequest(access, actor, {}) as PlatformAgentSessionFilesListRequest;
      sendJson(response, platformAgentLiteSessionFilesResponse(await context.agents.listSessionFiles(
        sessionFilesRoute.agentId,
        sessionFilesRoute.sessionId,
        scopedBody
      )));
      return true;
    }

    if (sessionIngestJobRoute && request.method === "GET") {
      if (!context.agents.getSessionIngestJob) throw new HttpRouteError("Agent Lite ingest jobs are not available", 501);
      const scopedBody = publicSessionRequest(access, actor, {}) as PlatformAgentSessionGetRequest;
      sendJson(response, platformAgentLiteSessionIngestJobResponse(await context.agents.getSessionIngestJob(
        sessionIngestJobRoute.agentId,
        sessionIngestJobRoute.sessionId,
        sessionIngestJobRoute.jobId,
        scopedBody
      )));
      return true;
    }

    if (sessionRunsStreamRoute && request.method === "POST") {
      if (!context.agents.runSession) throw new HttpRouteError("Agent Lite session runs are not available", 501);
      const body = await readJsonBodyWithSchema(request, publicAgentLiteRunSchema);
      const input = typeof body.input === "string" ? body.input.trim() : "";
      if (!input) throw new HttpRouteError("Agent Lite input is required", 400);
      if (input.length > PUBLIC_AGENT_LITE_MAX_INPUT_CHARS) {
        throw new HttpRouteError(`Agent Lite input exceeds ${PUBLIC_AGENT_LITE_MAX_INPUT_CHARS} characters`, 400);
      }
      await enforcePublicAgentLiteRunRateLimit(response, context, access, actor);
      const scopedBody = publicSessionRequest(access, actor, {
        input,
        credentialActor: platformAgentLitePublisherCredentialActor(access.app, access.scope)
      }) as PlatformAgentRunRequest;
      const objectSecurity = publicAgentLiteObjectSecurity(access, actor);
      await streamAgentRuntimeRun(response, async (runtime) => {
        const result = await context.agents.runSession!(
          sessionRunsStreamRoute.agentId,
          sessionRunsStreamRoute.sessionId,
          scopedBody,
          {
            objects: context.objects,
            tools: context.tools,
            logic: context.logic,
            ...objectSecurity
          },
          { runtime }
        );
        if (result.kind !== "agent_run") {
          throw new HttpRouteError("Agent Lite requires a published Agent", 409);
        }
        return result;
      }, {
        progress: publicAgentLiteProgress,
        result: platformAgentLiteRunResponse,
        error: publicAgentLiteStreamError
      });
      return true;
    }

    if (sessionHeartbeatRoute && request.method === "POST") {
      if (!context.agents.heartbeatSession) throw new HttpRouteError("Agent Lite sessions are not available", 501);
      const body = await readJsonBodyWithSchema(request, publicAgentLiteHeartbeatSchema);
      const scopedBody = publicSessionRequest(access, actor, {
        extendTtlSeconds: publicAgentLiteTtl(body.extendTtlSeconds)
      });
      sendJson(response, platformAgentLiteSessionResponse(await context.agents.heartbeatSession(
        sessionHeartbeatRoute.agentId,
        sessionHeartbeatRoute.sessionId,
        scopedBody
      )));
      return true;
    }

    if (sessionDetailRoute && request.method === "GET") {
      if (!context.agents.getSession) throw new HttpRouteError("Agent Lite sessions are not available", 501);
      const scopedBody = publicSessionRequest(access, actor, {}) as PlatformAgentSessionGetRequest;
      sendJson(response, platformAgentLiteSessionResponse(await context.agents.getSession(
        sessionDetailRoute.agentId,
        sessionDetailRoute.sessionId,
        scopedBody
      )));
      return true;
    }

    if (sessionDetailRoute && request.method === "DELETE") {
      if (!context.agents.closeSession) throw new HttpRouteError("Agent Lite sessions are not available", 501);
      await readJsonBodyWithSchema(request, publicAgentLiteEmptyBodySchema);
      const scopedBody = publicSessionRequest(access, actor, {}) as PlatformAgentSessionCloseRequest;
      sendJson(response, platformAgentLiteSessionResponse(await context.agents.closeSession(
        sessionDetailRoute.agentId,
        sessionDetailRoute.sessionId,
        scopedBody
      )));
      return true;
    }

    sendJson(response, { error: "Agent Lite endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

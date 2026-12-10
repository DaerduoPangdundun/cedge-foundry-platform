import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAgentSessionLogConfiguration,
  PlatformAgentSessionLogConfigurationResponse,
  PlatformAgentSessionLogConfigurationUpdateRequest,
  PlatformAgentSessionLogDestination,
  PlatformAgentSessionLogExportResponse
} from "#shared/agents";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import { requestIdSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import {
  PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE,
  PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT
} from "../../platform/identity/platform_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import {
  currentAgentObjectSecurityContext,
  currentAgentReadFilters,
  type AgentRouteContext,
  requireAgentProjectAccess,
  withVerifiedAgentProjectAccess
} from "./agent_route_common.js";
import {
  AGENT_SESSION_LOG_CONFIGURATION_METADATA_KEY,
  compatibleAgentSessionLogStream,
  isSchemaFormat,
  readAgentSessionLogConfiguration
} from "../../platform/agents/sessions/platform_agent_session_log_export.js";

const MAX_SESSION_LOG_EXPORT_EVENTS = 100;
const agentSessionLogConfigurationUpdateRequestSchema = requestStrictObject({
  enabled: z.boolean(),
  schemaFormat: z.enum(["palantir_internal", "otel_protobuf"]).optional(),
  redactUserIds: z.boolean().optional(),
  markingIds: z.array(requestIdSchema).max(50).optional(),
  sourceExecutorProjectIds: z.array(requestIdSchema).max(100).optional(),
  destination: requestStrictObject({ streamId: requestIdSchema }).nullable().optional()
}) satisfies z.ZodType<PlatformAgentSessionLogConfigurationUpdateRequest>;
const STREAM_DESTINATION_LOOKUP_TIMEOUT_MS = 2_500;

export async function handleAgentSessionLogRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  const configurationRoute = matchRoutePath(url, "/api/agents/:agentId/session-logs/config");
  if (configurationRoute) {
    if (request.method === "GET") {
      await readConfiguration(request, response, url, configurationRoute.agentId, context);
      return true;
    }
    if (request.method === "PUT") {
      await updateConfiguration(request, response, url, configurationRoute.agentId, context);
      return true;
    }
    return false;
  }
  const route = matchRoutePath(url, "/api/agents/:agentId/session-logs");
  if (!route || request.method !== "GET") return false;

  await requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT,
    "agent session log export requires the dedicated export permission"
  );
  const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
  const access = await requireAgentProjectAccess(request, context, filters, "read");
  if (!context.agents.listSessionLogEvents) {
    throw new HttpRouteError("agent session log export is not available", 501);
  }

  const limit = readPositiveIntegerQueryParam(url, "limit", MAX_SESSION_LOG_EXPORT_EVENTS, MAX_SESSION_LOG_EXPORT_EVENTS);
  const sessionRid = textQuery(url, "sessionRid");
  const events = await context.agents.listSessionLogEvents(
    route.agentId,
    limit,
    withVerifiedAgentProjectAccess(filters, access.accessOptions),
    {
      ...(sessionRid ? { sessionRid } : {})
    },
    await currentAgentObjectSecurityContext(request, url, context)
  );
  const projectId = filters.projectId;
  const resourceId = filters.resourceId;
  if (!projectId || !resourceId) {
    throw new HttpRouteError("agent session log export requires a project resource scope", 400);
  }
  const exportResponse: PlatformAgentSessionLogExportResponse = {
    ok: true,
    kind: "agent_session_log_export",
    generatedAt: new Date().toISOString(),
    agentId: route.agentId,
    projectId,
    resourceId,
    resourceType: "runtime-agent",
    ...(sessionRid ? { sessionRid } : {}),
    total: events.length,
    events
  };
  if (url.searchParams.get("format")?.trim().toLowerCase() === "ndjson") {
    sendNdjson(response, events, route.agentId);
  } else {
    sendJson(response, exportResponse);
  }
  return true;
}

async function readConfiguration(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  agentId: string,
  context: AgentRouteContext
): Promise<void> {
  await requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_EXPORT,
    "agent session log configuration read requires the dedicated export permission"
  );
  const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
  const access = await requireAgentProjectAccess(request, context, filters, "read");
  const projectId = filters.projectId;
  const resourceId = filters.resourceId;
  if (!projectId || !resourceId) throw new HttpRouteError("agent session log configuration requires a project resource scope", 400);
  const destinations = await availableDestinations(context, access.organizationId, access.spaceId, projectId);
  const body: PlatformAgentSessionLogConfigurationResponse = {
    ok: true,
    kind: "agent_session_log_configuration",
    generatedAt: new Date().toISOString(),
    agentId,
    projectId,
    resourceId,
    resourceType: "runtime-agent",
    configuration: readAgentSessionLogConfiguration(access.resource),
    availableDestinations: destinations,
    capability: {
      sink: "data_connection_stream",
      officialStreamingDataset: false,
      streamSinkAvailable: Boolean(context.dataConnectionStreamKernel),
      note: "The local runtime provides an internal Data Connection Stream sink; official Streaming Dataset export still requires external Configure logging integration."
    }
  };
  sendJson(response, body);
}

async function updateConfiguration(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  agentId: string,
  context: AgentRouteContext
): Promise<void> {
  await requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_AGENT_SESSION_LOG_CONFIGURE,
    "agent session log configuration requires the organization administrator permission"
  );
  const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
  const access = await requireAgentProjectAccess(request, context, filters, "write");
  const projectId = filters.projectId;
  const resourceId = filters.resourceId;
  if (!projectId || !resourceId || !access.resource) throw new HttpRouteError("agent session log configuration requires a project resource scope", 400);
  if (!context.projects?.updateResource) throw new HttpRouteError("project resource update service is unavailable", 503);
  const body = await readJsonBodyWithSchema(request, agentSessionLogConfigurationUpdateRequestSchema);
  const previous = readAgentSessionLogConfiguration(access.resource);
  const schemaFormat = body.schemaFormat ?? previous?.schemaFormat ?? "palantir_internal";
  if (!isSchemaFormat(schemaFormat)) throw new HttpRouteError("schemaFormat must be palantir_internal or otel_protobuf", 400);
  const markingIds = stringArray(body.markingIds ?? previous?.markingIds ?? [], "markingIds", 50);
  const sourceExecutorProjectIds = stringArray(body.sourceExecutorProjectIds ?? previous?.sourceExecutorProjectIds ?? [projectId], "sourceExecutorProjectIds", 100);
  const destinationInput = body.destination === null
    ? null
    : body.destination === undefined
      ? previous?.destination
      : body.destination;
  const destination = !body.enabled && body.destination === undefined
    ? previous?.destination
    : await resolveDestination(context, access.organizationId, access.spaceId, projectId, destinationInput);
  if (body.enabled && !destination) throw new HttpRouteError("an active Data Connection Stream destination is required when export is enabled", 400);
  if (body.enabled && !context.dataConnectionStreamKernel) throw new HttpRouteError("the Data Connection Stream sink is unavailable", 501);
  if (body.enabled && schemaFormat !== "palantir_internal") {
    throw new HttpRouteError("the local Data Connection Stream sink supports only the Palantir internal payload format; OTel requires the official Streaming Dataset exporter", 409);
  }
  const now = new Date().toISOString();
  const configuration: PlatformAgentSessionLogConfiguration = {
    schemaVersion: 1,
    enabled: body.enabled,
    schemaFormat,
    redactUserIds: body.redactUserIds ?? previous?.redactUserIds ?? true,
    markingIds,
    sourceExecutorProjectIds,
    ...(destination ? { destination } : {}),
    status: body.enabled ? "configured" : "disabled",
    updatedAt: now,
    updatedBy: access.actor ?? ""
  };
  if (!configuration.updatedBy) throw new HttpRouteError("authenticated actor is required to update session log configuration", 401);
  const updated = await context.projects.updateResource(projectId, resourceId, {
    ...access.accessOptions,
    expectedUpdatedAt: access.resource.updatedAt,
    metadata: {
      ...(access.resource.metadata ?? {}),
      [AGENT_SESSION_LOG_CONFIGURATION_METADATA_KEY]: configuration
    },
    actor: configuration.updatedBy
  });
  const destinations = await availableDestinations(context, access.organizationId, access.spaceId, projectId);
  sendJson(response, {
    ok: true,
    kind: "agent_session_log_configuration",
    generatedAt: now,
    agentId,
    projectId,
    resourceId,
    resourceType: "runtime-agent",
    configuration: readAgentSessionLogConfiguration(updated.resource) ?? configuration,
    availableDestinations: destinations,
    capability: {
      sink: "data_connection_stream",
      officialStreamingDataset: false,
      streamSinkAvailable: Boolean(context.dataConnectionStreamKernel),
      note: "The local runtime provides an internal Data Connection Stream sink; official Streaming Dataset export still requires external Configure logging integration."
    }
  } satisfies PlatformAgentSessionLogConfigurationResponse);
}

async function availableDestinations(
  context: AgentRouteContext,
  organizationId: string,
  spaceId: string,
  projectId: string
): Promise<PlatformAgentSessionLogDestination[]> {
  if (!context.dataConnectionStreamKernel) return [];
  const streams = await withTimeout(
    context.dataConnectionStreamKernel.listProjectStreams({ organizationId, spaceId, projectId }),
    STREAM_DESTINATION_LOOKUP_TIMEOUT_MS,
    []
  );
  return streams.filter((stream) => stream.status === "running" && compatibleAgentSessionLogStream(stream)).map((stream) => ({
    kind: "data_connection_stream",
    streamId: stream.streamId,
    projectId: stream.projectId,
    resourceId: stream.resourceId,
    name: stream.name
  }));
}

async function resolveDestination(
  context: AgentRouteContext,
  organizationId: string,
  spaceId: string,
  projectId: string,
  value: unknown
): Promise<PlatformAgentSessionLogDestination | undefined> {
  if (!value) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new HttpRouteError("destination must be an object", 400);
  const streamId = typeof (value as { streamId?: unknown }).streamId === "string"
    ? (value as { streamId: string }).streamId.trim()
    : "";
  if (!streamId) throw new HttpRouteError("destination.streamId is required", 400);
  if (!context.dataConnectionStreamKernel) throw new HttpRouteError("the Data Connection Stream sink is unavailable", 501);
  const stream = (await withTimeout(
    context.dataConnectionStreamKernel.listProjectStreams({ organizationId, spaceId, projectId }),
    STREAM_DESTINATION_LOOKUP_TIMEOUT_MS,
    []
  ))
    .find((candidate) => candidate.streamId === streamId);
  if (!stream) throw new HttpRouteError("session log destination stream was not found in this project", 404);
  if (stream.status !== "running") throw new HttpRouteError("session log destination stream must be running", 409);
  if (!compatibleAgentSessionLogStream(stream)) throw new HttpRouteError("session log destination stream schema is incompatible", 409);
  return {
    kind: "data_connection_stream",
    streamId: stream.streamId,
    projectId: stream.projectId,
    resourceId: stream.resourceId,
    name: stream.name
  };
}

function stringArray(value: unknown, field: string, max: number): string[] {
  if (!Array.isArray(value)) throw new HttpRouteError(`${field} must be an array`, 400);
  const result = value.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean);
  if (result.length !== value.length || result.length > max) throw new HttpRouteError(`${field} contains invalid or too many values`, 400);
  return Array.from(new Set(result));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function requireAgentResourceScope(filters: PlatformProjectContextFilters): PlatformProjectContextFilters {
  if (!filters.projectId || !filters.resourceId || filters.resourceType !== "runtime-agent") {
    throw new HttpRouteError("agent session log export requires projectId, resourceId, and resourceType runtime-agent", 400);
  }
  return filters;
}

function textQuery(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  return value || undefined;
}

function sendNdjson(response: ServerResponse, events: unknown[], agentId: string): void {
  const body = `${events.map((event) => JSON.stringify(event)).join("\n")}${events.length ? "\n" : ""}`;
  const payload = Buffer.from(body, "utf8");
  const safeAgentId = agentId.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || "agent";
  response.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Content-Disposition": `attachment; filename="${safeAgentId}-session-logs.ndjson"`,
    "Cache-Control": "no-store",
    "Content-Length": payload.byteLength
  });
  response.end(payload);
}

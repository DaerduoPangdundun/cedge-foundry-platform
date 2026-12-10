import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentRegistrationRequest
} from "#shared/data-connection";
import {
  createDataConnectionRouteController
} from "../data_connection/routes/route_controller.js";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import {
  requestHttpUrlSchema,
  requestIdSchema,
  requestIsoTimestampSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../http/request_schema.js";
import type { PlatformDataConnectionService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { dataConnectionProjectScope } from "../data_connection/scope/project_scope.js";
import { sendDataConnectionControllerJson } from "./data-connection/data_connection_http_result.js";
import {
  dataConnectionProjectAccessMode,
  dataConnectionSourceAccessMode
} from "./data-connection/data_connection_route_modes.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";
import type { DataConnectionStreamKernel } from "../data_connection/streaming/stream_kernel.js";
import type {
  DataConnectionStreamWorkerRegistry
} from "../data_connection/streaming/stream_worker_registry.js";
import { handleDataConnectionStreamRoutes } from "./data-connection/data_connection_stream_routes.js";
import { handleDataConnectionSourceRoutes } from "./data-connection/data_connection_source_routes.js";
import { handleDataConnectionCatalogRoutes } from "./data-connection/data_connection_catalog_routes.js";
import { handleDataConnectionSyncRoutes } from "./data-connection/data_connection_sync_routes.js";
import { handleDataConnectionMirrorWritebackRoutes } from "./data-connection/data_connection_mirror_writeback_routes.js";
import {
  dataConnectionProjectlessSourceMirrorSummaryRequested,
  dataConnectionSourceMirrorSummaryRequiresExplicitScope,
  handleDataConnectionSourceMirrorRoutes
} from "./data-connection/data_connection_source_mirror_routes.js";

interface DataConnectionRouteContext {
  dataConnection: PlatformDataConnectionService;
  projects?: PlatformProjectService;
  streamKernel?: DataConnectionStreamKernel;
  streamWorkers?: DataConnectionStreamWorkerRegistry;
  auth?: PlatformAuthService;
}

const dataConnectionConnectorDiagnosticSchema = requestStrictObject({
  severity: z.enum(["info", "warning", "error"]),
  code: requestIdSchema,
  message: requestRequiredTextSchema,
  target: requestTextSchema.optional()
});

const dataConnectionConnectorManifestSchema = requestStrictObject({
  id: requestIdSchema,
  sourceTypeId: requestIdSchema,
  name: requestRequiredTextSchema,
  vendor: requestRequiredTextSchema,
  family: requestIdSchema,
  protocol: requestIdSchema,
  version: requestRequiredTextSchema,
  status: z.enum(["generally_available", "beta", "experimental", "planned"]),
  capabilities: requestStringListSchema,
  operations: z.array(z.enum(["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"])).max(32),
  auth: requestStrictObject({
    mode: z.enum(["none", "basic", "api_key", "oauth_client_credentials", "platform_secret", "local_runtime"]),
    secretRefRequired: z.boolean(),
    fields: z.array(requestStrictObject({
      name: requestIdSchema,
      label: requestRequiredTextSchema,
      secret: z.boolean(),
      required: z.boolean(),
      description: requestTextSchema.optional()
    })).max(1_000)
  }),
  runtime: requestStrictObject({
    placement: z.enum(["api_adapter", "connector_package", "connector_service", "external_runtime"]),
    adapterId: requestIdSchema,
    packageName: requestTextSchema.optional(),
    serviceName: requestTextSchema.optional(),
    image: z.string().max(4_096).optional(),
    entrypoint: z.string().max(4_096).optional(),
    notes: z.array(requestTextSchema).max(1_000).optional(),
    artifactTransport: z.literal("platform_blob_ndjson_v1").optional(),
    worker: requestStrictObject({
      type: z.enum(["foundry_worker", "agent_worker", "local_runtime"]),
      isolation: z.enum(["shared_process", "service_process", "job_container"])
    }).optional(),
    network: requestStrictObject({
      egress: z.array(z.enum(["direct_egress", "agent_proxy"])).max(2),
      defaultEgress: z.enum(["direct_egress", "agent_proxy"]).optional(),
      agentProxyRole: z.literal("network_only").optional()
    }).optional()
  }),
  tags: requestStringListSchema,
  configSchema: requestStrictObject({
    version: requestRequiredTextSchema,
    fields: z.array(requestStrictObject({
      name: requestIdSchema,
      type: z.enum(["string", "number", "boolean", "secret", "select", "multiselect"]),
      required: z.boolean(),
      label: requestRequiredTextSchema,
      description: requestTextSchema.optional(),
      options: z.array(requestTextSchema).max(10_000).optional()
    })).max(10_000)
  }).optional(),
  governance: requestStrictObject({
    dataClassification: requestStringListSchema,
    networkPolicy: requestRequiredTextSchema,
    writebackPolicy: requestRequiredTextSchema,
    auditEvents: requestStringListSchema
  })
});

const dataConnectionConnectorAgentRegistrationRequestSchema: z.ZodType<DataConnectionConnectorAgentRegistrationRequest> = requestStrictObject({
  kind: z.literal("data_connection_connector_agent_registration_request"),
  agentId: requestIdSchema,
  displayName: requestRequiredTextSchema,
  topologyMode: z.enum(["local_agent", "lan_service", "reverse_tunnel"]),
  reachability: z.enum(["platform_calls_agent", "agent_calls_platform"]),
  endpoint: requestHttpUrlSchema.optional(),
  tunnelId: requestIdSchema.optional(),
  connectorManifests: z.array(dataConnectionConnectorManifestSchema).max(10_000),
  capabilities: requestStringListSchema,
  claimToken: z.string().min(1).max(32_768).optional(),
  generatedAt: requestIsoTimestampSchema
});

const dataConnectionConnectorAgentHeartbeatRequestSchema: z.ZodType<DataConnectionConnectorAgentHeartbeatRequest> = requestStrictObject({
  kind: z.literal("data_connection_connector_agent_heartbeat_request"),
  agentId: requestIdSchema,
  leaseId: requestIdSchema,
  generatedAt: requestIsoTimestampSchema,
  status: z.enum(["ready", "partial", "blocked", "planned"]),
  connectorIds: requestStringListSchema,
  diagnostics: z.array(dataConnectionConnectorDiagnosticSchema).max(10_000)
});

export async function handleDataConnectionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/data-connection")) {
    return false;
  }

  try {
    const scope = dataConnectionProjectScope({
      ...projectContextFiltersFromUrl(url),
      branchName: url.searchParams.get("branchName"),
      fallbackBranchNames: url.searchParams.getAll("fallbackBranchName")
    });
    const accessMode = dataConnectionProjectAccessMode(request, url);
    if (dataConnectionSourceMirrorSummaryRequiresExplicitScope(url, scope)) {
      throw new HttpRouteError("source mirror summary requires bounded scope or global=true", 400);
    }
    const projectlessSourceMirrorSummary = dataConnectionProjectlessSourceMirrorSummaryRequested(url, scope);
    if (context.auth && !scope.projectId && !projectlessSourceMirrorSummary) {
      throw new HttpRouteError(`data connection ${accessMode} access requires projectId`, 400);
    }
    const access = projectlessSourceMirrorSummary
      ? await requireProjectlessSourceMirrorSummaryAccess(request, context)
      : await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          mode: accessMode,
          area: "data connection"
        });
    const serviceScope = dataConnectionProjectScope({
      ...scope,
      ...access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {}),
      ...(access.actorGroups ? { actorGroups: access.actorGroups } : {}),
      sourceAccessMode: dataConnectionSourceAccessMode(request, url, accessMode)
    });
    const controller = createDataConnectionRouteController(context.dataConnection);
    if (await handleDataConnectionStreamRoutes(request, response, url, {
      dataConnection: context.dataConnection,
      streamKernel: context.streamKernel,
      streamWorkers: context.streamWorkers,
      serviceScope
    })) return true;

    if (await handleDataConnectionSourceRoutes(request, response, url, {
      dataConnection: context.dataConnection,
      projects: context.projects,
      controller,
      serviceScope,
      accessOptions: access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {})
    })) return true;

    if (await handleDataConnectionCatalogRoutes(request, response, url, {
      controller,
      serviceScope,
      ...(access.actor ? { actor: access.actor } : {})
    })) return true;

    if (await handleDataConnectionSourceMirrorRoutes(request, response, url, {
      controller,
      serviceScope,
      ...(access.actor ? { actor: access.actor } : {})
    })) return true;

    if (await handleDataConnectionSyncRoutes(request, response, url, {
      controller,
      serviceScope,
      ...(access.actor ? { actor: access.actor } : {})
    })) return true;

    if (await handleDataConnectionMirrorWritebackRoutes(request, response, url, {
      controller,
      serviceScope,
      ...(access.actor ? { actor: access.actor } : {})
    })) return true;

    if (request.method === "GET" && url.pathname === "/api/data-connection/agents") {
      const cursor = url.searchParams.get("cursor")?.trim();
      if (cursor && cursor.length > 256) throw new HttpRouteError("connector agent cursor is too long", 400);
      sendDataConnectionControllerJson(response, await controller.agents({
        ...serviceScope,
        limit: readPositiveIntegerQueryParam(url, "limit", 100, 200),
        ...(cursor ? { cursor: { agentId: cursor } } : {})
      }));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/data-connection/agents/register") {
      const body = await readJsonBodyWithSchema(request, dataConnectionConnectorAgentRegistrationRequestSchema);
      sendDataConnectionControllerJson(response, await controller.registerAgent(body, serviceScope));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/data-connection/agents/heartbeat") {
      const body = await readJsonBodyWithSchema(request, dataConnectionConnectorAgentHeartbeatRequestSchema);
      sendDataConnectionControllerJson(response, await controller.recordAgentHeartbeat(body, serviceScope));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/data-connection/webhooks") {
      sendDataConnectionControllerJson(response, await controller.webhooks(serviceScope));
      return true;
    }

    sendJson(response, { error: "data connection endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

async function requireProjectlessSourceMirrorSummaryAccess(
  request: IncomingMessage,
  context: DataConnectionRouteContext
) {
  const session = await requireRouteSessionUser(request, context.auth);
  const actorGroups = Array.from(new Set([
    ...(session.principal?.groups ?? []),
    ...(session.user.groups ?? [])
  ].map((group) => group.trim()).filter(Boolean)));
  const tenant = routeSessionTenantScope(session);
  return {
    accessOptions: {
      actor: session.user.userId,
      ...tenant,
      ...(actorGroups.length ? { actorGroups } : {})
    },
    actor: session.user.userId,
    ...(actorGroups.length ? { actorGroups } : {}),
    ...tenant,
    unrestricted: false
  };
}

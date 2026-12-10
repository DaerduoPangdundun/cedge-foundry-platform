import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformAgentCreateRequest,
  PlatformAgentDraftResponse,
  PlatformAgentDeleteResponse,
  PlatformAgentDraftUpdateRequest,
  PlatformAgentLiteAccessResponse,
  PlatformAgentListCursor,
  PlatformAgentListResponse,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentPublishedAppResponse,
  PlatformAgentPublishedAppsResponse,
  PlatformAgentPublishRequest,
  PlatformAgentRuntimeBudgetPolicyResponse,
  PlatformAgentRuntimeBudgetPolicyUpsertRequest,
  PlatformAgentRuntimeDynamicNodeArtifactBodyResponse,
  PlatformAgentRuntimeDynamicNodeArtifactRef,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentTestRunRequest,
  PlatformAgentTestRunResponse,
  PlatformAgentVoiceModeReadinessRequest,
  PlatformAgentVoiceModeReadinessResponse
} from "#shared/agents";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../http/route_helpers.js";
import {
  projectContextFiltersFromUrl,
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../platform/projects/access/project_context_filtering.js";
import {
  summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence
} from "../platform/agents/runtime/platform_agent_runtime_dynamic_subplan.js";
import {
  platformAgentProviderUsageAlertSummary,
  platformAgentProviderUsagePressure
} from "../platform/agents/models/platform_agent_provider_usage_diagnostics.js";
import type { PlatformProjectAccessOptions } from "../platform/projects/platform_project_contract.js";
import { PLATFORM_PERMISSION_AGENT_RUN } from "../platform/identity/platform_auth.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { platformAgentLiteAccessResponse } from "../platform/agents/access/platform_agent_lite_public_access.js";
import { requireAgentTenantScope } from "../platform/agents/access/platform_agent_tenant_scope.js";
import {
  applyAgentResourceScope,
  assertAgentProjectContext,
  currentAgentObjectSecurityContext,
  currentAgentReadFilters,
  type AgentRouteContext,
  requireAgentProjectAccess,
  requireAgentResourceScope,
  streamAgentRuntimeRun,
  withVerifiedAgentProjectAccess,
  withCurrentAgentActor
} from "./agents/agent_route_common.js";
import { handleAgentSessionRoutes } from "./agents/agent_session_routes.js";
import { handleAgentSessionLogRoutes } from "./agents/agent_session_log_routes.js";
import { handleAgentHarnessRoutes } from "./agents/agent_harness_routes.js";
import { handleAgentJobRoutes } from "./agents/agent_job_routes.js";
import { handleAgentRunRoutes } from "./agents/agent_run_routes.js";
import { handleAgentGoalRoutes } from "./agents/agent_goal_routes.js";
import {
  agentCreateRequestBodySchema,
  agentDeleteRequestBodySchema,
  agentDraftUpdateRequestBodySchema,
  agentPublishRequestBodySchema,
  agentRunRequestBodySchema,
  agentRuntimeBudgetPolicyUpsertRequestBodySchema,
  agentVoiceModeReadinessRequestBodySchema
} from "./agents/agent_request_schemas.js";

export { standardAgentRunRequestBody, streamAgentRuntimeRun } from "./agents/agent_route_common.js";

function readStringQueryParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  return value || undefined;
}

function readAgentListCursor(url: URL): PlatformAgentListCursor | undefined {
  const updatedAt = readStringQueryParam(url, "cursorUpdatedAt");
  const agentId = readStringQueryParam(url, "cursorAgentId");
  if (!updatedAt && !agentId) return undefined;
  if (!updatedAt || !agentId || Number.isNaN(Date.parse(updatedAt))) {
    throw new HttpRouteError("agent list cursor requires cursorUpdatedAt and cursorAgentId", 400);
  }
  return { updatedAt, agentId };
}

function requireAgentStudioCreateInstructions(
  request: PlatformAgentCreateRequest
): PlatformAgentCreateRequest {
  if (typeof request.instructions !== "string" || !request.instructions.trim()) {
    throw new HttpRouteError("agent create requires instructions configured in Agent Studio", 400);
  }
  return {
    ...request,
    instructions: request.instructions.trim()
  };
}

async function streamAgentTestRun(
  response: ServerResponse,
  context: AgentRouteContext,
  request: IncomingMessage,
  url: URL,
  agentId: string,
  body: PlatformAgentTestRunRequest,
  projectAccess: import("../platform/projects/platform_project_contract.js").PlatformProjectAccessOptions
): Promise<void> {
  const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
  const authorizedBody = withVerifiedAgentProjectAccess(body, projectAccess);
  await streamAgentRuntimeRun(response, (runtime) => context.agents.testRun(agentId, authorizedBody, {
    objects: context.objects,
    tools: context.tools,
    projectAccess,
    ...objectSecurity
  }, {
    runtime
  }));
}

function requireAgentListScope(filters: PlatformProjectContextFilters): PlatformProjectContextFilters {
  if (!filters.projectId || filters.resourceType !== "runtime-agent") {
    throw new HttpRouteError("agent list requires projectId and resourceType runtime-agent", 400);
  }
  return filters;
}

function agentRuntimeDynamicNodeArtifactBody(
  response: PlatformAgentRuntimeDynamicNodeQueueResponse,
  queueItemId: string
): Pick<PlatformAgentRuntimeDynamicNodeArtifactBodyResponse, "artifactBody" | "bodyKind" | "source"> | null {
  const terminalEvidence = response.terminalEvidence?.find((item) => item.queueItemId === queueItemId);
  if (terminalEvidence) {
    return {
      artifactBody: terminalEvidence,
      bodyKind: "inline_body",
      source: "terminal_evidence"
    };
  }
  const activeQueueItem = response.items.find((item) => item.queueItemId === queueItemId);
  return activeQueueItem
    ? {
        artifactBody: activeQueueItem,
        bodyKind: "inline_body",
        source: "active_queue_item"
      }
    : null;
}

function decodeAgentArtifactUriSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function projectResourceFileIdFromAgentArtifactUri(
  artifactRef: PlatformAgentRuntimeDynamicNodeArtifactRef,
  filters: PlatformProjectContextFilters
): string | null {
  if (!artifactRef.artifactUri.startsWith("project-resource-file:")) return null;
  let url: URL;
  try {
    url = new URL(artifactRef.artifactUri);
  } catch {
    const fileId = artifactRef.artifactUri.slice("project-resource-file:".length).replace(/^\/+/, "").trim();
    return fileId ? decodeAgentArtifactUriSegment(fileId) : null;
  }

  if (url.hostname && url.pathname) {
    const [resourceId, fileId] = url.pathname.split("/").filter(Boolean).map(decodeAgentArtifactUriSegment);
    if (url.hostname !== filters.projectId || resourceId !== filters.resourceId) {
      throw new HttpRouteError("agent artifact project resource scope mismatch", 409);
    }
    return fileId?.trim() || null;
  }

  const scopedFileId = url.hostname || url.pathname.replace(/^\/+/, "");
  return scopedFileId ? decodeAgentArtifactUriSegment(scopedFileId) : null;
}

async function resolveAgentProjectResourceFileArtifactBody(
  context: AgentRouteContext,
  artifactRef: PlatformAgentRuntimeDynamicNodeArtifactRef,
  filters: PlatformProjectContextFilters,
  accessOptions: PlatformProjectAccessOptions
): Promise<unknown | undefined> {
  if (!context.projects || !filters.projectId || !filters.resourceId) return undefined;
  const fileId = projectResourceFileIdFromAgentArtifactUri(artifactRef, filters);
  if (!fileId) return undefined;
  const result = await context.projects.readResourceFile(
    filters.projectId,
    filters.resourceId,
    fileId,
    accessOptions
  );
  if (!result) return undefined;
  return {
    storage: "project_resource_file",
    artifactUri: artifactRef.artifactUri,
    file: result.file,
    contentEncoding: "base64",
    contentBase64: result.content.toString("base64")
  };
}

function filterPublishedAppResponse(
  response: PlatformAgentPublishedAppResponse,
  filters: PlatformProjectContextFilters
): PlatformAgentPublishedAppResponse {
  return response.app && !projectContextMatches(response.app, filters)
    ? { ...response, app: null }
    : response;
}

export async function handleAgentRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AgentRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/agents")) {
    return false;
  }

  try {
  if (url.pathname === "/api/agents") {
      if (request.method === "GET") {
        await requireRouteUser(request, context.auth);
        const filters = requireAgentListScope(await currentAgentReadFilters(request, context.auth, url));
        const access = await requireAgentProjectAccess(request, context, filters, "read");
        const cursor = readAgentListCursor(url);
        const body: PlatformAgentListResponse = await context.agents.list(
          readPositiveIntegerQueryParam(url, "limit", 25),
          { ...filters, ...access.accessOptions, ...(cursor ? { cursor } : {}) }
        );
        sendJson(response, body);
        return true;
      }

      if (request.method === "POST") {
        const body = requireAgentStudioCreateInstructions(
          await readJsonBodyWithSchema(request, agentCreateRequestBodySchema) as PlatformAgentCreateRequest
        );
        const requestedScope = projectContextFiltersFromUrl(url);
        if (requestedScope.resourceId) {
          throw new HttpRouteError("Agent creation no longer accepts a pre-created runtime-agent resource", 409);
        }
        const scopedBody = {
          ...body,
          ...(requestedScope.projectId ? { projectId: requestedScope.projectId } : {})
        };
        const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
        const responseBody: PlatformAgentDraftResponse = await context.agents.create(
          await withCurrentAgentActor(request, context.auth, scopedBody),
          { projectAccess: access.accessOptions }
        );
        sendJson(response, responseBody, 201);
        return true;
      }
    }

    if (url.pathname === "/api/agents/apps" && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentListScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const body: PlatformAgentPublishedAppsResponse = await context.agents.listPublishedApps(
        readPositiveIntegerQueryParam(url, "limit", 25),
        { ...filters, ...access.accessOptions }
      );
      sendJson(response, body);
      return true;
    }

    const runtimeDynamicNodeArtifactRoute = matchRoutePath(url, "/api/agents/runtime-dynamic-node-queue/artifacts/:queueItemId");
    if (runtimeDynamicNodeArtifactRoute && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      if (!context.agents.listRuntimeDynamicNodeQueueItems) {
        throw new HttpRouteError("agent runtime dynamic node queue is not available", 501);
      }
      const body = await context.agents.listRuntimeDynamicNodeQueueItems(
        readPositiveIntegerQueryParam(url, "limit", 500),
        { ...filters, ...access.accessOptions }
      );
      const artifactUri = readStringQueryParam(url, "artifactUri");
      const artifactBody = agentRuntimeDynamicNodeArtifactBody(body, runtimeDynamicNodeArtifactRoute.queueItemId);
      const artifactRef = !artifactBody && artifactUri
        ? {
            artifactUri,
            queueItemId: runtimeDynamicNodeArtifactRoute.queueItemId,
            projectId: filters.projectId,
            resourceId: filters.resourceId,
            resourceType: "runtime-agent" as const
          }
        : undefined;
      const resolvedArtifactBody = artifactRef
        ? context.agentArtifactBodyResolver
          ? await context.agentArtifactBodyResolver(artifactRef, filters, access.accessOptions)
          : await resolveAgentProjectResourceFileArtifactBody(context, artifactRef, filters, access.accessOptions)
        : undefined;
      if (!artifactBody && !artifactRef) throw new HttpRouteError("agent runtime dynamic node artifact body not found", 404);
      const responseBody: PlatformAgentRuntimeDynamicNodeArtifactBodyResponse = {
        ok: true,
        kind: "agent_runtime_dynamic_node_artifact_body",
        generatedAt: new Date().toISOString(),
        queueItemId: runtimeDynamicNodeArtifactRoute.queueItemId,
        projectId: filters.projectId,
        resourceId: filters.resourceId,
        resourceType: "runtime-agent",
        source: artifactBody?.source ?? (resolvedArtifactBody !== undefined ? "artifact_store" : "artifact_ref"),
        bodyKind: artifactBody?.bodyKind ?? (resolvedArtifactBody !== undefined ? "resolved_artifact" : "artifact_ref"),
        ...(artifactBody?.artifactBody ? { artifactBody: artifactBody.artifactBody } : {}),
        ...(resolvedArtifactBody !== undefined ? { artifactBody: resolvedArtifactBody } : {}),
        ...(artifactRef ? { artifactRef } : {})
      };
      sendJson(response, responseBody);
      return true;
    }

    if (url.pathname === "/api/agents/runtime-dynamic-node-queue" && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentListScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      if (!context.agents.listRuntimeDynamicNodeQueueItems) {
        throw new HttpRouteError("agent runtime dynamic node queue is not available", 501);
      }
      const body: PlatformAgentRuntimeDynamicNodeQueueResponse = await context.agents.listRuntimeDynamicNodeQueueItems(
        readPositiveIntegerQueryParam(url, "limit", 50),
        { ...filters, ...access.accessOptions }
      );
      sendJson(response, {
        ...body,
        ...(body.terminalEvidence?.length && !body.terminalEvidenceSummary ? {
          terminalEvidenceSummary: summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence(body.terminalEvidence)
        } : {})
      } satisfies PlatformAgentRuntimeDynamicNodeQueueResponse);
      return true;
    }

    const appRoute = matchRoutePath(url, "/api/agents/apps/:appId");
    if (appRoute && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const body: PlatformAgentPublishedAppResponse = filterPublishedAppResponse(
        await context.agents.getPublishedApp(appRoute.appId, { ...filters, ...access.accessOptions }),
        filters
      );
      sendJson(response, body);
      return true;
    }

    const liteAccessRoute = matchRoutePath(url, "/api/agents/:agentId/lite-access");
    if (liteAccessRoute && request.method === "GET") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_AGENT_RUN,
        "Agent Lite link access requires agent run permission"
      );
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const published = filterPublishedAppResponse(
        await context.agents.getPublishedApp(liteAccessRoute.agentId, { ...filters, ...access.accessOptions }),
        filters
      );
      if (!published.app) {
        throw new HttpRouteError("published Agent app not found", 404);
      }
      const body: PlatformAgentLiteAccessResponse = platformAgentLiteAccessResponse(
        published.app,
        requireAgentTenantScope({ ...filters, ...access.accessOptions })
      );
      sendJson(response, body);
      return true;
    }

    if (await handleAgentSessionRoutes(request, response, url, context)) return true;
    if (await handleAgentSessionLogRoutes(request, response, url, context)) return true;

    const draftRoute = matchRoutePath(url, "/api/agents/:agentId/draft");
    if (draftRoute) {
      const { agentId } = draftRoute;

      if (request.method === "GET") {
        await requireRouteUser(request, context.auth);
        const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
        const access = await requireAgentProjectAccess(request, context, filters, "read");
        const draft = await context.agents.get(agentId, { ...filters, ...access.accessOptions });
        if (!draft) throw new HttpRouteError("agent draft not found", 404);
        assertAgentProjectContext(draft, filters);
        const body: PlatformAgentDraftResponse = {
          ok: true,
          kind: "agent_draft",
          generatedAt: new Date().toISOString(),
          draft
        };
        sendJson(response, body);
        return true;
      }

      if (request.method === "PUT" || request.method === "POST") {
        const body = await readJsonBodyWithSchema(request, agentDraftUpdateRequestBodySchema) as PlatformAgentDraftUpdateRequest;
        const routedBody = await withCurrentAgentActor(request, context.auth, body);
        const scopedBody = applyAgentResourceScope(url, routedBody);
        const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
        const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
        const responseBody: PlatformAgentDraftResponse = await context.agents.update(agentId, scopedBody, {
          objects: context.objects,
          tools: context.tools,
          logic: context.logic,
          projectAccess: access.accessOptions,
          ...objectSecurity
        });
        sendJson(response, responseBody);
        return true;
      }

      if (request.method === "DELETE") {
        if (!context.agents.deleteAgent) throw new HttpRouteError("Agent lifecycle deletion is unavailable", 501);
        const body = await readJsonBodyWithSchema(request, agentDeleteRequestBodySchema);
        const routedBody = await withCurrentAgentActor(request, context.auth, body);
        const scopedBody = applyAgentResourceScope(url, routedBody);
        const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
        const responseBody: PlatformAgentDeleteResponse = await context.agents.deleteAgent(
          agentId,
          withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
        );
        sendJson(response, responseBody);
        return true;
      }
    }

    const voiceModeReadinessRoute = matchRoutePath(url, "/api/agents/:agentId/voice-mode/readiness");
    if (voiceModeReadinessRoute && request.method === "POST") {
      const routedBody = await withCurrentAgentActor<PlatformAgentVoiceModeReadinessRequest>(
        request,
        context.auth,
        await readJsonBodyWithSchema(request, agentVoiceModeReadinessRequestBodySchema) as PlatformAgentVoiceModeReadinessRequest
      );
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "read");
      if (!context.agents.getVoiceModeReadiness) {
        throw new HttpRouteError("agent voice mode readiness is not available", 501);
      }
      const responseBody: PlatformAgentVoiceModeReadinessResponse = await context.agents.getVoiceModeReadiness(
        voiceModeReadinessRoute.agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
        await currentAgentObjectSecurityContext(request, url, context)
      );
      sendJson(response, responseBody);
      return true;
    }

    const voiceMediaRoute = matchRoutePath(url, "/api/agents/:agentId/voice-media");
    if (voiceMediaRoute && request.method === "GET") {
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      const draft = await context.agents.get(voiceMediaRoute.agentId, { ...filters, ...access.accessOptions });
      if (!draft) throw new HttpRouteError("agent draft not found", 404);
      assertAgentProjectContext(draft, filters);
      const blobRef = readStringQueryParam(url, "blobRef");
      if (!blobRef || !/^[a-z0-9]+:\/\/platform-blobs\/[A-Za-z0-9_.-]+\/aip-media\/[a-f0-9]{64}$/.test(blobRef)) {
        throw new HttpRouteError("invalid voice media reference", 400);
      }
      if (!context.readVoiceMedia) throw new HttpRouteError("agent voice media is not available", 501);
      const content = await context.readVoiceMedia(blobRef);
      const contentType = readStringQueryParam(url, "contentType") ?? "audio/wav";
      if (!/^audio\/[A-Za-z0-9.+-]+$/.test(contentType)) throw new HttpRouteError("invalid voice media content type", 400);
      response.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": String(content.byteLength),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(content);
      return true;
    }

    const publishRoute = matchRoutePath(url, "/api/agents/:agentId/publish");
    if (publishRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, agentPublishRequestBodySchema) as PlatformAgentPublishRequest;
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
      const responseBody: PlatformAgentDraftResponse = await context.agents.publish(publishRoute.agentId, scopedBody, {
        objects: context.objects,
        tools: context.tools,
        logic: context.logic,
        projectAccess: access.accessOptions,
        ...objectSecurity
      });
      sendJson(response, responseBody);
      return true;
    }

    const testRunStreamRoute = matchRoutePath(url, "/api/agents/:agentId/test-run/stream");
    if (testRunStreamRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, agentRunRequestBodySchema) as PlatformAgentTestRunRequest;
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      await streamAgentTestRun(
        response,
        context,
        request,
        url,
        testRunStreamRoute.agentId,
        scopedBody,
        access.accessOptions
      );
      return true;
    }

    const testRunRoute = matchRoutePath(url, "/api/agents/:agentId/test-run");
    if (testRunRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, agentRunRequestBodySchema) as PlatformAgentTestRunRequest;
      const routedBody = await withCurrentAgentActor(request, context.auth, body);
      const scopedBody = applyAgentResourceScope(url, routedBody);
      const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
      const objectSecurity = await currentAgentObjectSecurityContext(request, url, context);
      const responseBody: PlatformAgentTestRunResponse = await context.agents.testRun(
        testRunRoute.agentId,
        withVerifiedAgentProjectAccess(scopedBody, access.accessOptions),
        {
          objects: context.objects,
          tools: context.tools,
          logic: context.logic,
          projectAccess: access.accessOptions,
          ...objectSecurity
        }
      );
      sendJson(response, responseBody);
      return true;
    }

    const providerUsageAlertsRoute = matchRoutePath(url, "/api/agents/:agentId/provider-usage/alerts");
    if (providerUsageAlertsRoute && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      if (!context.agents.listProviderUsageAlerts) {
        throw new HttpRouteError("agent provider usage alerts are not available", 501);
      }
      const responseBody: PlatformAgentProviderUsageAlertsResponse = await context.agents.listProviderUsageAlerts(
        providerUsageAlertsRoute.agentId,
        readPositiveIntegerQueryParam(url, "limit", 20),
        withVerifiedAgentProjectAccess(filters, access.accessOptions)
      );
      sendJson(response, {
        ...responseBody,
        summary: responseBody.summary ?? platformAgentProviderUsageAlertSummary(responseBody.alerts)
      } satisfies PlatformAgentProviderUsageAlertsResponse);
      return true;
    }

    const providerUsageRoute = matchRoutePath(url, "/api/agents/:agentId/provider-usage");
    if (providerUsageRoute && request.method === "GET") {
      const user = await requireRouteUser(request, context.auth);
      const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
      const access = await requireAgentProjectAccess(request, context, filters, "read");
      if (!context.agents.getProviderUsageSnapshot) {
        throw new HttpRouteError("agent provider usage snapshot is not available", 501);
      }
      const responseBody: PlatformAgentProviderUsageSnapshotResponse = await context.agents.getProviderUsageSnapshot(
        providerUsageRoute.agentId,
        withVerifiedAgentProjectAccess(filters, access.accessOptions),
        {
          userId: user.userId,
          organizationId: user.organizationId
        }
      );
      sendJson(response, {
        ...responseBody,
        pressure: responseBody.pressure ?? platformAgentProviderUsagePressure(responseBody.windows)
      } satisfies PlatformAgentProviderUsageSnapshotResponse);
      return true;
    }

    const runtimeBudgetPolicyRoute = matchRoutePath(url, "/api/agents/:agentId/runtime-budget-policy");
    if (runtimeBudgetPolicyRoute) {
      if (request.method === "GET") {
        await requireRouteUser(request, context.auth);
        const filters = requireAgentResourceScope(await currentAgentReadFilters(request, context.auth, url));
        const access = await requireAgentProjectAccess(request, context, filters, "read");
        if (!context.agents.getRuntimeBudgetPolicy) {
          throw new HttpRouteError("agent runtime budget policy is not available", 501);
        }
        const responseBody: PlatformAgentRuntimeBudgetPolicyResponse = await context.agents.getRuntimeBudgetPolicy(
          runtimeBudgetPolicyRoute.agentId,
          withVerifiedAgentProjectAccess(filters, access.accessOptions)
        );
        sendJson(response, responseBody);
        return true;
      }
      if (request.method === "PUT" || request.method === "POST") {
        const body = await readJsonBodyWithSchema(request, agentRuntimeBudgetPolicyUpsertRequestBodySchema) as PlatformAgentRuntimeBudgetPolicyUpsertRequest;
        const routedBody = await withCurrentAgentActor(request, context.auth, body);
        const scopedBody = applyAgentResourceScope(url, routedBody);
        const access = await requireAgentProjectAccess(request, context, scopedBody, "write");
        if (!context.agents.upsertRuntimeBudgetPolicy) {
          throw new HttpRouteError("agent runtime budget policy is not available", 501);
        }
        const responseBody: PlatformAgentRuntimeBudgetPolicyResponse = await context.agents.upsertRuntimeBudgetPolicy(
          runtimeBudgetPolicyRoute.agentId,
          withVerifiedAgentProjectAccess(scopedBody, access.accessOptions)
        );
        sendJson(response, responseBody);
        return true;
      }
    }

    if (await handleAgentGoalRoutes(request, response, url, context)) return true;
    if (await handleAgentJobRoutes(request, response, url, context)) return true;

    if (await handleAgentHarnessRoutes(request, response, url, context)) return true;

    if (await handleAgentRunRoutes(request, response, url, context)) return true;

    sendJson(response, { error: "agent endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

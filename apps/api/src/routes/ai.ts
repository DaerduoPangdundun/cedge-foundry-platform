import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AiScenarioRunRecordResponse,
  AiScenarioRunRequest,
  AiScenarioRunsResponse
} from "#shared/ai";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import type { PlatformAiService, PlatformIdentityService, PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { validateAiScenarioRunTarget } from "../platform/scenarios/scenario_run_target_validation.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import {
  requestIdSchema,
  requestJsonObjectSchema,
  requestNonNegativeIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestUnknownObjectSchema
} from "../http/request_schema.js";
import { savedObjectSetTargetPolicy } from "../core/runtime/runtime_env.js";
import { routeObjectReadAccessRequest, routeObjectSetPrincipal } from "./access/route_object_set_principal.js";
import { requireRoutePermission } from "./route_auth.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";

interface AiRouteContext {
  ai: PlatformAiService;
  objects?: PlatformObjectService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const aiScenarioExecutionTargetSchema = z.discriminatedUnion("kind", [
  requestStrictObject({
    kind: z.literal("free_text"),
    target: requestRequiredTextSchema
  }),
  requestStrictObject({
    kind: z.literal("saved_object_set"),
    savedObjectSetId: requestIdSchema,
    objectTypeId: requestIdSchema.optional(),
    name: requestRequiredTextSchema.optional(),
    total: requestNonNegativeIntegerSchema,
    objectIdPreview: z.array(requestIdSchema).max(10_000),
    objectPreview: z.array(requestStrictObject({
      objectTypeId: requestIdSchema,
      objectId: requestIdSchema,
      displayName: requestRequiredTextSchema.optional(),
      properties: requestUnknownObjectSchema.optional(),
      source: requestStrictObject({
        sourceSystem: requestIdSchema.optional(),
        dataSourceId: requestIdSchema.optional(),
        recordId: requestIdSchema.optional()
      }).optional()
    })).max(1_000).optional(),
    membershipVersion: requestIdSchema.optional(),
    savedAt: requestRequiredTextSchema.max(64).optional(),
    securityPolicyId: requestIdSchema.optional()
  })
]);

const aiScenarioRunRequestSchema = requestStrictObject({
  scenarioId: requestIdSchema,
  target: requestRequiredTextSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  executionTarget: aiScenarioExecutionTargetSchema.optional(),
  payload: requestJsonObjectSchema.optional(),
  persist: z.boolean().optional()
}) satisfies z.ZodType<AiScenarioRunRequest>;

async function requireAiReadScope(
  request: IncomingMessage,
  url: URL,
  context: AiRouteContext,
  filters: PlatformProjectContextFilters,
  area: "ai design" | "ai scenarios",
  permissionMessage: string
): Promise<PlatformProjectContextFilters & PlatformTenantScope> {
  if (filters.projectId) {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: "read",
      area
    });
    return { ...filters, organizationId: access.organizationId, spaceId: access.spaceId };
  }
  await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_PLATFORM_ADMIN, permissionMessage);
  const tenant = await routeObjectReadAccessRequest(request, url, context);
  return { ...filters, organizationId: tenant.organizationId, spaceId: tenant.spaceId };
}

export async function handleAiRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AiRouteContext
): Promise<boolean> {
  const { ai } = context;
  if (!url.pathname.startsWith("/api/ai")) {
    return false;
  }

  if (request.method === "GET" && url.pathname === "/api/ai/design") {
    const filters = projectContextFiltersFromUrl(url);
    const scope = await requireAiReadScope(request, url, context, filters, "ai design", "global AI design requires platform admin permission");
    sendJson(response, await ai.design(scope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ai/scenarios") {
    const filters = projectContextFiltersFromUrl(url);
    const scope = await requireAiReadScope(request, url, context, filters, "ai scenarios", "global AI scenarios require platform admin permission");
    sendJson(response, await ai.scenarios(scope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ai/scenario-runs") {
    const filters = projectContextFiltersFromUrl(url);
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: filters,
      mode: "read",
      area: "ai scenario runs"
    });
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: AiScenarioRunsResponse = {
      runs: await ai.listRuns(limit, {
        ...filters,
        ...access.accessOptions
      })
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ai/scenario-runs") {
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "write",
        area: "ai scenario runs"
      });
      const body = await readJsonBodyWithSchema(request, aiScenarioRunRequestSchema);
      const scenario = await ai.scenario(body.scenarioId, {
        ...filters,
        organizationId: access.organizationId,
        spaceId: access.spaceId
      });
      if (!scenario) {
        sendJson(response, { error: "unknown ai scenario" }, 404);
        return true;
      }
      const targetPolicy = savedObjectSetTargetPolicy();
      const validation = await validateAiScenarioRunTarget(body, scenario.scenario, {
        objects: context.objects,
        principal: await routeObjectSetPrincipal(request, url, context),
        requireSavedObjectSet: targetPolicy.requireSavedObjectSet
      });
      if (!validation.ok) {
        sendJson(response, { error: "invalid scenario run target", validation, targetPolicy }, 422);
        return true;
      }
      const result = await ai.runScenario({
        ...body,
        ...filters,
        ...access.accessOptions,
        ...(access.actor ? { requestedBy: access.actor } : {}),
        target: validation.target,
        executionTarget: validation.executionTarget
      });
      sendJson(response, { ...result, validation, targetPolicy });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const aiScenarioRunRoute = matchRoutePath(url, "/api/ai/scenario-runs/:runId");
  if (request.method === "GET" && aiScenarioRunRoute) {
    try {
      const filters = projectContextFiltersFromUrl(url);
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "ai scenario runs"
      });
      const body: AiScenarioRunRecordResponse = {
        run: await ai.getRun(aiScenarioRunRoute.runId, {
          ...filters,
          ...access.accessOptions
        })
      };
      sendJson(response, body);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const aiScenarioRoute = matchRoutePath(url, "/api/ai/scenarios/:scenarioId");
  if (request.method === "GET" && aiScenarioRoute) {
    const filters = projectContextFiltersFromUrl(url);
    const scope = await requireAiReadScope(request, url, context, filters, "ai scenarios", "global AI scenarios require platform admin permission");
    const { scenarioId } = aiScenarioRoute;
    const scenario = await ai.scenario(scenarioId, scope);
    if (!scenario) {
      sendJson(response, { error: "unknown ai scenario" }, 404);
      return true;
    }
    sendJson(response, scenario);
    return true;
  }

  return false;
}

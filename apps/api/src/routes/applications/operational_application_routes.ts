import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestJsonObjectSchema,
  requestLongTextSchema,
  requestStrictObject
} from "../../http/request_schema.js";
import type {
  PlatformOperationalApplicationAwarenessFocus,
  PlatformOperationalApplicationRuntimeManifest
} from "#shared/applications";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformToolService,
  PlatformWriteProposalService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_AGENT_RUN } from "../../platform/identity/platform_auth.js";
import { projectContextFiltersFromUrl, type PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode
} from "../access/route_project_access.js";
import { buildOperationalApplicationBootstrap } from "../../platform/applications/operational/platform_operational_application_runtime.js";
import { buildOperationalApplicationSituation } from "../../platform/applications/operational/platform_operational_application_situation.js";
import { buildOperationalApplicationDecisions } from "../../platform/applications/operational/platform_operational_application_decisions.js";
import { buildOperationalApplicationActivity } from "../../platform/applications/operational/platform_operational_application_activity.js";
import {
  OperationalApplicationAwarenessError,
  parseOperationalApplicationAwarenessRunRequest,
  runOperationalApplicationAwareness
} from "../../platform/applications/operational/platform_operational_application_awareness.js";
import {
  OperationalApplicationSituationScopeError,
  parseOperationalApplicationSituationScopePreviewRequest,
  previewOperationalApplicationSituationScope
} from "../../platform/applications/operational/platform_operational_application_situation_scope.js";
import { routeObjectReadAccessRequest } from "../access/route_object_set_principal.js";
import { requireRoutePermission } from "../route_auth.js";
import { withCurrentAgentActor } from "../agents/agent_route_common.js";

export interface OperationalApplicationRouteContext {
  applications: PlatformApplicationRegistryService;
  agents?: PlatformAgentStudioService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  tools?: PlatformToolService;
  logic?: PlatformLogicService;
  proposals?: PlatformWriteProposalService;
  persistence?: PlatformPersistenceService;
  capabilityAvailable?: (capabilityId: string) => boolean;
  persistenceNamespace?: string;
  operationalRefreshIntervalMs?: number;
  operationalSceneReadPolicy?: PlatformOperationalApplicationRuntimeManifest["sceneReadPolicy"];
  situationScopePreview?: typeof previewOperationalApplicationSituationScope;
}

const operationalApplicationAwarenessRunRequestBodySchema = requestStrictObject({
  focus: requestJsonObjectSchema.optional(),
  situationScope: requestJsonObjectSchema.optional(),
  mapContext: requestJsonObjectSchema.optional(),
  input: requestLongTextSchema.optional(),
  conversationId: requestIdSchema.optional(),
  conversationHistory: z.array(requestJsonObjectSchema).max(10_000).optional()
}).refine((value) => Boolean(value.focus) !== Boolean(value.situationScope), "exactly one of focus or situationScope is required");

const operationalApplicationSituationScopePreviewRequestBodySchema = requestStrictObject({
  scope: requestJsonObjectSchema
});

export interface OperationalApplicationProjectAccess {
  accessOptions: {
    organizationId?: string;
    spaceId?: string;
  };
}

export interface OperationalApplicationRouteDependencies {
  requireApplicationProjectAccess(
    request: IncomingMessage,
    context: OperationalApplicationRouteContext,
    scope: PlatformProjectContextFilters,
    mode?: RouteProjectAccessMode
  ): Promise<OperationalApplicationProjectAccess>;
  applicationRouteTenant(access: PlatformProjectAccessOptions): PlatformProjectAccessOptions;
  optionalQueryValue(url: URL, name: string): string | undefined;
}

export async function handleOperationalApplicationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: OperationalApplicationRouteContext,
  dependencies: OperationalApplicationRouteDependencies
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/operational-apps")) return false;

  const {
    requireApplicationProjectAccess,
    applicationRouteTenant,
    optionalQueryValue
  } = dependencies;

  try {
    const awarenessRoute = matchRoutePath(url, "/api/operational-apps/:appId/awareness-runs");
    if (awarenessRoute && request.method === "POST") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_AGENT_RUN,
        "Gotham awareness runs require agent run permission"
      );
      if (!context.agents || !context.objects) {
        throw new HttpRouteError(
          "Gotham awareness requires the Agent Studio and governed Object runtimes.",
          503
        );
      }
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(
        request,
        context,
        filters,
        "write"
      );
      const objectSetAccess = await routeObjectReadAccessRequest(request, url, context);
      const requestBody = parseOperationalApplicationAwarenessRunRequest(await readJsonBodyWithSchema(request, operationalApplicationAwarenessRunRequestBodySchema));
      const body = await withCurrentAgentActor(
        request,
        context.auth,
        { ...requestBody, actor: undefined }
      );
      const abortController = new AbortController();
      const abortForClosedRequest = () => {
        if (!abortController.signal.aborted) {
          abortController.abort(new Error("Gotham awareness request closed before completion."));
        }
      };
      request.once("aborted", abortForClosedRequest);
      response.once("close", abortForClosedRequest);
      try {
        sendJson(response, await runOperationalApplicationAwareness({
          applicationId: awarenessRoute.appId,
          applications: context.applications,
          agents: context.agents,
          filters: {
            ...filters,
            projectId: filters.projectId!,
            ...applicationRouteTenant(projectAccess.accessOptions)
          },
          request: body,
          ontology: context.ontology,
          objects: context.objects,
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          tools: context.tools,
          logic: context.logic,
          persistence: context.persistence,
          objectSetAccess,
          persistenceNamespace: context.persistenceNamespace,
          runtimeHooks: { signal: abortController.signal },
          situationScopePreview: context.situationScopePreview
        }));
      } finally {
        request.off("aborted", abortForClosedRequest);
        response.off("close", abortForClosedRequest);
      }
      return true;
    }

    const activityRoute = matchRoutePath(url, "/api/operational-apps/:appId/activity");
    if (activityRoute && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      const objectSetAccess = context.objects || context.actions
        ? await routeObjectReadAccessRequest(request, url, context)
        : undefined;
      sendJson(response, await buildOperationalApplicationActivity(
        context.applications,
        activityRoute.appId,
        { ...filters, projectId: filters.projectId!, ...applicationRouteTenant(projectAccess.accessOptions) },
        {
          ontology: context.ontology,
          objects: context.objects,
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          proposals: context.proposals,
          persistence: context.persistence,
          persistenceNamespace: context.persistenceNamespace,
          objectSetAccess,
          projectAccess: projectAccess.accessOptions,
          limitPerSource: readPositiveIntegerQueryParam(url, "limitPerSource", 25),
          proposalLimit: readPositiveIntegerQueryParam(url, "proposalLimit", 50),
          activityLimit: readPositiveIntegerQueryParam(url, "limit", 100),
          activityFrom: optionalQueryValue(url, "from"),
          activityTo: optionalQueryValue(url, "to"),
          activityCursor: optionalQueryValue(url, "cursor")
        }
      ));
      return true;
    }

    const decisionsRoute = matchRoutePath(url, "/api/operational-apps/:appId/decisions");
    if (decisionsRoute && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const at = optionalQueryValue(url, "at");
      const focus = operationalApplicationFocusFromUrl(url);
      if (at && focus) {
        throw new HttpRouteError(
          "Focused current decisions cannot be combined with 'at'; use an unscoped historical decision projection.",
          400
        );
      }
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      const objectSetAccess = await routeObjectReadAccessRequest(request, url, context);
      sendJson(response, await buildOperationalApplicationDecisions(
        context.applications,
        decisionsRoute.appId,
        { ...filters, projectId: filters.projectId!, ...applicationRouteTenant(projectAccess.accessOptions) },
        {
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          persistence: context.persistence,
          persistenceNamespace: context.persistenceNamespace,
          proposals: context.proposals,
          objectSetAccess,
          projectAccess: projectAccess.accessOptions,
          proposalLimit: readPositiveIntegerQueryParam(url, "limit", 50),
          historyEventLimit: readPositiveIntegerQueryParam(url, "historyLimit", 5_000),
          focus,
          at
        }
      ));
      return true;
    }

    const situationRoute = matchRoutePath(url, "/api/operational-apps/:appId/situation");
    if (situationRoute && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const at = optionalQueryValue(url, "at");
      const focus = operationalApplicationFocusFromUrl(url);
      if (at && focus) {
        throw new HttpRouteError(
          "Focused current situation cannot be combined with 'at'; use the historical ObjectSet frame endpoint.",
          400
        );
      }
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      const objectSetAccess = context.objects
        ? await routeObjectReadAccessRequest(request, url, context)
        : undefined;
      sendJson(response, await buildOperationalApplicationSituation(
        context.applications,
        situationRoute.appId,
        { ...filters, projectId: filters.projectId!, ...applicationRouteTenant(projectAccess.accessOptions) },
        {
          ontology: context.ontology,
          foundryConfig: context.foundryConfig,
          persistence: context.persistence,
          objects: context.objects,
          objectSetAccess,
          limitPerSource: readPositiveIntegerQueryParam(url, "limitPerSource", 25),
          focus,
          at
        }
      ));
      return true;
    }

    const situationScopePreviewRoute = matchRoutePath(
      url,
      "/api/operational-apps/:appId/situation-scope-preview"
    );
    if (situationScopePreviewRoute && request.method === "POST") {
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      assertSituationScopePreviewQuery(url);
      const objectSetAccess = await routeObjectReadAccessRequest(request, url, context);
      const { scope } = parseOperationalApplicationSituationScopePreviewRequest(
        await readJsonBodyWithSchema(request, operationalApplicationSituationScopePreviewRequestBodySchema)
      );
      const preview = context.situationScopePreview ?? previewOperationalApplicationSituationScope;
      sendJson(response, await preview(
        context.applications,
        situationScopePreviewRoute.appId,
        {
          ...filters,
          projectId: filters.projectId!,
          ...applicationRouteTenant(projectAccess.accessOptions)
        },
        scope,
        {
          ontology: context.ontology,
          objects: context.objects,
          foundryConfig: context.foundryConfig,
          persistence: context.persistence,
          objectSetAccess
        }
      ));
      return true;
    }

    const bootstrapRoute = matchRoutePath(url, "/api/operational-apps/:appId/bootstrap");
    if (bootstrapRoute && request.method === "GET") {
      const filters = projectContextFiltersFromUrl(url);
      const projectAccess = await requireApplicationProjectAccess(request, context, filters);
      const objectSetAccess = context.objects || context.actions
        ? await routeObjectReadAccessRequest(request, url, context)
        : undefined;
      sendJson(response, await buildOperationalApplicationBootstrap(
        context.applications,
        bootstrapRoute.appId,
        { ...filters, projectId: filters.projectId!, ...applicationRouteTenant(projectAccess.accessOptions) },
        {
          ontology: context.ontology,
          objects: context.objects,
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          tools: context.tools,
          objectSetAccess,
          capabilityAvailable: context.capabilityAvailable,
          refreshIntervalMs: context.operationalRefreshIntervalMs,
          sceneReadPolicy: context.operationalSceneReadPolicy
        }
      ));
      return true;
    }

    sendJson(response, { error: "application endpoint not found" }, 404);
    return true;
  } catch (error) {
    if (response.destroyed || response.writableEnded) return true;
    if (error instanceof OperationalApplicationAwarenessError) {
      sendRouteError(response, new HttpRouteError(error.message, error.statusCode));
      return true;
    }
    if (error instanceof OperationalApplicationSituationScopeError) {
      sendRouteError(response, new HttpRouteError(error.message, error.statusCode));
      return true;
    }
    sendRouteError(response, error);
    return true;
  }
}

function assertSituationScopePreviewQuery(url: URL): void {
  const allowed = new Set(["projectId", "resourceId", "resourceType"]);
  const counts = new Map<string, number>();
  for (const [key] of url.searchParams) {
    if (!allowed.has(key)) {
      throw new HttpRouteError(`Situation scope preview does not accept query parameter '${key}'.`, 400);
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicate = [...counts.entries()].find(([, count]) => count > 1)?.[0];
  if (duplicate) {
    throw new HttpRouteError(`Situation scope preview query parameter '${duplicate}' must not be repeated.`, 400);
  }
}

export function operationalApplicationFocusFromUrl(
  url: URL
): PlatformOperationalApplicationAwarenessFocus | undefined {
  const objectSetId = optionalQueryValue(url, "focusObjectSetId");
  const objectTypeId = optionalQueryValue(url, "focusObjectTypeId");
  const objectId = optionalQueryValue(url, "focusObjectId");
  if (!objectSetId && !objectTypeId && !objectId) return undefined;
  if (!objectTypeId || !objectId) {
    throw new HttpRouteError(
      "focusObjectTypeId and focusObjectId must be provided together; focusObjectSetId is optional.",
      400
    );
  }
  if ([objectSetId, objectTypeId, objectId].some((value) => (value?.length ?? 0) > 1_000)) {
    throw new HttpRouteError("Operational application focus values must not exceed 1000 characters.", 400);
  }
  return {
    ...(objectSetId ? { objectSetId } : {}),
    objectTypeId,
    objectId
  };
}

function optionalQueryValue(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  return value || undefined;
}

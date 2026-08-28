import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformObjectRecordResponse,
  PlatformObjectSecurityExplainResponse
} from "#shared/objects";
import type { DeveloperApplicationVerifiedContext } from "#shared/developer-applications";
import { readBody, sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, sendRouteError } from "../http/route_helpers.js";
import {
  emptyObjectProviderRegistry,
  MAX_OBJECT_RECORD_PAGE_LIMIT,
  objectHistoryRouteOptions,
  objectQueryRouteRequest,
  ObjectRouteError,
  objectSearchRouteRequest,
  readMapChoroplethRequestBody,
  readObjectAggregationRequestBody,
  readObjectRecordPageRequestBody,
  readObjectSetPolicyRequestBody,
  readQueryRequestBody,
} from "../platform/objects/route_model.js";
import {
  objectSetPolicyRegistryResponse,
  principalCanManageObjectSetPolicies
} from "../platform/objects/platform_object_set_policies.js";
import { projectPlatformObjectQueryTimeSeries } from "../platform/objects/platform_object_time_series_projection.js";
import type {
  PlatformIdentityService,
  PlatformFoundryConfigService,
  PlatformObjectProviderRegistryScope,
  PlatformObjectSetAccessMode,
  PlatformObjectService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import {
  bindRouteObjectDatasourceAccess,
  routeObjectReadAccessRequest,
  routeObjectSetAccessRequest,
  routeObjectSetPrincipal
} from "./route_object_set_principal.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  requireRouteUser,
  routeSessionTenantScope
} from "./route_auth.js";
import { requireRouteProjectAccess } from "./route_project_access.js";
import { resolveRouteOntologyProjectAccess } from "./ontology/ontology_project_access.js";
import { platformObjectQueryKernelReadModel } from "../platform/objects/platform_object_query.js";
import {
  rejectApplicationTokenForUnsupportedRoute,
  requestHasApplicationToken,
  requireApplicationRestriction
} from "./application_restrictions.js";
import {
  decodePlatformObjectTileBindingSet,
  platformObjectTileCacheControl
} from "../platform/objects/platform_object_tiles.js";
import { recordOntologyUsage } from "../ontology/manager/ontology_manager_experience.js";
import { handleObjectSetGovernanceRoutes } from "./object_set_governance_routes.js";
import { handleObjectLinkRoutes } from "./object_link_routes.js";
import { handleObjectSetRoutes } from "./object_set_routes.js";
import {
  queryValidatedDraftObjectPreviewPage,
  ValidatedDraftObjectPreviewError
} from "../platform/objects/platform_validated_draft_object_preview.js";

interface ObjectRouteContext {
  objects: PlatformObjectService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  developerApplications?: DeveloperApplicationService;
  persistence?: PlatformPersistenceService;
  foundryConfig?: PlatformFoundryConfigService;
  ontology?: PlatformOntologyService;
  namespace?: string;
}

export async function handleObjectRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ObjectRouteContext
): Promise<boolean> {
  const { objects } = context;

  try {
    if (requestHasApplicationToken(request) && !supportsApplicationToken(request, url)) {
      rejectApplicationTokenForUnsupportedRoute(request, "application token cannot access this Objects endpoint");
    }
    if (await handleObjectSetGovernanceRoutes(request, response, url, context, {
      requireObjectScopeAccess,
      requireObjectApplicationAccess,
      objectRouteScopeFromUrl,
      objectRecordBody,
      optionalBodyString,
      requiredBodyString
    })) return true;
    if (await handleObjectLinkRoutes(request, response, url, context, {
      requireObjectScopeAccess,
      objectRouteScopeFromUrl
    })) return true;
    if (await handleObjectSetRoutes(request, response, url, context, {
      requireObjectScopeAccess
    })) return true;
    if (request.method === "GET" && url.pathname === "/api/objects") {
      await requireObjectScopeAccess(request, url, context, "read");
      const query = objectQueryRouteRequest(url);
      const application = await requireObjectApplicationAccess(request, url, context, "objects.query", query.objectTypeId);
      const result = projectPlatformObjectQueryTimeSeries(await objects.query(
        query,
        await routeObjectReadAccessRequest(request, url, context)
      ), query.timeSeriesBuckets);
      sendJson(response, result);
      await recordObjectUsageBestEffort(request, context, url, query.objectTypeId, application);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/objects/search") {
      await requireObjectScopeAccess(request, url, context, "read");
      sendJson(response, await objects.query(
        objectSearchRouteRequest(url),
        await routeObjectReadAccessRequest(request, url, context)
      ));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/objects/providers") {
      await requireObjectScopeAccess(request, url, context, "read");
      const access = await routeObjectReadAccessRequest(request, url, context);
      sendJson(response, objects.providers
        ? await objects.providers(objectProviderRegistryScopeFromUrl(url), access)
        : emptyObjectProviderRegistry());
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/object-sets/policy-groups") {
      await requireObjectSetPolicyManagement(request, url, context);
      if (!context.auth?.listProjectPrincipals) {
        throw new ObjectRouteError("saved ObjectSet policy group directory is unavailable", 503);
      }
      const actor = await requireRouteUser(request, context.auth);
      sendJson(response, await context.auth.listProjectPrincipals(actor, {
        limit: 100,
        principalType: "group",
        ...(url.searchParams.get("cursor")?.trim() ? { cursor: url.searchParams.get("cursor")!.trim() } : {})
      }));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/object-sets/policies") {
      await requireObjectSetPolicyManagement(request, url, context);
      sendJson(response, objects.listObjectSetPolicies
        ? await objects.listObjectSetPolicies(await routeObjectSetAccessRequest(request, url, "read", context))
        : objectSetPolicyRegistryResponse());
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/object-sets/policies") {
      if (!objects.saveObjectSetPolicy) throw new ObjectRouteError("saved ObjectSet policies are not supported", 501);
      const principal = await routeObjectSetPrincipal(request, url, context);
      if (!principalCanManageObjectSetPolicies(principal)) {
        throw new ObjectRouteError("saved ObjectSet policy write access denied", 403);
      }
      const policyRequest = readObjectSetPolicyRequestBody(await readBody(request));
      if (policyRequest.groupIds?.length) {
        const actor = await requireRouteUser(request, context.auth);
        if (!context.auth?.validateObjectSecurityReferences) {
          throw new ObjectRouteError("Saved ObjectSet group reference validation is unavailable", 503);
        }
        const validation = await context.auth.validateObjectSecurityReferences({
          userIds: [],
          groupIds: policyRequest.groupIds,
          roleIds: [],
          permissionIds: []
        }, actor);
        const invalidGroups = [...validation.unknownGroupIds, ...validation.disabledGroupIds];
        if (invalidGroups.length) {
          throw new ObjectRouteError(
            `Saved ObjectSet policy group references are invalid: ${invalidGroups.join(", ")}`,
            409
          );
        }
      }
      sendJson(response, await objects.saveObjectSetPolicy({
        ...policyRequest,
        actor: principal.id
      }, await routeObjectSetAccessRequest(request, url, "write", context, principal)));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/objects/security/explain") {
      if (!objects.explainSecurity) throw new ObjectRouteError("object security explanation is not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      await requireObjectSecurityManagementAccess(request, url, context);
      const actor = await routeObjectSetPrincipal(request, url, context);
      if (!actor.id) throw new ObjectRouteError("verified security administrator identity is required", 401);
      const body = objectRecordBody(await readBody(request));
      const objectTypeId = requiredBodyString(body.objectTypeId, "objectTypeId");
      const objectId = requiredBodyString(body.objectId, "objectId");
      const principalId = optionalBodyString(body.principalId) ?? actor.id;
      const crossPrincipalSimulation = principalId.toLowerCase() !== actor.id.toLowerCase();
      const access = await routeObjectSetAccessRequest(request, url, "read", context, actor);
      if (crossPrincipalSimulation) {
        if (!context.auth?.resolveObjectSecurityPrincipal) {
          throw new ObjectRouteError("current account security-principal resolution is unavailable", 503);
        }
        const principal = await context.auth.resolveObjectSecurityPrincipal(principalId, {
          ...(access.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access.spaceId ? { spaceId: access.spaceId } : {})
        });
        if (!principal) throw new ObjectRouteError("security simulation account is unavailable", 404);
        access.principal = principal;
      }
      const explanation = await objects.explainSecurity(
        objectTypeId,
        objectId,
        access,
        objectLookupScopeFromUrl(url)
      );
      if (!explanation) {
        sendJson(response, { error: "object not found" }, 404);
        return true;
      }
      sendJson(response, crossPrincipalSimulation
        ? crossPrincipalSecurityExplanation(explanation)
        : explanation);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/object-tiles/providers") {
      if (!objects.objectTileProvider) throw new ObjectRouteError("Object Tile providers are not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      const body = objectRecordBody(await readBody(request));
      const query = readQueryRequestBody(JSON.stringify(body.query ?? {}));
      if (!query.objectTypeId) throw new ObjectRouteError("query.objectTypeId is required", 400);
      await requireObjectApplicationAccess(request, url, context, "objects.query", query.objectTypeId);
      sendJson(response, await objects.objectTileProvider({
        query,
        bindingIds: requiredBodyStringList(body.bindingIds, "bindingIds")
      }, await routeObjectReadAccessRequest(request, url, context)), 201);
      return true;
    }

    const objectTileRoute = matchRoutePath(url, "/api/object-tiles/:objectSetId/:bindingSet/:z/:x/:tile");
    if (request.method === "GET" && objectTileRoute) {
      if (!objects.objectTile) throw new ObjectRouteError("Object Tiles are not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      const y = objectTileFileCoordinate(objectTileRoute.tile);
      const tile = await objects.objectTile({
        objectSetId: objectTileRoute.objectSetId,
        ...(url.searchParams.get("objectSetVersion")?.trim()
          ? { objectSetGeneratedAt: url.searchParams.get("objectSetVersion")!.trim() }
          : {}),
        bindingIds: decodePlatformObjectTileBindingSet(objectTileRoute.bindingSet),
        z: objectTileCoordinate(objectTileRoute.z, "z"),
        x: objectTileCoordinate(objectTileRoute.x, "x"),
        y
      }, await routeObjectReadAccessRequest(request, url, context));
      if (!tile) {
        sendJson(response, { error: "object tile provider not found" }, 404);
        return true;
      }
      const content = Buffer.from(tile.content);
      response.writeHead(200, {
        "Content-Type": "application/vnd.mapbox-vector-tile",
        "Content-Length": content.byteLength,
        "Cache-Control": platformObjectTileCacheControl(),
        ...(tile.etag ? { ETag: tile.etag } : {}),
        "X-Object-Set-Generated-At": tile.objectSetGeneratedAt
      });
      response.end(content);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/objects/query") {
      await requireObjectScopeAccess(request, url, context, "read");
      const query = readQueryRequestBody(await readBody(request));
      const application = await requireObjectApplicationAccess(request, url, context, "objects.query", query.objectTypeId);
      const result = projectPlatformObjectQueryTimeSeries(await objects.query(
        query,
        await routeObjectReadAccessRequest(request, url, context)
      ), query.timeSeriesBuckets);
      sendJson(response, result);
      await recordObjectUsageBestEffort(request, context, url, query.objectTypeId, application);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/objects/query-page") {
      const query = readObjectRecordPageRequestBody(await readBody(request));
      if (!query.projectId) {
        throw new ObjectRouteError(
          "projectId is required for governed bulk object record pages",
          400
        );
      }
      const scopedUrl = objectRouteUrlWithBodyScope(url, query);
      await requireObjectScopeAccess(request, scopedUrl, context, "read");
      const application = await requireObjectApplicationAccess(
        request,
        scopedUrl,
        context,
        "objects.query",
        query.objectTypeId
      );
      if (url.searchParams.get("includeDrafts") === "true") {
        const persistence = context.persistence?.dataConnectionMirrorDataset;
        if (!persistence) throw new ObjectRouteError("mirrored dataset persistence is unavailable", 503);
        if (!context.foundryConfig || !context.ontology) {
          throw new ObjectRouteError("validated draft object preview services are unavailable", 503);
        }
        const session = await requireRouteSessionUser(request, context.auth);
        const objectAccess = await routeObjectReadAccessRequest(request, scopedUrl, context);
        try {
          const result = await queryValidatedDraftObjectPreviewPage({
            persistence,
            foundryConfig: context.foundryConfig,
            ontology: context.ontology.registry(),
            projects: context.projects,
            objectAccess,
            namespace: context.namespace?.trim() || "foundry",
            tenant: routeSessionTenantScope(session),
            projectId: query.projectId,
            query
          });
          sendJson(response, result);
        } catch (error) {
          if (error instanceof ValidatedDraftObjectPreviewError) {
            throw new ObjectRouteError(error.message, error.statusCode);
          }
          throw error;
        }
        await recordObjectUsageBestEffort(
          request,
          context,
          scopedUrl,
          query.objectTypeId,
          application
        );
        return true;
      }
      const result = projectPlatformObjectQueryTimeSeries(await objects.query(
        query,
        await routeObjectReadAccessRequest(request, scopedUrl, context),
        { maximumResponseRecords: MAX_OBJECT_RECORD_PAGE_LIMIT }
      ), query.timeSeriesBuckets);
      sendJson(response, result);
      await recordObjectUsageBestEffort(
        request,
        context,
        scopedUrl,
        query.objectTypeId,
        application
      );
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/objects/aggregate") {
      if (!objects.aggregate) throw new ObjectRouteError("object aggregation is not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      const aggregation = readObjectAggregationRequestBody(await readBody(request));
      const application = await requireObjectApplicationAccess(request, url, context, "objects.query", aggregation.objectTypeId);
      const result = await objects.aggregate(
        aggregation,
        await routeObjectReadAccessRequest(request, url, context)
      );
      sendJson(response, result);
      await recordObjectUsageBestEffort(request, context, url, aggregation.objectTypeId, application);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/objects/choropleth") {
      if (!objects.choropleth) throw new ObjectRouteError("object Choropleth is not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      const choropleth = readMapChoroplethRequestBody(await readBody(request));
      await requireApplicationRestriction(request, {
        operation: "objects.query",
        projectId: choropleth.projectId ?? objectRouteScopeFromUrl(url).projectId,
        resources: [
          { kind: "object_type", id: choropleth.factObjectTypeId },
          { kind: "object_type", id: choropleth.regionObjectTypeId }
        ]
      }, context);
      sendJson(response, await objects.choropleth(
        choropleth,
        await routeObjectReadAccessRequest(request, url, context)
      ));
      return true;
    }

    const objectRecordRoute = matchRoutePath(url, "/api/objects/:objectTypeId/:objectId");
    const objectHistoryRoute = matchRoutePath(url, "/api/objects/:objectTypeId/:objectId/history");
    if (request.method === "GET" && objectHistoryRoute) {
      if (!objects.history) throw new ObjectRouteError("object history is not supported", 501);
      await requireObjectScopeAccess(request, url, context, "read");
      const { objectTypeId, objectId } = objectHistoryRoute;
      const application = await requireObjectApplicationAccess(request, url, context, "objects.read", objectTypeId);
      const history = await objects.history(
        objectTypeId,
        objectId,
        objectHistoryRouteOptions(url),
        await routeObjectReadAccessRequest(request, url, context),
        objectLookupScopeFromUrl(url)
      );
      if (!history) {
        sendJson(response, { error: "object not found" }, 404);
        return true;
      }
      sendJson(response, history);
      await recordObjectUsageBestEffort(request, context, url, objectTypeId, application);
      return true;
    }

    if (request.method === "GET" && objectRecordRoute) {
      await requireObjectScopeAccess(request, url, context, "read");
      const { objectTypeId, objectId } = objectRecordRoute;
      const application = await requireObjectApplicationAccess(request, url, context, "objects.read", objectTypeId);
      const record = await objects.get(
        objectTypeId,
        objectId,
        await routeObjectReadAccessRequest(request, url, context),
        objectLookupScopeFromUrl(url)
      );
      if (!record) {
        sendJson(response, { error: "object not found" }, 404);
        return true;
      }
      const generatedAt = new Date().toISOString();
      const kernel = platformObjectQueryKernelReadModel([record], generatedAt);
      const body: PlatformObjectRecordResponse = {
        ok: true,
        kind: "object_record",
        generatedAt,
        record,
        ...(kernel ? { kernel } : {})
      };
      sendJson(response, body);
      await recordObjectUsageBestEffort(request, context, url, objectTypeId, application);
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }

  return false;
}

function crossPrincipalSecurityExplanation(
  explanation: PlatformObjectSecurityExplainResponse
): PlatformObjectSecurityExplainResponse {
  const decisionOnly = { ...explanation };
  delete decisionOnly.record;
  return decisionOnly;
}

function supportsApplicationToken(request: IncomingMessage, url: URL): boolean {
  if (request.method === "GET" && url.pathname === "/api/objects") return true;
  if (request.method === "POST" && url.pathname === "/api/objects/query") return true;
  if (request.method === "POST" && url.pathname === "/api/objects/aggregate") return true;
  if (request.method === "POST" && url.pathname === "/api/objects/choropleth") return true;
  if (request.method === "POST" && url.pathname === "/api/object-links/traverse") return true;
  if (request.method === "POST" && url.pathname === "/api/object-links/aggregate") return true;
  if (request.method !== "GET") return false;
  return Boolean(
    matchRoutePath(url, "/api/objects/:objectTypeId/:objectId")
    || matchRoutePath(url, "/api/objects/:objectTypeId/:objectId/history")
    || matchRoutePath(url, "/api/objects/:objectTypeId/:objectId/links/:linkTypeId")
    || matchRoutePath(url, "/api/object-sets/saved/:objectSetId/history-frame")
  );
}

async function requireObjectApplicationAccess(
  request: IncomingMessage,
  url: URL,
  context: ObjectRouteContext,
  operation: "objects.query" | "objects.read",
  objectTypeId: string | undefined
): Promise<DeveloperApplicationVerifiedContext | null> {
  if (!objectTypeId && requestHasApplicationToken(request)) {
    rejectApplicationTokenForUnsupportedRoute(request, "application token Objects requests require an explicit objectTypeId");
  }
  return requireApplicationRestriction(request, {
    operation,
    projectId: objectRouteScopeFromUrl(url).projectId,
    ...(objectTypeId ? { resources: [{ kind: "object_type", id: objectTypeId }] } : {})
  }, context);
}

async function recordObjectUsageBestEffort(
  request: IncomingMessage,
  context: ObjectRouteContext,
  url: URL,
  objectTypeId: string | undefined,
  application: DeveloperApplicationVerifiedContext | null
): Promise<void> {
  const projectId = application?.projectId ?? objectRouteScopeFromUrl(url).projectId;
  if (!context.persistence || !context.auth || !projectId || !objectTypeId) return;
  try {
    const session = await requireRouteSessionUser(request, context.auth);
    await recordOntologyUsage({
      persistence: context.persistence,
      namespace: "foundry",
      tenant: routeSessionTenantScope(session),
      projectId,
      objectTypeId,
      operation: "read",
      userId: session.user.userId,
      ...(application ? { applicationId: application.applicationId } : {})
    });
  } catch {
    // Telemetry must never turn a successful governed object read into a failure.
  }
}

async function requireObjectScopeAccess(
  request: IncomingMessage,
  url: URL,
  context: ObjectRouteContext,
  mode: PlatformObjectSetAccessMode
): Promise<void> {
  bindRouteObjectDatasourceAccess(request, undefined);
  const scope = objectRouteScopeFromUrl(url);
  if (mode === "write" && !scope.projectId) {
    throw new HttpRouteError("objects write access requires projectId", 400);
  }
  if (scope.scope === "all") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "platform admin permission is required for full object scope"
    );
    bindRouteObjectDatasourceAccess(request, {
      source: "system",
      verifiedAt: new Date().toISOString()
    });
  } else {
    await requireRouteUser(request, context.auth);
  }
  if (scope.projectId) {
    await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      mode: mode === "write" ? "write" : "read",
      area: "objects"
    });
    bindRouteObjectDatasourceAccess(request, {
      source: "project_acl",
      projectIds: [scope.projectId],
      verifiedAt: new Date().toISOString()
    });
  }
}

async function requireObjectSetPolicyManagement(
  request: IncomingMessage,
  url: URL,
  context: ObjectRouteContext
): Promise<void> {
  const principal = await routeObjectSetPrincipal(request, url, context);
  if (!principalCanManageObjectSetPolicies(principal)) {
    throw new HttpRouteError("saved ObjectSet policy management access denied", 403);
  }
}

async function requireObjectSecurityManagementAccess(
  request: IncomingMessage,
  url: URL,
  context: ObjectRouteContext
): Promise<void> {
  const scope = objectRouteScopeFromUrl(url);
  if (scope.scope === "all") return;
  if (!scope.projectId) {
    throw new HttpRouteError("object security explanation requires projectId or platform-wide scope", 400);
  }
  const resolved = await resolveRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    area: "object security explanation"
  });
  if (!resolved.capabilities.manageObjectSecurity) {
    throw new HttpRouteError(
      "object security explanation requires project owner or delegated object-security management permission",
      403
    );
  }
}

function objectLookupScopeFromUrl(url: URL): { scope: "all" } | undefined {
  return url.searchParams.get("scope")?.trim() === "all" ? { scope: "all" } : undefined;
}

function objectRouteScopeFromUrl(url: URL): PlatformProjectContextFilters & { scope?: "all" | "global" | "project" } {
  const filters = projectContextFiltersFromUrl(url);
  const scope = url.searchParams.get("scope")?.trim();
  return {
    ...filters,
    ...(scope === "all" || scope === "global" || scope === "project" ? { scope } : {})
  };
}

function objectRouteUrlWithBodyScope(
  url: URL,
  bodyScope: Pick<PlatformProjectContextFilters, "projectId" | "resourceId" | "resourceType">
): URL {
  const scopedUrl = new URL(url);
  const existing = projectContextFiltersFromUrl(url);
  for (const key of ["projectId", "resourceId", "resourceType"] as const) {
    const bodyValue = bodyScope[key]?.trim();
    const urlValue = existing[key]?.trim();
    if (bodyValue && urlValue && bodyValue !== urlValue) {
      throw new ObjectRouteError(`${key} in request body must match URL scope`, 400);
    }
    const value = bodyValue || urlValue;
    if (value) scopedUrl.searchParams.set(key, value);
  }
  return scopedUrl;
}

function objectProviderRegistryScopeFromUrl(url: URL): PlatformObjectProviderRegistryScope {
  return objectRouteScopeFromUrl(url);
}

function objectRecordBody(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return objectRecordBody(JSON.parse(value));
    } catch {
      throw new ObjectRouteError("request body must be valid JSON", 400);
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ObjectRouteError("request body must be an object", 400);
  return value as Record<string, unknown>;
}

function optionalBodyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requiredBodyString(value: unknown, name: string): string {
  const result = optionalBodyString(value);
  if (!result) throw new ObjectRouteError(`${name} is required`, 400);
  return result;
}

function requiredBodyStringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new ObjectRouteError(`${name} must be an array`, 400);
  const values = value.map((entry) => requiredBodyString(entry, name));
  if (!values.length) throw new ObjectRouteError(`${name} must not be empty`, 400);
  return values;
}

function objectTileCoordinate(value: string, name: string): number {
  if (!/^\d+$/.test(value)) throw new ObjectRouteError(`${name} must be a non-negative integer`, 400);
  return Number(value);
}

function objectTileFileCoordinate(value: string): number {
  if (!value.endsWith(".mvt")) throw new ObjectRouteError("Object Tile path must end in .mvt", 404);
  return objectTileCoordinate(value.slice(0, -4), "y");
}

import type {
  OntologyHealthObservation,
  OntologyCleanupSettingsUpdateRequest,
  OntologyCleanupSnoozeRequest
} from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import {
  ontologyHealthPersistenceNamespace,
  ontologyHealthResponse
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import { buildOntologyCatalogRouteResponse, ontologyObjectTypesByResource } from "../../ontology/registry/ontology_catalog_model.js";
import {
  appendOntologyCleanupAction,
  ontologyCleanupResponse,
  ontologyObjectUsage,
  readOntologyDiscoverPreferences,
  recordOntologyUsage,
  rememberOntologyDiscoverObject,
  saveOntologyDiscoverPreferences,
  setOntologyDiscoverFavorite,
  saveOntologyCleanupSettings,
  snoozeOntologyCleanupCandidates
} from "../../ontology/manager/ontology_manager_experience.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import { ontologyHealthRequestScope } from "./ontology_branch_registry.js";
import {
  ontologyRegistryForRead,
  readOntologyProjectHealthFrame,
  readOntologyProjectRegistryFrame,
  ontologyDiscoverPreferencesForVisibleRegistry,
  requireVisibleOntologyDiscoverObjectTypes,
  requireVisibleOntologyObjectTypes,
  visibleOntologyDiscoverObjectTypes
} from "./ontology_registry_read_model.js";
import { requiredOntologyWorkingStateScope } from "./ontology_route_scope.js";
import { requireCleanupTargets, requireUsageTarget } from "./ontology_cleanup_scope.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess
} from "./ontology_project_access.js";
import {
  ontologyCleanupActionRequestBodySchema,
  ontologyCleanupSettingsUpdateRequestBodySchema,
  ontologyCleanupSnoozeRequestBodySchema,
  ontologyDiscoverPreferencesUpdateRequestBodySchema,
  ontologyDiscoverRecentRequestBodySchema,
  ontologyUsageRecordRequestBodySchema
} from "./ontology_request_schemas.js";

async function readPublishedDiscoverRegistry({ context, url, user, tenant }: OntologyRouteRequestContext) {
  const publishedUrl = new URL(url);
  publishedUrl.searchParams.delete("branchId");
  const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
  return ontologyRegistryForRead(context, context.ontology, publishedUrl, user, tenant, kernelOptions);
}

export async function handleOntologyManagerRoutes(requestContext: OntologyRouteRequestContext): Promise<boolean> {
  const { request, response, url, context, user, tenant, namespace } = requestContext;

  if (url.pathname === "/api/ontology/cleanup") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology cleanup persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      if (request.method === "GET") {
        const { scope: healthScope, scopedRequest } = await ontologyHealthRequestScope(requestContext);
        const { registry, projectRegistry, visibleResources } = await readOntologyProjectHealthFrame(scopedRequest);
        const catalog = buildOntologyCatalogRouteResponse(registry);
        const healthNamespace = ontologyHealthPersistenceNamespace(namespace, scope.projectId, healthScope?.branchId);
        const observations: OntologyHealthObservation[] = [];
        let cursor: string | undefined;
        do {
          const health = await ontologyHealthResponse(context.persistence, tenant, 1000, healthNamespace, registry, visibleResources,
            { cursor, activeOnly: true, codes: ["source_stale", "indexing_failed"], physicalScope: scope });
          observations.push(...health.observations);
          cursor = health.nextCursor ?? undefined;
        } while (cursor);
        sendJson(response, await ontologyCleanupResponse({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          branchId: healthScope?.branchId,
          branchReference: healthScope?.branchReference,
          userId: user.userId,
          registry: { ...registry, objectTypes: ontologyObjectTypesByResource(registry.objectTypes), sourceMappings: catalog.sourceMappings },
          projectObjectTypes: projectRegistry.objectTypes,
          healthIssues: [
            ...catalog.healthIssues,
            ...observations
          ]
        }));
        return true;
      }
      if (request.method === "PUT") {
        await requireRouteOntologyProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          capability: "edit",
          area: "ontology cleanup settings"
        });
        const body = await readJsonBodyWithSchema(request, ontologyCleanupSettingsUpdateRequestBodySchema) as OntologyCleanupSettingsUpdateRequest;
        if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
        const saved = await saveOntologyCleanupSettings({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          userId: user.userId,
          settings: body.settings
        });
        sendJson(response, { ok: true, kind: "ontology_cleanup_settings", settings: saved.settings, updatedAt: saved.updatedAt });
        return true;
      }
    } catch (error) {
      sendRouteError(response, error);
      return true;
    }
  }

  if (url.pathname === "/api/ontology/discover") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology discover persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      if (request.method === "GET") {
        const registry = await readPublishedDiscoverRegistry(requestContext);
        const preferences = await readOntologyDiscoverPreferences({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          userId: user.userId
        });
        sendJson(response, {
          ok: true,
          kind: "ontology_discover_preferences",
          preferences: ontologyDiscoverPreferencesForVisibleRegistry(preferences, registry)
        });
        return true;
      }
      if (request.method === "PUT") {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          mode: "read",
          area: "ontology discover preferences"
        });
        const body = await readJsonBodyWithSchema(request, ontologyDiscoverPreferencesUpdateRequestBodySchema);
        if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
        const registry = await readPublishedDiscoverRegistry(requestContext);
        const visible = visibleOntologyDiscoverObjectTypes(registry);
        const input = { persistence: context.persistence, namespace, tenant, projectId: scope.projectId, userId: user.userId };
        let preferences;
        if ("favorite" in body) {
          requireVisibleOntologyDiscoverObjectTypes(visible, [body.objectType]);
          preferences = await setOntologyDiscoverFavorite({ ...input, objectType: body.objectType, favorite: body.favorite });
        } else {
          requireVisibleOntologyObjectTypes(registry, body.favoriteObjectTypeIds);
          requireVisibleOntologyDiscoverObjectTypes(visible, body.favoriteObjectTypes ?? []);
          preferences = await saveOntologyDiscoverPreferences({
            ...input, visibleObjectTypes: visible,
            favoriteObjectTypeIds: body.favoriteObjectTypeIds,
            favoriteObjectTypes: body.favoriteObjectTypes,
            favoriteGroupIds: body.favoriteGroupIds,
            sections: body.sections
          });
        }
        sendJson(response, {
          ok: true,
          kind: "ontology_discover_preferences",
          preferences: ontologyDiscoverPreferencesForVisibleRegistry(preferences, registry)
        });
        return true;
      }
    } catch (error) {
      sendRouteError(response, error);
      return true;
    }
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/discover/recent") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology discover persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const body = await readJsonBodyWithSchema(request, ontologyDiscoverRecentRequestBodySchema);
      if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
      const registry = await readPublishedDiscoverRegistry(requestContext);
      const visible = visibleOntologyDiscoverObjectTypes(registry);
      const objectTypeId = "objectType" in body ? body.objectType.id : body.objectTypeId;
      let objectType;
      if ("objectType" in body) {
        requireVisibleOntologyDiscoverObjectTypes(visible, [body.objectType]);
        objectType = body.objectType;
      } else {
        requireVisibleOntologyObjectTypes(registry, [objectTypeId]);
        const matches = visible.filter(ref => ref.id === objectTypeId);
        objectType = matches.length === 1 ? matches[0] : undefined;
      }
      sendJson(response, {
        ok: true,
        kind: "ontology_discover_preferences",
        preferences: ontologyDiscoverPreferencesForVisibleRegistry(await rememberOntologyDiscoverObject({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          userId: user.userId,
          objectTypeId,
          objectType
        }), registry)
      });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/cleanup/snooze") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology cleanup persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "ontology cleanup"
      });
      const body = await readJsonBodyWithSchema(request, ontologyCleanupSnoozeRequestBodySchema) as OntologyCleanupSnoozeRequest;
      if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
      const { scope: queueScope, scopedRequest } = await ontologyHealthRequestScope(requestContext);
      const objectTypes = requireCleanupTargets(await readOntologyProjectRegistryFrame(scopedRequest), body);
      const saved = await snoozeOntologyCleanupCandidates({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        branchId: queueScope?.branchId,
        userId: user.userId,
        objectTypes,
        until: body.until
      });
      sendJson(response, { ok: true, kind: "ontology_cleanup_snooze", ...saved, objectTypes });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/cleanup/actions") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology cleanup persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const body = await readJsonBodyWithSchema(request, ontologyCleanupActionRequestBodySchema);
      if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
      if (body.action !== "deprecated" && body.action !== "deleted") throw new HttpRouteError("invalid cleanup action", 400);
      await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology cleanup",
        resources: ("objectTypes" in body ? body.objectTypes.map(ref => ref.id) : body.objectTypeIds)
          .map(resourceId => ({ resourceKind: "object_type", resourceId }))
      });
      const { scope: queueScope, scopedRequest } = await ontologyHealthRequestScope(requestContext);
      const objectTypes = requireCleanupTargets(await readOntologyProjectRegistryFrame(scopedRequest), body);
      await appendOntologyCleanupAction({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        branchId: queueScope?.branchId,
        userId: user.userId,
        objectTypes,
        action: body.action
      });
      sendJson(response, { ok: true, kind: "ontology_cleanup_action", action: body.action });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyObjectTypeUsageRoute = matchRoutePath(url, "/api/ontology/object-types/:objectTypeId/usage");
  if (!ontologyObjectTypeUsageRoute) return false;
  try {
    if (!context.persistence) throw new HttpRouteError("ontology usage persistence is unavailable", 503);
    const scope = requiredOntologyWorkingStateScope(url);
    const { scopedRequest } = await ontologyHealthRequestScope(requestContext);
    const frame = await readOntologyProjectRegistryFrame(scopedRequest);
    const objectType = requireUsageTarget(frame, scope, url, ontologyObjectTypeUsageRoute.objectTypeId);
    if (request.method === "GET") {
      sendJson(response, await ontologyObjectUsage({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        objectTypeId: objectType.id,
        objectType,
        projectObjectTypes: frame.projectRegistry.objectTypes
      }));
      return true;
    }
    if (request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, ontologyUsageRecordRequestBodySchema);
      if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
      if (!["read", "write"].includes(body.operation)) throw new HttpRouteError("invalid usage operation", 400);
      await recordOntologyUsage({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        objectTypeId: objectType.id,
        objectType,
        operation: body.operation,
        userId: user.userId,
        ...(body.applicationId?.trim() ? { applicationId: body.applicationId.trim() } : {})
      });
      sendJson(response, { ok: true, kind: "ontology_usage_recorded" }, 201);
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  return false;
}

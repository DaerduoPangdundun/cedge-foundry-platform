import type {
  OntologyCleanupSettingsUpdateRequest,
  OntologyCleanupSnoozeRequest,
  OntologyDiscoverPreferencesUpdateRequest
} from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import {
  ontologyHealthPersistenceNamespace,
  ontologyHealthResponse
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import { buildOntologyCatalogRouteResponse } from "../../ontology/registry/ontology_catalog_model.js";
import {
  appendOntologyCleanupAction,
  ontologyCleanupResponse,
  ontologyObjectUsage,
  readOntologyDiscoverPreferences,
  recordOntologyUsage,
  rememberOntologyDiscoverObject,
  saveOntologyDiscoverPreferences,
  saveOntologyCleanupSettings,
  snoozeOntologyCleanupCandidates
} from "../../ontology/manager/ontology_manager_experience.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import {
  ontologyHealthVisibleResources,
  ontologyRegistryForRead,
  ontologyDiscoverPreferencesForVisibleRegistry,
  requireVisibleOntologyObjectTypes
} from "./ontology_registry_read_model.js";
import { requiredOntologyWorkingStateScope } from "./ontology_route_scope.js";
import { findOntologyObjectType } from "../../ontology/registry/registry_route_model.js";
import { requireRouteProjectAccess } from "../route_project_access.js";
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

export async function handleOntologyManagerRoutes({
  request,
  response,
  url,
  context,
  user,
  tenant,
  namespace
}: OntologyRouteRequestContext): Promise<boolean> {
  const ontologyService = context.ontology;

  if (url.pathname === "/api/ontology/cleanup") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology cleanup persistence is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      if (request.method === "GET") {
        const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
        const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
        const catalog = buildOntologyCatalogRouteResponse(registry);
        const visibleHealthResources = await ontologyHealthVisibleResources(context, url, user, tenant, registry);
        const health = await ontologyHealthResponse(
          context.persistence,
          tenant,
          1000,
          ontologyHealthPersistenceNamespace(namespace, scope.projectId),
          registry,
          visibleHealthResources
        );
        sendJson(response, await ontologyCleanupResponse({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          userId: user.userId,
          registry,
          healthIssues: [
            ...catalog.healthIssues,
            ...health.observations.filter((observation) =>
              observation.status === "open" || observation.status === "acknowledged"
            )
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
        const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
        const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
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
        const body = await readJsonBodyWithSchema(request, ontologyDiscoverPreferencesUpdateRequestBodySchema) as OntologyDiscoverPreferencesUpdateRequest;
        if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
        const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
        const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
        requireVisibleOntologyObjectTypes(registry, body.favoriteObjectTypeIds);
        sendJson(response, {
          ok: true,
          kind: "ontology_discover_preferences",
          preferences: ontologyDiscoverPreferencesForVisibleRegistry(await saveOntologyDiscoverPreferences({
            persistence: context.persistence,
            namespace,
            tenant,
            projectId: scope.projectId,
            userId: user.userId,
            favoriteObjectTypeIds: body.favoriteObjectTypeIds,
            favoriteGroupIds: body.favoriteGroupIds,
            sections: body.sections
          }), registry)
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
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      requireVisibleOntologyObjectTypes(registry, [body.objectTypeId]);
      sendJson(response, {
        ok: true,
        kind: "ontology_discover_preferences",
        preferences: ontologyDiscoverPreferencesForVisibleRegistry(await rememberOntologyDiscoverObject({
          persistence: context.persistence,
          namespace,
          tenant,
          projectId: scope.projectId,
          userId: user.userId,
          objectTypeId: body.objectTypeId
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
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      requireVisibleOntologyObjectTypes(registry, body.objectTypeIds);
      const saved = await snoozeOntologyCleanupCandidates({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        userId: user.userId,
        objectTypeIds: body.objectTypeIds,
        until: body.until
      });
      sendJson(response, { ok: true, kind: "ontology_cleanup_snooze", snoozes: saved.snoozes, updatedAt: saved.updatedAt });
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
        resources: body.objectTypeIds.map((resourceId) => ({ resourceKind: "object_type", resourceId }))
      });
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      requireVisibleOntologyObjectTypes(registry, body.objectTypeIds);
      await appendOntologyCleanupAction({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        userId: user.userId,
        objectTypeIds: body.objectTypeIds,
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
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
    if (!findOntologyObjectType(registry, ontologyObjectTypeUsageRoute.objectTypeId, scope)) {
      throw new HttpRouteError("unknown ontology object type", 404);
    }
    if (request.method === "GET") {
      sendJson(response, await ontologyObjectUsage({
        persistence: context.persistence,
        namespace,
        tenant,
        projectId: scope.projectId,
        objectTypeId: ontologyObjectTypeUsageRoute.objectTypeId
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
        objectTypeId: ontologyObjectTypeUsageRoute.objectTypeId,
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

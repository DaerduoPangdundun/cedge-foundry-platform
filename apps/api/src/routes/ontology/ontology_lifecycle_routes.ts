import type {
  OntologyMetadataBackfillPreviewResponse,
  OntologyRegistryResponse,
  OntologySourcePromotionRequest
} from "#shared/ontology";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../route_project_access.js";
import {
  buildSourcePromotionDraft,
  ontologyHealthReplaceOperation,
  ontologyHealthPersistenceNamespace,
  ontologyHealthResponse,
  ontologyHealthObservationsForRegistry,
  ontologyVersionsResponse
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import {
  planPlatformOntologyLinkMetadataBackfills,
  planPlatformOntologyMetadataBackfill
} from "../../ontology/promotion/platform_ontology_metadata_backfill.js";
import { ontologyRegistryForUrl } from "./ontology_registry_read_model.js";
import {
  currentOntologyRegistry,
  type OntologyRouteRequestContext
} from "./ontology_route_context.js";
import {
  ontologyScopeFromUrl,
  positiveInteger,
  requiredOntologyWorkingStateScope
} from "./ontology_route_scope.js";
import {
  ontologyHealthVisibleResources,
  ontologyRegistryForRead,
  ontologyVersionsForVisibleProject
} from "./ontology_registry_read_model.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess
} from "./ontology_project_access.js";
import {
  ontologyHealthTriageRequestBodySchema,
  ontologyMetadataBackfillSelectionRequestBodySchema,
  ontologySourcePromotionRequestBodySchema
} from "./ontology_request_schemas.js";

export async function handleOntologyLifecycleRoutes({
  request,
  response,
  url,
  context,
  user,
  tenant,
  foundryConfig,
  namespace
}: OntologyRouteRequestContext): Promise<boolean> {
  const ontologyService = context.ontology;

  if (request.method === "GET" && url.pathname === "/api/ontology/versions") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology version persistence is unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim();
      if (projectId) {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { projectId },
          mode: "read",
          area: "ontology version history"
        });
      } else {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "global ontology version history requires platform admin permission"
        );
      }
      const versions = await ontologyVersionsResponse(
        context.persistence,
        tenant,
        positiveInteger(url.searchParams.get("limit"), 100),
        namespace
      );
      sendJson(response, projectId
        ? ontologyVersionsForVisibleProject(
            versions,
            projectId,
            await ontologyRegistryForRead(
              context,
              ontologyService,
              url,
              user,
              tenant,
              await ontologyRouteKernelOptions(context, tenant)
            )
          )
        : versions);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/versions/active") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology version persistence is unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim();
      if (projectId) {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { projectId },
          mode: "read",
          area: "ontology active version"
        });
      } else {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "global ontology active version requires platform admin permission"
        );
      }
      const versionsResponse = await ontologyVersionsResponse(context.persistence, tenant, 100, namespace);
      const versions = projectId
        ? ontologyVersionsForVisibleProject(
            versionsResponse,
            projectId,
            await ontologyRegistryForRead(
              context,
              ontologyService,
              url,
              user,
              tenant,
              await ontologyRouteKernelOptions(context, tenant)
            )
          )
        : versionsResponse;
      const version = versions.versions.find((candidate) => candidate.state === "active");
      if (!versions.activeVersion || !version) throw new HttpRouteError("active ontology version is unavailable", 404);
      sendJson(response, {
        ok: true,
        kind: "ontology_active_version",
        generatedAt: versions.generatedAt,
        activeVersion: versions.activeVersion,
        version
      });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/health") {
    try {
      if (!context.persistence) throw new HttpRouteError("ontology health persistence is unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim();
      if (!projectId) {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "global ontology health requires platform admin permission"
        );
      }
      const registry = projectId
        ? await ontologyRegistryForRead(
            context,
            ontologyService,
            url,
            user,
            tenant,
            await ontologyRouteKernelOptions(context, tenant)
          )
        : undefined;
      const visibleHealthResources = projectId
        ? await ontologyHealthVisibleResources(context, url, user, tenant, registry)
        : {};
      const health = await ontologyHealthResponse(
        context.persistence,
        tenant,
        positiveInteger(url.searchParams.get("limit"), 1000),
        ontologyHealthPersistenceNamespace(namespace, projectId),
        projectId ? registry : undefined,
        visibleHealthResources
      );
      if (projectId && registry) {
        const visibleVersions = ontologyVersionsForVisibleProject(
          await ontologyVersionsResponse(context.persistence, tenant, 100, namespace),
          projectId,
          registry
        );
        if (visibleVersions.activeVersion) health.activeVersion = visibleVersions.activeVersion;
        else delete health.activeVersion;
      }
      sendJson(response, health);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const healthObservationRoute = matchRoutePath(url, "/api/ontology/health/:issueId");
  if (request.method === "PUT" && healthObservationRoute) {
    try {
      const store = context.persistence?.ontologyDefinitions;
      if (!context.persistence || !store?.listHealthObservations || !store?.updateHealthObservation) {
        throw new HttpRouteError("ontology health persistence is unavailable", 503);
      }
      const scope = requiredOntologyWorkingStateScope(url);
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology health triage"
      });
      const body = await readJsonBodyWithSchema(request, ontologyHealthTriageRequestBodySchema);
      if (body.projectId !== scope.projectId) {
        throw new HttpRouteError("request projectId must match route projectId", 400);
      }
      if (!["open", "acknowledged", "waived"].includes(body.status)) {
        throw new HttpRouteError("status must be open, acknowledged, or waived", 400);
      }
      const remediation = body.remediation?.trim();
      if (body.status === "waived" && !remediation) {
        throw new HttpRouteError("remediation is required to waive an ontology health issue", 400);
      }
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      const visibleHealthResources = await ontologyHealthVisibleResources(context, url, user, tenant, registry);
      const healthNamespace = ontologyHealthPersistenceNamespace(namespace, scope.projectId);
      const persistedObservations = await store.listHealthObservations(healthNamespace, 1000, tenant);
      const scopedObservations = ontologyHealthObservationsForRegistry(persistedObservations, registry, visibleHealthResources);
      const observation = scopedObservations.find((candidate) => candidate.issueId === healthObservationRoute.issueId);
      if (!observation) {
        throw new HttpRouteError("ontology health issue was not found", 404);
      }
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology health triage",
        ...(isPlatformProjectOntologyResourceKind(observation.resourceKind)
          ? { resource: { resourceKind: observation.resourceKind, resourceId: observation.resourceId } }
          : {})
      });
      const updated = await store.updateHealthObservation(healthNamespace, healthObservationRoute.issueId, {
        status: body.status,
        owner: body.owner?.trim() || user.userId,
        ...(remediation ? { remediation } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: user.userId
      }, tenant);
      if (!updated) throw new HttpRouteError("ontology health issue was not found", 404);
      sendJson(response, await ontologyHealthResponse(
        context.persistence,
        tenant,
        1000,
        healthNamespace,
        registry,
        visibleHealthResources
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/health/evaluate") {
    try {
      if (!context.persistence?.ontologyDefinitions?.getActiveVersion) {
        throw new HttpRouteError("ontology health persistence is unavailable", 503);
      }
      const scope = ontologyScopeFromUrl(url);
      if (!scope.projectId) {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "platform admin permission is required for global ontology health evaluation"
        );
      }
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = scope.projectId
        ? await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions)
        : ontologyRegistryForUrl(currentOntologyRegistry(ontologyService), url, kernelOptions);
      if (scope.projectId) {
        await requireRouteOntologyProjectResourcesAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { ...scope, projectId: scope.projectId },
          capability: "edit",
          area: "ontology health evaluation",
          resources: [
            ...registry.objectTypes.map((objectType) => ({ resourceKind: "object_type" as const, resourceId: objectType.id })),
            ...registry.links.map((link) => ({ resourceKind: "link_type" as const, resourceId: link.id }))
          ]
        });
      }
      const visibleHealthResources = scope.projectId
        ? await ontologyHealthVisibleResources(context, url, user, tenant, registry)
        : {};
      const activeVersion = scope.projectId && registry
        ? (context.persistence.ontologyDefinitions.listVersions
          ? ontologyVersionsForVisibleProject(
              await ontologyVersionsResponse(context.persistence, tenant, 100, namespace),
              scope.projectId,
              registry
            ).activeVersion
          : undefined)
        : await context.persistence.ontologyDefinitions.getActiveVersion(namespace, tenant);
      const healthNamespace = ontologyHealthPersistenceNamespace(namespace, scope.projectId);
      await context.persistence.writeBatch([ontologyHealthReplaceOperation(registry, {
        activeVersionId: activeVersion?.versionId,
        tenant,
        namespace: healthNamespace
      })]);
      sendJson(response, await ontologyHealthResponse(
        context.persistence,
        tenant,
        1000,
        healthNamespace,
        scope.projectId ? registry : undefined,
        visibleHealthResources
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const sourcePromotionRoute = matchRoutePath(url, "/api/ontology/source-mappings/:sourceMappingId/promotions");
  if (request.method === "POST" && sourcePromotionRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const body = await readJsonBodyWithSchema(request, ontologySourcePromotionRequestBodySchema) as OntologySourcePromotionRequest;
      if (!body.targetObjectTypeId?.trim()) throw new HttpRouteError("targetObjectTypeId is required", 400);
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology source promotion",
        resource: { resourceKind: "object_type", resourceId: body.targetObjectTypeId.trim() }
      });
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      const created = await foundryConfig.createDraft(buildSourcePromotionDraft({
        registry,
        mappingId: sourcePromotionRoute.sourceMappingId,
        request: body,
        projectId: scope.projectId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        actor: user.userId
      }));
      const workingState = await foundryConfig.getOntologyWorkingState(created.draft.draftId, scope);
      sendJson(response, {
        ok: true,
        kind: "ontology_source_promotion",
        generatedAt: new Date().toISOString(),
        sourceMappingId: sourcePromotionRoute.sourceMappingId,
        targetObjectTypeId: body.targetObjectTypeId.trim(),
        workingState: workingState.workingState
      }, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/ontology/metadata-backfill" && (request.method === "GET" || request.method === "POST")) {
    try {
      const scope = requiredOntologyWorkingStateScope(url);
      if (request.method !== "POST") {
        await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          mode: "read",
          area: "ontology metadata backfill"
        });
      }
      if (request.method === "POST" && !foundryConfig) {
        throw new HttpRouteError("ontology working state service is unavailable", 503);
      }
      const requested = request.method === "GET"
        ? metadataBackfillSelectionFromQuery(url)
        : metadataBackfillSelectionFromBody(await readJsonBodyWithSchema(request, ontologyMetadataBackfillSelectionRequestBodySchema));
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
      const preview = ontologyMetadataBackfillPreview(registry, scope.projectId, requested);
      if (request.method === "GET") {
        sendJson(response, preview);
        return true;
      }
      if (!preview.publishable) {
        sendJson(response, {
          ...preview,
          error: "ontology metadata backfill requires issue resolution before review"
        }, 409);
        return true;
      }
      if (!preview.objectPlans.length && !preview.linkPlans.length) {
        sendJson(response, {
          ...preview,
          error: "no ontology metadata backfill changes are required"
        }, 409);
        return true;
      }
      await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology metadata backfill",
        resources: [
          ...preview.objectPlans.map((plan) => ({ resourceKind: "object_type" as const, resourceId: plan.objectType.id })),
          ...preview.linkPlans.map((plan) => ({ resourceKind: "link_type" as const, resourceId: plan.link.id }))
        ]
      });
      const created = await foundryConfig!.createDraft({
        kind: "ontology",
        title: `Ontology metadata backfill for ${scope.projectId}`,
        payload: {
          objectTypes: preview.objectPlans.map((plan) => plan.objectType),
          links: preview.linkPlans.map((plan) => plan.link)
        },
        projectId: scope.projectId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        createdBy: user.userId,
        notes: [
          "Generated by Ontology Manager metadata backfill.",
          `Object Types: ${preview.objectPlans.length}; Link Types: ${preview.linkPlans.length}.`,
          "Review and publish through the governed Foundry Config workflow."
        ]
      });
      sendJson(response, {
        ...preview,
        kind: "ontology_metadata_backfill_draft",
        draft: created.draft
      }, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

type OntologyMetadataBackfillSelection = {
  objectTypeIds?: Set<string>;
  linkTypeIds?: Set<string>;
};

function ontologyMetadataBackfillPreview(
  registry: OntologyRegistryResponse,
  projectId: string,
  selection: OntologyMetadataBackfillSelection = {}
): OntologyMetadataBackfillPreviewResponse {
  validateMetadataBackfillSelection(registry, selection);
  const plannedObjects = registry.objectTypes.flatMap((objectType) => {
    const plan = planPlatformOntologyMetadataBackfill(objectType);
    return plan ? [plan] : [];
  });
  const linkBatch = planPlatformOntologyLinkMetadataBackfills(registry.links, registry.objectTypes);
  const objectPlans = plannedObjects.filter((plan) =>
    !selection.objectTypeIds || selection.objectTypeIds.has(plan.objectType.id)
  );
  const linkPlans = linkBatch.plans.filter((plan) =>
    !selection.linkTypeIds || selection.linkTypeIds.has(plan.link.id)
  );
  const issues = linkBatch.issues.filter((issue) =>
    !selection.linkTypeIds || selection.linkTypeIds.has(issue.linkId)
  );
  return {
    ok: true,
    kind: "ontology_metadata_backfill_preview",
    generatedAt: new Date().toISOString(),
    projectId,
    publishable: issues.length === 0,
    objectPlans,
    linkPlans,
    issues,
    summary: {
      objectTypes: registry.objectTypes.length,
      links: registry.links.length,
      changedObjectTypes: objectPlans.length,
      changedLinks: linkPlans.length,
      issues: issues.length
    }
  };
}

function validateMetadataBackfillSelection(
  registry: OntologyRegistryResponse,
  selection: OntologyMetadataBackfillSelection
): void {
  const visibleObjectTypeIds = new Set(registry.objectTypes.map((objectType) => objectType.id));
  const visibleLinkTypeIds = new Set(registry.links.map((link) => link.id));
  const hiddenObjectTypeIds = [...selection.objectTypeIds ?? []]
    .filter((id) => !visibleObjectTypeIds.has(id));
  const hiddenLinkTypeIds = [...selection.linkTypeIds ?? []]
    .filter((id) => !visibleLinkTypeIds.has(id));
  if (hiddenObjectTypeIds.length || hiddenLinkTypeIds.length) {
    throw new HttpRouteError("ontology metadata backfill resource is not visible", 404);
  }
}

function metadataBackfillSelectionFromQuery(url: URL): OntologyMetadataBackfillSelection {
  return {
    ...(url.searchParams.has("objectTypeIds") || url.searchParams.has("objectTypeId")
      ? { objectTypeIds: stringSelectionFromQuery(url, "objectTypeIds", "objectTypeId") }
      : {}),
    ...(url.searchParams.has("linkTypeIds") || url.searchParams.has("linkTypeId")
      ? { linkTypeIds: stringSelectionFromQuery(url, "linkTypeIds", "linkTypeId") }
      : {})
  };
}

function metadataBackfillSelectionFromBody(body: unknown): OntologyMetadataBackfillSelection {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpRouteError("metadata backfill request body must be an object", 400);
  }
  const record = body as Record<string, unknown>;
  return {
    ...(Object.prototype.hasOwnProperty.call(record, "objectTypeIds")
      ? { objectTypeIds: stringSelectionFromBody(record.objectTypeIds, "objectTypeIds") }
      : {}),
    ...(Object.prototype.hasOwnProperty.call(record, "linkTypeIds")
      ? { linkTypeIds: stringSelectionFromBody(record.linkTypeIds, "linkTypeIds") }
      : {})
  };
}

function stringSelectionFromQuery(url: URL, ...keys: string[]): Set<string> {
  const values = keys.flatMap((key) => url.searchParams.getAll(key));
  return new Set(values
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean));
}

function stringSelectionFromBody(value: unknown, field: string): Set<string> {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new HttpRouteError(`${field} must be an array of non-empty strings`, 400);
  }
  return new Set(value.map((item) => item.trim()));
}

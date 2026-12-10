import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type {
  OntologyMetadataBackfillPreviewResponse,
  OntologyProjectScope,
  OntologyRegistryResponse,
  OntologySourcePromotionRequest
} from "#shared/ontology";
import { ontologyResourceBinding } from "#shared/ontology";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { analyzeOntologyLinkChange } from "../../ontology/change-impact/platform_ontology_link_change_impact.js";
import {
  buildSourcePromotionDraft,
  ontologyHealthReplaceOperation,
  ontologyHealthPersistenceNamespace,
  ontologyHealthResponse,
  ontologyHealthObservationsForRegistry
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import {
  planPlatformOntologyLinkMetadataBackfills,
  planPlatformOntologyMetadataBackfill
} from "../../ontology/promotion/platform_ontology_metadata_backfill.js";
import { ontologyWorkingStateAffectedResources } from "../../ontology/working-state/ontology_working_state_model.js";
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
  ontologyRegistryForRead,
  readOntologyProjectHealthFrame
} from "./ontology_registry_read_model.js";
import { historyResourceFromUrl, readOntologyVersionHistory } from "./ontology_version_history.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import { ontologyHealthRequestScope } from "./ontology_branch_registry.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess
} from "./ontology_project_access.js";
import {
  ontologyHealthTriageRequestBodySchema,
  ontologyMetadataBackfillSelectionRequestBodySchema,
  ontologySourcePromotionRequestBodySchema
} from "./ontology_request_schemas.js";

export async function handleOntologyLifecycleRoutes(requestContext: OntologyRouteRequestContext): Promise<boolean> {
  const { request, response, url, context, user, tenant, foundryConfig, namespace } = requestContext;
  const ontologyService = context.ontology;

  if (request.method === "GET" && url.pathname === "/api/ontology/versions") {
    try {
      sendJson(response, await readOntologyVersionHistory(
        requestContext,
        positiveInteger(url.searchParams.get("limit"), 100),
        {
          resource: historyResourceFromUrl(url),
          cursor: url.searchParams.get("cursor") ?? undefined,
          query: url.searchParams.get("query") ?? undefined
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/versions/active") {
    try {
      const versions = await readOntologyVersionHistory(
        requestContext, ontologyScopeFromUrl(url).projectId ? 1 : 100, { resource: historyResourceFromUrl(url) }
      );
      const version = versions.versions.find((candidate) => candidate.versionId === versions.activeVersion?.versionId);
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
      const { scope: healthScope, scopedRequest } = await ontologyHealthRequestScope(requestContext);
      const projectFrame = projectId ? await readOntologyProjectHealthFrame(scopedRequest) : undefined;
      const health = await ontologyHealthResponse(
        context.persistence,
        tenant,
        positiveInteger(url.searchParams.get("limit"), 1000),
        ontologyHealthPersistenceNamespace(namespace, projectId, healthScope?.branchId),
        projectFrame?.registry,
        projectFrame?.visibleResources,
        {
          cursor: url.searchParams.get("cursor") ?? undefined,
          query: url.searchParams.get("query") ?? undefined,
          physicalScope: ontologyScopeFromUrl(scopedRequest.url)
        }
      );
      sendJson(response, { ...health, ...(healthScope ? { scope: healthScope } : {}) });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const healthObservationRoute = matchRoutePath(url, "/api/ontology/health/:issueId");
  if (request.method === "PUT" && healthObservationRoute) {
    try {
      const store = context.persistence?.ontologyDefinitions;
      if (!context.persistence || !store?.getHealthObservation || !store.pageHealthObservations || !store.updateHealthObservation) {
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
      const { scope: healthScope, scopedRequest } = await ontologyHealthRequestScope(requestContext);
      const { registry, visibleResources } = await readOntologyProjectHealthFrame(scopedRequest);
      const healthNamespace = ontologyHealthPersistenceNamespace(namespace, scope.projectId, healthScope?.branchId);
      const persistedObservation = await store.getHealthObservation(healthNamespace, healthObservationRoute.issueId, tenant);
      const [observation] = ontologyHealthObservationsForRegistry(persistedObservation ? [persistedObservation] : [], registry, visibleResources);
      if (!observation) {
        throw new HttpRouteError("ontology health issue was not found", 404);
      }
      const affectedResources = observation.code === "duplicate_api_name" && observation.resourceKind === "object_type"
        ? observation.evidence.map(resourceId => ({ resourceKind: "object_type" as const, resourceId }))
        : isPlatformProjectOntologyResourceKind(observation.resourceKind)
          ? [{ resourceKind: observation.resourceKind, resourceId: observation.resourceId }]
          : [];
      await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology health triage",
        resources: affectedResources
      });
      const updated = await store.updateHealthObservation(healthNamespace, healthObservationRoute.issueId, {
        status: body.status,
        owner: body.owner?.trim() || user.userId,
        ...(remediation ? { remediation } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: user.userId
      }, tenant);
      if (!updated) throw new HttpRouteError("ontology health issue was not found", 404);
      const [health, storedUpdate] = await Promise.all([
        ontologyHealthResponse(context.persistence, tenant, positiveInteger(url.searchParams.get("limit"), 1000),
          healthNamespace, registry, visibleResources, { physicalScope: ontologyScopeFromUrl(scopedRequest.url) }),
        store.getHealthObservation(healthNamespace, observation.issueId, tenant)
      ]);
      const [updatedObservation] = ontologyHealthObservationsForRegistry(storedUpdate ? [storedUpdate] : [], registry, visibleResources);
      sendJson(response, { ...health, scope: healthScope, updatedObservation });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/health/evaluate") {
    try {
      const store = context.persistence?.ontologyDefinitions;
      if (!context.persistence || !store?.getActiveVersion || !store.pageHealthObservations) {
        throw new HttpRouteError("ontology health persistence is unavailable", 503);
      }
      // The report belongs to the branch; its evaluation can cover a subset of the project.
      const evaluationUrl = new URL(url);
      evaluationUrl.searchParams.delete("resourceId");
      evaluationUrl.searchParams.delete("resourceType");
      const scope = ontologyScopeFromUrl(evaluationUrl);
      if (!scope.projectId) {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "platform admin permission is required for global ontology health evaluation"
        );
      }
      const evaluatedAt = new Date().toISOString();
      const { scope: healthScope, scopedRequest } = await ontologyHealthRequestScope({ ...requestContext, url: evaluationUrl });
      const projectFrame = scope.projectId ? await readOntologyProjectHealthFrame(scopedRequest) : undefined;
      const registry = projectFrame?.registry ?? ontologyRegistryForUrl(currentOntologyRegistry(ontologyService), evaluationUrl,
        await ontologyRouteKernelOptions(context, tenant));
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
      const activeVersion = projectFrame
        ? projectFrame.visibleResources.activeVersion
        : await store.getActiveVersion(namespace, tenant);
      const healthNamespace = ontologyHealthPersistenceNamespace(namespace, scope.projectId, healthScope?.branchId);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      await context.persistence.writeBatch([ontologyHealthReplaceOperation(registry, {
        activeVersionId: activeVersion?.versionId,
        branchId: healthScope?.branchId,
        evaluatedAt,
        projectRegistry: projectFrame?.projectRegistry,
        tenant,
        namespace: healthNamespace
      })]);
      const health = await ontologyHealthResponse(
        context.persistence,
        tenant,
        positiveInteger(url.searchParams.get("limit"), 1000),
        healthNamespace,
        projectFrame?.registry,
        projectFrame?.visibleResources,
        { physicalScope: ontologyScopeFromUrl(scopedRequest.url) }
      );
      sendJson(response, { ...health, ...(healthScope ? { scope: healthScope } : {}) });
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
      const projectUrl = new URL(url);
      projectUrl.searchParams.delete("resourceId");
      projectUrl.searchParams.delete("resourceType");
      const registry = await ontologyRegistryForRead(context, ontologyService, projectUrl, user, tenant, kernelOptions);
      const draft = buildSourcePromotionDraft({
        registry,
        mappingId: sourcePromotionRoute.sourceMappingId,
        request: body,
        projectId: scope.projectId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        actor: user.userId
      });
      const projectScope = requiredOntologyWorkingStateScope(projectUrl);
      await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: projectScope,
        capability: "edit",
        area: "ontology source promotion",
        resources: ontologyWorkingStateAffectedResources("ontology", draft.payload).flatMap(({ kind, id }) =>
          isPlatformProjectOntologyResourceKind(kind) ? [{ resourceKind: kind, resourceId: id }] : [])
      });
      const created = await foundryConfig.createDraft(draft);
      const workingState = await foundryConfig.getOntologyWorkingState(created.draft.draftId, projectScope);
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
      const registry = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions, { authoring: true });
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
      const linkChangeImpacts = preview.linkPlans.map(({ link }) => analyzeOntologyLinkChange({
        projectId: scope.projectId,
        ...ontologyResourceBinding(link),
        linkTypeId: link.id,
        registry,
        candidate: link
      }));
      const blockers = linkChangeImpacts.flatMap((impact) => impact.summary.blockers);
      if (blockers.length) throw new HttpRouteError(blockers.join(" "), 409);
      const created = await foundryConfig!.createDraft({
        kind: "ontology",
        title: `Ontology metadata backfill for ${scope.projectId}`,
        payload: {
          objectTypes: preview.objectPlans.map((plan) => plan.objectType),
          links: preview.linkPlans.map((plan) => plan.link),
          ...(linkChangeImpacts.length ? { linkChangeImpacts } : {})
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
  const ownedByProject = (resource: OntologyProjectScope) =>
    (resource.projectBinding?.projectId ?? resource.projectId) === projectId;
  const objectTypes = registry.objectTypes.filter(ownedByProject);
  const links = registry.links.filter(ownedByProject);
  validateMetadataBackfillSelection({ objectTypes, links }, selection);
  const plannedObjects = objectTypes.flatMap((objectType) => {
    const plan = planPlatformOntologyMetadataBackfill(objectType);
    return plan ? [plan] : [];
  });
  const linkBatch = planPlatformOntologyLinkMetadataBackfills(links, registry.objectTypes);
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
      objectTypes: objectTypes.length,
      links: links.length,
      changedObjectTypes: objectPlans.length,
      changedLinks: linkPlans.length,
      issues: issues.length
    }
  };
}

function validateMetadataBackfillSelection(
  registry: Pick<OntologyRegistryResponse, "objectTypes" | "links">,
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

import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse
} from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { ontologyObjectTypeCreationService } from "../../ontology/creation/object_type_creation.js";
import {
  buildOntologyConfigurationRouteResponse,
  buildOntologyGroupsRouteResponse,
  buildOntologyInterfacesRouteResponse,
  buildOntologyLinksRouteResponse,
  buildOntologyObjectTypeRouteResponse,
  buildOntologyObjectTypesRouteResponse,
  buildOntologySharedPropertiesRouteResponse,
  buildOntologyValidationRouteResponse,
  buildOntologyValueTypesRouteResponse,
  buildOntologyCodeRepositoriesRouteResponse,
  findOntologyObjectType,
  ontologyValidationStatus
} from "../../ontology/registry/registry_route_model.js";
import { buildOntologyCatalogRouteResponse } from "../../ontology/registry/ontology_catalog_model.js";
import { ontologyDraftResourcesForCatalog } from "../../ontology/registry/ontology_draft_catalog_projection.js";
import { ontologyRegistryForScopeAt } from "../../ontology/storage/platform_ontology_history.js";
import { analyzeOntologyLinkChange } from "../../ontology/change-impact/platform_ontology_link_change_impact.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../route_project_access.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { currentOntologyRegistry } from "./ontology_route_context.js";
import { ontologyRegistryForBranch } from "./ontology_branch_registry.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import {
  historicalOntologySourceIsVisible,
  ontologyRegistryForAuxiliaryRead,
  ontologyRegistryForLinkChange,
  ontologyRegistryForRead,
  ontologyRegistryWithProjectAccess
} from "./ontology_registry_read_model.js";
import { ontologyScopeFromUrl, requiredOntologyWorkingStateScope } from "./ontology_route_scope.js";
import { requireRouteOntologyProjectAccess } from "./ontology_project_access.js";
import {
  ontologyHistoryRestoreObjectTypeRequestBodySchema,
  ontologyLinkDraftRequestBodySchema,
  ontologyLinkChangeCandidateRequestBodySchema,
  ontologyObjectTypeCreationPreviewRequestBodySchema
} from "./ontology_request_schemas.js";

export async function handleOntologyRegistryRoutes({
  request,
  response,
  url,
  context,
  user,
  tenant,
  foundryConfig
}: OntologyRouteRequestContext): Promise<boolean> {
  const ontologyService = context.ontology;

  if (request.method === "GET" && url.pathname === "/api/ontology") {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    sendJson(response, await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/catalog") {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const ontology = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
    let draftObjectTypes: OntologyObjectTypeDefinition[] = [];
    let draftLinks: OntologyLinkDefinition[] = [];
    if (url.searchParams.get("includeDrafts") === "true") {
      const scope = ontologyScopeFromUrl(url);
      if (!scope.projectId) throw new HttpRouteError("projectId is required when includeDrafts=true", 400);
      if (!foundryConfig) throw new HttpRouteError("Foundry Config draft service is unavailable", 503);
      const drafts = await foundryConfig.listDrafts({ limit: 500, projectId: scope.projectId, ...tenant });
      const draftResources = ontologyDraftResourcesForCatalog(ontology, drafts, scope.projectId);
      draftObjectTypes = draftResources.objectTypes;
      draftLinks = draftResources.links;
    }
    sendJson(response, buildOntologyCatalogRouteResponse(ontology, draftObjectTypes, draftLinks));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/history") {
    try {
      const scope = requiredOntologyWorkingStateScope(url);
      const at = url.searchParams.get("at")?.trim();
      if (!at || !Number.isFinite(new Date(at).getTime())) throw new HttpRouteError("a valid at timestamp is required", 400);
      const historical = await ontologyRegistryForScopeAt({
        ontology: ontologyService,
        foundryConfig
      }, scope, at);
      if (historical.registry) {
        historical.registry = await ontologyRegistryWithProjectAccess(
          historical.registry,
          url,
          user,
          context.persistence,
          tenant,
          context.projects
        );
        historical.sources = historical.sources.filter((source) =>
          historicalOntologySourceIsVisible(source, historical.registry!, scope.projectId)
        );
      }
      sendJson(response, historical);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/history/restore-object-type") {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const body = await readJsonBodyWithSchema(request, ontologyHistoryRestoreObjectTypeRequestBodySchema);
      if (body.projectId !== scope.projectId) throw new HttpRouteError("request projectId must match route projectId", 400);
      if (!body.objectTypeId?.trim()) throw new HttpRouteError("objectTypeId is required", 400);
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology history restore",
        resource: { resourceKind: "object_type", resourceId: body.objectTypeId.trim() }
      });
      const historical = await ontologyRegistryForScopeAt({
        ontology: ontologyService,
        foundryConfig
      }, scope, body.at);
      if (historical.coverage === "unavailable" || !historical.registry) {
        throw new HttpRouteError(historical.diagnostics.join(" | ") || "historical ontology is unavailable", 409);
      }
      const visibleHistoricalRegistry = await ontologyRegistryWithProjectAccess(
        historical.registry,
        url,
        user,
        context.persistence,
        tenant,
        context.projects
      );
      const objectType = visibleHistoricalRegistry.objectTypes.find((candidate) => candidate.id === body.objectTypeId.trim());
      if (!objectType) throw new HttpRouteError("object type did not exist at the requested time", 404);
      const created = await foundryConfig.createObjectTypeDraft({
        projectId: scope.projectId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        title: `Restore ${objectType.id} from ${historical.requestedAt}`,
        createdBy: user.userId,
        notes: [
          `Restored from immutable Ontology history at ${historical.requestedAt}.`,
          ...historical.diagnostics
        ],
        objectType: {
          ...objectType,
          projectBinding: {
            projectId: scope.projectId,
            ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
            ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
          }
        }
      });
      sendJson(response, {
        ok: true,
        kind: "ontology_history_restore",
        historicalAt: historical.requestedAt,
        coverage: historical.coverage,
        draft: created.draft
      }, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/config") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "ontology configuration requires platform admin permission"
    );
    const ontology = currentOntologyRegistry(ontologyService);
    sendJson(response, buildOntologyConfigurationRouteResponse(ontology));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/validation") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "ontology validation diagnostics require platform admin permission"
    );
    const ontology = currentOntologyRegistry(ontologyService);
    sendJson(response, buildOntologyValidationRouteResponse(ontology), ontologyValidationStatus(ontology));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/object-types") {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const ontology = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
    sendJson(response, buildOntologyObjectTypesRouteResponse(ontology, kernelOptions));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/ontology/object-types/creation-preview") {
    try {
      const body = await readJsonBodyWithSchema(request, ontologyObjectTypeCreationPreviewRequestBodySchema) as OntologyObjectTypeCreationPreviewRequest;
      const preview: OntologyObjectTypeCreationPreviewResponse = ontologyObjectTypeCreationService.previewObjectTypeCreation(body);
      sendJson(response, preview);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyObjectTypeRoute = matchRoutePath(url, "/api/ontology/object-types/:objectTypeId");
  if (request.method === "GET" && ontologyObjectTypeRoute) {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const ontology = await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions);
    const objectType = findOntologyObjectType(ontology, ontologyObjectTypeRoute.objectTypeId, ontologyScopeFromUrl(url));
    if (!objectType) {
      sendJson(response, { error: "unknown ontology object type" }, 404);
      return true;
    }
    sendJson(response, buildOntologyObjectTypeRouteResponse(ontology, objectType, kernelOptions));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/links") {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const ontology = await ontologyRegistryForAuxiliaryRead(context, ontologyService, url, user, tenant, kernelOptions);
    sendJson(response, buildOntologyLinksRouteResponse(ontology, kernelOptions));
    return true;
  }

  const ontologyLinkChangeImpactRoute = matchRoutePath(
    url,
    "/api/ontology/links/:linkTypeId/change-impact"
  );
  if (request.method === "POST" && ontologyLinkChangeImpactRoute) {
    try {
      const scope = requiredOntologyWorkingStateScope(url);
      await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "ontology Link Type change impact"
      });
      const candidate = await readJsonBodyWithSchema(request, ontologyLinkChangeCandidateRequestBodySchema);
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryWithProjectAccess(
        await ontologyRegistryForBranch(
          ontologyRegistryForLinkChange(
            ontologyService.registry({ projectId: scope.projectId, scope: "project" }),
            scope.projectId,
            kernelOptions
          ),
          context,
          url,
          tenant,
          kernelOptions
        ),
        url,
        user,
        context.persistence,
        tenant,
        context.projects
      );
      const impact = analyzeOntologyLinkChange({
        projectId: scope.projectId,
        linkTypeId: ontologyLinkChangeImpactRoute.linkTypeId,
        registry,
        candidate
      });
      sendJson(response, impact, impact.ok ? 200 : 409);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyLinkDraftRoute = matchRoutePath(url, "/api/ontology/links/:linkTypeId/drafts");
  if (request.method === "POST" && ontologyLinkDraftRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology Link Type draft",
        resource: { resourceKind: "link_type", resourceId: ontologyLinkDraftRoute.linkTypeId }
      });
      const body = await readJsonBodyWithSchema(request, ontologyLinkDraftRequestBodySchema);
      if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
        throw new HttpRouteError("Link Type draft payload is required", 400);
      }
      const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
      const registry = await ontologyRegistryWithProjectAccess(
        ontologyRegistryForLinkChange(
          ontologyService.registry({ projectId: scope.projectId, scope: "project" }),
          scope.projectId,
          kernelOptions
        ),
        url,
        user,
        context.persistence,
        tenant,
        context.projects
      );
      const impact = analyzeOntologyLinkChange({
        projectId: scope.projectId,
        linkTypeId: ontologyLinkDraftRoute.linkTypeId,
        registry,
        candidate: body.payload
      });
      if (!impact.ok) {
        sendJson(response, impact, 409);
        return true;
      }
      const created = await foundryConfig.createDraft({
        kind: "ontology",
        title: body.title,
        payload: { ...body.payload, linkChangeImpact: impact },
        projectId: scope.projectId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        createdBy: user.userId,
        notes: body.notes
      });
      sendJson(response, { ...created, linkChangeImpact: impact }, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const auxiliaryRoutes = [
    ["/api/ontology/shared-properties", buildOntologySharedPropertiesRouteResponse],
    ["/api/ontology/groups", buildOntologyGroupsRouteResponse],
    ["/api/ontology/interfaces", buildOntologyInterfacesRouteResponse],
    ["/api/ontology/value-types", buildOntologyValueTypesRouteResponse],
    ["/api/ontology/code-repositories", buildOntologyCodeRepositoriesRouteResponse]
  ] as const;
  const auxiliaryRoute = auxiliaryRoutes.find(([path]) => url.pathname === path);
  if (request.method === "GET" && auxiliaryRoute) {
    const ontology = await ontologyRegistryForAuxiliaryRead(context, ontologyService, url, user, tenant);
    sendJson(response, auxiliaryRoute[1](ontology));
    return true;
  }

  return false;
}

import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse,
  OntologyProjectScope
} from "#shared/ontology";
import { ontologyDefinitionScope, ontologyLinkTypeCandidates, ontologyResourceBinding, parseOntologyProjectDatasetDataSourceId } from "#shared/ontology";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { ONTOLOGY_MAIN_BRANCH_ID } from "../../ontology/branching/ontology_branch_model.js";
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
import { scopedDefinitionKey } from "../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import { ontologyRegistryForScopeAt } from "../../ontology/storage/platform_ontology_history.js";
import { analyzeOntologyLinkChange } from "../../ontology/change-impact/platform_ontology_link_change_impact.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { currentOntologyRegistry } from "./ontology_route_context.js";
import { ontologyHealthRequestScope, ontologyRegistryForBranch } from "./ontology_branch_registry.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";
import { restoreOntologyHistoryObjectType } from "./ontology_history_restore.js";
import {
  historicalOntologySourceIsVisible,
  ontologyRegistryForUrl,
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

async function readOntologyLinkChangeRegistry(requestContext: OntologyRouteRequestContext, projectId: string) {
  const { context, tenant, user } = requestContext;
  const { scopedRequest } = await ontologyHealthRequestScope(requestContext);
  const { url } = scopedRequest;
  const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
  const project = { ...tenant, projectId, scope: "project" as const };
  const ontology = context.ontology.registryForAuthoring?.(project) ?? context.ontology.registry(project);
  const published = ontologyRegistryForLinkChange(ontology, projectId, kernelOptions);
  const working = await ontologyRegistryForBranch(published, context, url, tenant, kernelOptions);
  const publishedRegistry = await ontologyRegistryWithProjectAccess(published, url, user, context.persistence, tenant, context.projects);
  return {
    registry: working === published ? publishedRegistry
      : await ontologyRegistryWithProjectAccess(working, url, user, context.persistence, tenant, context.projects),
    publishedRegistry,
    branchId: ontologyScopeFromUrl(url).branchId
  };
}

export async function handleOntologyRegistryRoutes(requestContext: OntologyRouteRequestContext): Promise<boolean> {
  const { request, response, url, context, user, tenant, foundryConfig } = requestContext;
  const ontologyService = context.ontology;

  if (request.method === "GET" && url.pathname === "/api/ontology") {
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    sendJson(response, await ontologyRegistryForRead(context, ontologyService, url, user, tenant, kernelOptions));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/catalog") {
    const includeDrafts = url.searchParams.get("includeDrafts") === "true";
    const includeSourceMappingContext = url.searchParams.get("includeSourceMappingContext") === "true";
    const includeWorkingContext = url.searchParams.get("includeWorkingContext") === "true";
    const needsWorkingRegistry = includeSourceMappingContext || includeWorkingContext;
    const projectDefinitionsOnly = url.searchParams.get("projectDefinitionsOnly") === "true";
    const { projectId, branchId = ONTOLOGY_MAIN_BRANCH_ID } = ontologyScopeFromUrl(url);
    if (projectDefinitionsOnly && (!projectId || includeDrafts || needsWorkingRegistry || branchId !== ONTOLOGY_MAIN_BRANCH_ID)) {
      throw new HttpRouteError("projectDefinitionsOnly requires a project and the published main catalog", 400);
    }
    const scopedCatalog = includeDrafts || needsWorkingRegistry
      ? await ontologyHealthRequestScope(requestContext)
      : undefined;
    if (scopedCatalog && !scopedCatalog.scope) {
      throw new HttpRouteError(includeWorkingContext
        ? "projectId is required for scoped Ontology catalog context"
        : includeSourceMappingContext
          ? "projectId is required for source mapping context"
          : "projectId is required when includeDrafts=true", 400);
    }
    const catalogUrl = scopedCatalog?.scopedRequest.url ?? url;
    const previewScope = includeDrafts ? scopedCatalog?.scope : undefined;
    const publishedUrl = previewScope && previewScope.branchId !== ONTOLOGY_MAIN_BRANCH_ID ? new URL(catalogUrl) : catalogUrl;
    if (publishedUrl !== catalogUrl) publishedUrl.searchParams.delete("branchId");
    const kernelOptions = await ontologyRouteKernelOptions(context, tenant);
    const registryUrl = needsWorkingRegistry ? catalogUrl : publishedUrl;
    const ontology = await ontologyRegistryForRead(context, ontologyService, registryUrl, user, tenant, kernelOptions);
    let catalogRegistry = ontology;
    let draftObjectTypes: OntologyObjectTypeDefinition[] = [];
    let draftLinks: OntologyLinkDefinition[] = [];
    if (previewScope) {
      if (!foundryConfig) throw new HttpRouteError("Foundry Config draft service is unavailable", 503);
      const published = registryUrl === publishedUrl ? ontology
        : await ontologyRegistryForRead(context, ontologyService, publishedUrl, user, tenant, kernelOptions);
      const { projectId, branchId } = previewScope;
      const drafts = await foundryConfig.listPendingOntologyDrafts({ ...tenant, projectId, branchId });
      const draftResources = ontologyDraftResourcesForCatalog(published, drafts, projectId);
      if (!needsWorkingRegistry && draftResources.registry !== published) {
        const survivingObjectKeys = new Set(draftResources.registry.objectTypes.map(scopedDefinitionKey));
        const survivingLinkKeys = new Set(draftResources.registry.links.map(scopedDefinitionKey));
        catalogRegistry = {
          ...published,
          objectTypes: published.objectTypes.filter(objectType => survivingObjectKeys.has(scopedDefinitionKey(objectType))),
          links: published.links.filter(link => survivingLinkKeys.has(scopedDefinitionKey(link)))
        };
      }
      if (draftResources.objectTypes.length || draftResources.links.length) {
        const scopedDrafts = ontologyRegistryForUrl({
          ...draftResources.registry,
          links: draftResources.links
        }, catalogUrl, kernelOptions, tenant.spaceId);
        const visibleDrafts = await ontologyRegistryWithProjectAccess(scopedDrafts, catalogUrl, user, context.persistence, tenant, context.projects);
        const visibleObjectKeys = new Set(visibleDrafts.objectTypes.map(scopedDefinitionKey));
        draftObjectTypes = draftResources.objectTypes.filter(objectType => visibleObjectKeys.has(scopedDefinitionKey(objectType)));
        draftLinks = visibleDrafts.links;
      }
    }
    if (projectDefinitionsOnly && projectId) {
      const belongsToProject = (definition: OntologyProjectScope, dataSources: string[]) => {
        const owner = ontologyDefinitionScope(definition).projectId;
        return owner ? owner === projectId : dataSources.some(
          (source) => parseOntologyProjectDatasetDataSourceId(source)?.projectId === projectId
        );
      };
      catalogRegistry = {
        ...catalogRegistry,
        objectTypes: catalogRegistry.objectTypes.filter((type) => belongsToProject(type, type.dataSources)),
        links: catalogRegistry.links.filter((link) => belongsToProject(link, link.dataSources)),
        sourceMappings: catalogRegistry.sourceMappings?.filter((mapping) => belongsToProject(mapping, [mapping.dataSourceId]))
      };
    }
    const catalog = buildOntologyCatalogRouteResponse(catalogRegistry, draftObjectTypes, draftLinks,
      includeSourceMappingContext ? scopedCatalog?.scope : undefined);
    sendJson(response, includeWorkingContext && scopedCatalog?.scope
      ? { ...catalog, workingContext: { ...scopedCatalog.scope, registry: ontology } }
      : catalog);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/ontology/history") {
    try {
      const scope = requiredOntologyWorkingStateScope(url);
      const at = url.searchParams.get("at")?.trim();
      if (!at || !Number.isFinite(new Date(at).getTime())) throw new HttpRouteError("a valid at timestamp is required", 400);
      const historical = await ontologyRegistryForScopeAt(foundryConfig, { ...scope, ...tenant }, at);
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
      await restoreOntologyHistoryObjectType({ ...requestContext, foundryConfig }, scope, body);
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
      const { registry } = await readOntologyLinkChangeRegistry(requestContext, scope.projectId);
      const impact = analyzeOntologyLinkChange({
        ...scope,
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
      const requireLinkEdit = (targetScope: typeof scope) => requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: targetScope,
        capability: "edit",
        area: "ontology Link Type draft",
        resource: { resourceKind: "link_type", resourceId: ontologyLinkDraftRoute.linkTypeId }
      });
      await requireLinkEdit(scope);
      const body = await readJsonBodyWithSchema(request, ontologyLinkDraftRequestBodySchema);
      if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
        throw new HttpRouteError("Link Type draft payload is required", 400);
      }
      const { registry, publishedRegistry, branchId } = await readOntologyLinkChangeRegistry(requestContext, scope.projectId);
      const impact = analyzeOntologyLinkChange({
        ...scope,
        linkTypeId: ontologyLinkDraftRoute.linkTypeId,
        registry,
        candidate: body.payload
      });
      if (!impact.ok) {
        sendJson(response, impact, 409);
        return true;
      }
      const binding = ontologyResourceBinding(impact);
      if (binding.resourceId && binding.resourceId !== scope.resourceId) await requireLinkEdit({ ...scope, ...binding });
      // Publication validates the cumulative change against the active contract.
      // The editor also keeps the impact against the working definition it showed.
      const branchEdit = Boolean(branchId && branchId !== "main");
      const publicationScope = { projectId: scope.projectId, ...binding };
      const affectsPublishedLink = branchEdit && ontologyLinkTypeCandidates(
        publishedRegistry.links, ontologyLinkDraftRoute.linkTypeId, publicationScope
      ).some(link => {
        const publishedBinding = ontologyResourceBinding(link);
        return publishedBinding.resourceId === binding.resourceId && publishedBinding.resourceType === binding.resourceType;
      });
      const publicationImpact = affectsPublishedLink ? analyzeOntologyLinkChange({
        ...publicationScope, linkTypeId: ontologyLinkDraftRoute.linkTypeId,
        registry: publishedRegistry, candidate: body.payload
      }) : impact;
      const created = await foundryConfig.createDraft({
        kind: "ontology",
        title: body.title,
        payload: {
          ...body.payload,
          ...binding,
          linkChangeImpact: publicationImpact,
          ...(branchEdit ? { branchLinkChangeImpact: impact } : {})
        },
        projectId: scope.projectId,
        ...(branchId ? { branchId } : {}),
        ...binding,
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

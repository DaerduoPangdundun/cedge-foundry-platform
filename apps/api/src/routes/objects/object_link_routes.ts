import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import {
  objectLinkTraversalRouteRequest,
  ObjectRouteError,
} from "../../platform/objects/http/route_model.js";
import {
  objectLinkAggregationRequestSchema,
  objectLinkTraversalRequestSchema
} from "./object_link_request_schemas.js";
import type {
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import { requireApplicationRestriction } from "../applications/application_restrictions.js";
import { routeObjectReadAccessRequest, type RouteObjectSetPrincipalContext } from "../access/route_object_set_principal.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "../route_auth.js";
import { resolveOntologyDraftBranchId } from "../ontology/ontology_branch_registry.js";
import { objectDraftPreviewAccess } from "./object_draft_preview_access.js";
import {
  traverseValidatedDraftObjectPreview,
  ValidatedDraftObjectPreviewError
} from "../../platform/objects/sources/platform_validated_draft_object_preview.js";

export interface ObjectLinkRouteContext extends RouteObjectSetPrincipalContext {
  objects: PlatformObjectService;
  projects?: PlatformProjectService;
  developerApplications?: DeveloperApplicationService;
  persistence?: PlatformPersistenceService;
  foundryConfig?: PlatformFoundryConfigService;
  ontology?: PlatformOntologyService;
  auth?: PlatformAuthService;
  namespace?: string;
}

export interface ObjectLinkRouteDependencies {
  requireObjectScopeAccess(
    request: IncomingMessage,
    url: URL,
    context: ObjectLinkRouteContext,
    mode: "read"
  ): Promise<void>;
  objectRouteScopeFromUrl(url: URL): PlatformProjectContextFilters & { scope?: "all" | "global" | "project" };
}

export async function handleObjectLinkRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ObjectLinkRouteContext,
  dependencies: ObjectLinkRouteDependencies
): Promise<boolean> {
  const { objects } = context;
  const { objectRouteScopeFromUrl, requireObjectScopeAccess } = dependencies;

  if (request.method === "POST" && url.pathname === "/api/object-links/traverse") {
    await requireObjectScopeAccess(request, url, context, "read");
    const traversal = await readJsonBodyWithSchema(request, objectLinkTraversalRequestSchema);
    await requireApplicationRestriction(request, {
      operation: "objects.traverse",
      projectId: objectRouteScopeFromUrl(url).projectId,
      resources: [
        { kind: "object_type", id: traversal.objectTypeId },
        { kind: "link_type", id: traversal.linkTypeId }
      ]
    }, context);
    sendJson(response, await objects.traverse(
      traversal,
      await routeObjectReadAccessRequest(request, url, context)
    ));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/object-links/aggregate") {
    if (!objects.aggregateLinks) {
      throw new ObjectRouteError("object link aggregation is not supported", 501);
    }
    await requireObjectScopeAccess(request, url, context, "read");
    const aggregation = await readJsonBodyWithSchema(request, objectLinkAggregationRequestSchema);
    await requireApplicationRestriction(request, {
      operation: "objects.traverse",
      projectId: objectRouteScopeFromUrl(url).projectId,
      resources: [
        { kind: "object_type", id: aggregation.objectTypeId },
        { kind: "object_type", id: aggregation.linkedObjectTypeId },
        { kind: "link_type", id: aggregation.linkTypeId }
      ]
    }, context);
    sendJson(response, await objects.aggregateLinks(
      aggregation,
      await routeObjectReadAccessRequest(request, url, context)
    ));
    return true;
  }

  const objectLinkRoute = matchRoutePath(url, "/api/objects/:objectTypeId/:objectId/links/:linkTypeId");
  if (request.method === "GET" && objectLinkRoute) {
    await requireObjectScopeAccess(request, url, context, "read");
    await requireApplicationRestriction(request, {
      operation: "objects.traverse",
      projectId: objectRouteScopeFromUrl(url).projectId,
      resources: [
        { kind: "object_type", id: objectLinkRoute.objectTypeId },
        { kind: "link_type", id: objectLinkRoute.linkTypeId }
      ]
    }, context);
    const traversal = objectLinkTraversalRouteRequest(url, {
      objectTypeId: objectLinkRoute.objectTypeId,
      objectId: objectLinkRoute.objectId,
      linkTypeId: objectLinkRoute.linkTypeId
    });
    if (url.searchParams.get("includeDrafts") === "true") {
      const { projectId, branchId: branchReference } = objectRouteScopeFromUrl(url);
      const persistence = context.persistence?.dataConnectionMirrorDataset;
      if (!projectId) throw new ObjectRouteError("projectId is required when includeDrafts=true", 400);
      if (!persistence || !context.foundryConfig || !context.ontology) {
        throw new ObjectRouteError("validated draft link traversal services are unavailable", 503);
      }
      const session = await requireRouteSessionUser(request, context.auth);
      const tenant = routeSessionTenantScope(session);
      const projectScope = { ...tenant, projectId, scope: "project" as const };
      const branchId = await resolveOntologyDraftBranchId(context, { projectId, branchId: branchReference }, tenant);
      const objectAccess = await routeObjectReadAccessRequest(request, url, context);
      try {
        sendJson(response, await traverseValidatedDraftObjectPreview({
          persistence,
          foundryConfig: context.foundryConfig,
          ontology: await (context.ontology.readRegistry?.(projectScope) ?? context.ontology.registry(projectScope)),
          ...objectDraftPreviewAccess(context, url, session.user, tenant, projectId, objectAccess),
          namespace: context.namespace?.trim() || "foundry",
          tenant,
          projectId,
          branchId,
          request: { ...traversal, projectId }
        }));
      } catch (error) {
        if (error instanceof ValidatedDraftObjectPreviewError) {
          throw new ObjectRouteError(error.message, error.statusCode);
        }
        throw error;
      }
      return true;
    }
    sendJson(response, await objects.traverse(
      traversal,
      await routeObjectReadAccessRequest(request, url, context)
    ));
    return true;
  }

  return false;
}

import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  OntologySchemaMigrationPlanRequest,
  OntologyWorkingState,
  OntologyWorkingStateConflictResolutionRequest,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStatePreviewStatusResponse,
  OntologyWorkingStateRebaseRequest,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateResourceReviewRequest,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { sendJson } from "../../http/http.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import type { PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../route_project_access.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess,
  resolveRouteOntologyProjectResourceVisibility,
  type OntologyProjectResourceTarget
} from "./ontology_project_access.js";
import {
  type OntologyRouteContext,
} from "./ontology_route_context.js";
import {
  ontologyScopeFromUrl,
  positiveInteger,
  requiredOntologyWorkingStateScope,
  type OntologyRouteScope
} from "./ontology_route_scope.js";
import {
  ontologySchemaMigrationPlanRequestBodySchema,
  ontologyWorkingStateConflictResolutionRequestBodySchema,
  ontologyWorkingStateRebaseRequestBodySchema,
  ontologyWorkingStateResourceReviewRequestBodySchema
} from "./ontology_request_schemas.js";

export async function handleOntologyWorkingStateRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: OntologyRouteContext,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  foundryConfig?: PlatformFoundryConfigService
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/ontology/working-states") {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const result = await foundryConfig.listOntologyWorkingStates({
        limit: positiveInteger(url.searchParams.get("limit"), 500),
        ...scope
      });
      const canSeeResource = await ontologyWorkingStateResourceVisibility(request, context, url);
      const workingStates = result.workingStates.filter((workingState) =>
        ontologyWorkingStateIsVisible(workingState, canSeeResource, user.userId)
      );
      sendJson(response, ontologyWorkingStatesWithVisibleResources(result, workingStates));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStateRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId");
  if (request.method === "GET" && ontologyWorkingStateRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const result = await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologyWorkingStateRoute.workingStateId,
        scope
      );
      sendJson(response, result);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStateHistoryRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/history");
  if (request.method === "GET" && ontologyWorkingStateHistoryRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologyWorkingStateHistoryRoute.workingStateId,
        scope
      );
      const history = await foundryConfig.getOntologyWorkingStateHistory(
        ontologyWorkingStateHistoryRoute.workingStateId,
        { limit: positiveInteger(url.searchParams.get("limit"), 200) },
        scope
      );
      sendJson(response, ontologyWorkingStateHistoryForVisibleState(history));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStatePreviewRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/preview-status");
  if (request.method === "GET" && ontologyWorkingStatePreviewRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const result = await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologyWorkingStatePreviewRoute.workingStateId,
        scope
      );
      sendJson(response, await ontologyWorkingStatePreviewStatus(
        result.workingState,
        context,
        user,
        tenant,
        scope.projectId
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStateRebaseRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/rebase");
  if (request.method === "POST" && ontologyWorkingStateRebaseRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const workingState = await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologyWorkingStateRebaseRoute.workingStateId,
        scope
      );
      const access = await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology working state rebase",
        resources: ontologyProjectTargets(workingState.workingState.affectedResources)
      });
      const body = await readJsonBodyWithSchema(request, ontologyWorkingStateRebaseRequestBodySchema) as OntologyWorkingStateRebaseRequest;
      sendJson(response, await foundryConfig.rebaseOntologyWorkingState(
        ontologyWorkingStateRebaseRoute.workingStateId,
        {
          actor: user.userId,
          ...(Number.isInteger(body.expectedRevision) ? { expectedRevision: body.expectedRevision } : {})
        },
        { ...scope, ...access.accessOptions }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStateReviewRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/resource-reviews");
  if (request.method === "POST" && ontologyWorkingStateReviewRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const body = await readJsonBodyWithSchema(request, ontologyWorkingStateResourceReviewRequestBodySchema) as OntologyWorkingStateResourceReviewRequest;
      if (!body.resource || (body.decision !== "approved" && body.decision !== "rejected")) {
        throw new HttpRouteError("resource and a valid review decision are required", 400);
      }
      const access = await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "review",
        area: "ontology resource review",
        ...(isPlatformProjectOntologyResourceKind(body.resource.kind)
          ? { resource: { resourceKind: body.resource.kind, resourceId: body.resource.id } }
          : {})
      });
      const administrativeOverrideReason = typeof body.administrativeOverrideReason === "string"
        ? body.administrativeOverrideReason.trim()
        : "";
      if (administrativeOverrideReason) {
        await requireRoutePermission(
          request,
          context.auth,
          PLATFORM_PERMISSION_PLATFORM_ADMIN,
          "platform administrator permission is required for ontology author self-approval"
        );
      }
      const workingState = await foundryConfig.getOntologyWorkingState(
        ontologyWorkingStateReviewRoute.workingStateId,
        { ...scope, ...access.accessOptions }
      );
      const canSeeResource = await ontologyWorkingStateResourceVisibility(request, context, url);
      if (!ontologyWorkingStateIsVisible(workingState.workingState, canSeeResource, user.userId)
        && !administrativeOverrideReason) {
        throw new HttpRouteError("ontology working state is not visible", 404);
      }
      const resourceIsAffected = workingState.workingState.affectedResources.some((resource) =>
        resource.id === body.resource.id && resource.kind === body.resource.kind
      );
      if (!resourceIsAffected) {
        throw new HttpRouteError("ontology working state resource is not visible", 404);
      }
      const resourceIsVisible = canSeeResource(body.resource);
      if (!resourceIsVisible && !administrativeOverrideReason) {
        throw new HttpRouteError("ontology working state resource is not visible", 404);
      }
      sendJson(response, await foundryConfig.reviewOntologyWorkingStateResource(
        ontologyWorkingStateReviewRoute.workingStateId,
        {
          resource: body.resource,
          decision: body.decision,
          actor: user.userId,
          ...(typeof body.comment === "string" && body.comment.trim() ? { comment: body.comment.trim() } : {}),
          ...(administrativeOverrideReason ? { administrativeOverrideReason } : {}),
          ...(Number.isInteger(body.expectedRevision) ? { expectedRevision: body.expectedRevision } : {})
        },
        { ...scope, ...access.accessOptions }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologySchemaMigrationPlanRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/schema-migration-plan");
  if (request.method === "POST" && ontologySchemaMigrationPlanRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const workingState = await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologySchemaMigrationPlanRoute.workingStateId,
        scope
      );
      const access = await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology schema migration plan",
        resources: ontologyProjectTargets(workingState.workingState.affectedResources)
      });
      const body = await readJsonBodyWithSchema(request, ontologySchemaMigrationPlanRequestBodySchema) as OntologySchemaMigrationPlanRequest;
      if (!Array.isArray(body.instructions) || !body.instructions.length) {
        throw new HttpRouteError("at least one schema migration instruction is required", 400);
      }
      sendJson(response, await foundryConfig.saveOntologySchemaMigrationPlan(
        ontologySchemaMigrationPlanRoute.workingStateId,
        {
          instructions: body.instructions,
          actor: user.userId,
          ...(Number.isInteger(body.expectedRevision) ? { expectedRevision: body.expectedRevision } : {})
        },
        { ...scope, ...access.accessOptions }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const ontologyWorkingStateResolveRoute = matchRoutePath(url, "/api/ontology/working-states/:workingStateId/resolve-conflicts");
  if (request.method === "POST" && ontologyWorkingStateResolveRoute) {
    try {
      if (!foundryConfig) throw new HttpRouteError("ontology working state service is unavailable", 503);
      const scope = requiredOntologyWorkingStateScope(url);
      const workingState = await visibleOntologyWorkingStateResponse(
        request,
        context,
        foundryConfig,
        url,
        user,
        ontologyWorkingStateResolveRoute.workingStateId,
        scope
      );
      const body = await readJsonBodyWithSchema(request, ontologyWorkingStateConflictResolutionRequestBodySchema) as OntologyWorkingStateConflictResolutionRequest;
      if (!Array.isArray(body.resolutions) || !body.resolutions.length) {
        throw new HttpRouteError("at least one conflict resolution is required", 400);
      }
      const canSeeResource = await ontologyWorkingStateResourceVisibility(request, context, url);
      if (body.resolutions.some((resolution) =>
        !workingState.workingState.affectedResources.some((resource) => resource.id === resolution.resource.id && resource.kind === resolution.resource.kind)
        || !canSeeResource(resolution.resource)
      )) {
        throw new HttpRouteError("ontology working state resource is not visible", 404);
      }
      const access = await requireRouteOntologyProjectResourcesAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        capability: "edit",
        area: "ontology conflict resolution",
        resources: ontologyProjectTargets(body.resolutions.map((resolution) => resolution.resource))
      });
      sendJson(response, await foundryConfig.resolveOntologyWorkingStateConflicts(
        ontologyWorkingStateResolveRoute.workingStateId,
        {
          resolutions: body.resolutions,
          actor: user.userId,
          ...(Number.isInteger(body.expectedRevision) ? { expectedRevision: body.expectedRevision } : {})
        },
        { ...scope, ...access.accessOptions }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }


  return false;
}

async function ontologyWorkingStatePreviewStatus(
  workingState: OntologyWorkingState,
  context: OntologyRouteContext,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  projectId: string
): Promise<OntologyWorkingStatePreviewStatusResponse> {
  const generatedAt = new Date().toISOString();
  const branchId = workingState.branchId?.trim();
  const objectTypeIds = [...new Set(workingState.affectedResources
    .filter((resource) => resource.kind === "object_type")
    .map((resource) => resource.id.trim())
    .filter(Boolean))].sort();
  const base = {
    ok: true as const,
    kind: "ontology_working_state_preview_status" as const,
    generatedAt,
    workingStateId: workingState.workingStateId,
    ...(branchId ? { branchId } : {})
  };
  if (!branchId || branchId === "main" || branchId === "master") {
    return { ...base, status: "not_applicable", source: "none", objectTypes: [], reason: "main_branch" };
  }
  if (!objectTypeIds.length) {
    return { ...base, status: "not_applicable", source: "none", objectTypes: [], reason: "no_object_types" };
  }
  if (!context.actionBranches) {
    return {
      ...base,
      status: "unavailable",
      source: "none",
      objectTypes: objectTypeIds.map((objectTypeId) => ({ objectTypeId, indexed: false })),
      reason: "provider_unavailable"
    };
  }
  const branch = await context.actionBranches.get({
    branchName: branchId,
    projectId,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    actor: user.userId
  });
  if (!branch) {
    return {
      ...base,
      status: "unavailable",
      source: "global_branching",
      objectTypes: objectTypeIds.map((objectTypeId) => ({ objectTypeId, indexed: false })),
      reason: "branch_not_found"
    };
  }
  if (
    branch.source !== "global_branching"
    || branch.branchName !== branchId
    || branch.projectId !== projectId
    || branch.organizationId !== tenant.organizationId
    || branch.spaceId !== tenant.spaceId
    || branch.authorizedActorId !== user.userId
  ) {
    throw new HttpRouteError("global branching preview scope does not match the authorized ontology request", 502);
  }
  const indexedObjectTypes = new Set(branch.indexedObjectTypeIds);
  const objectTypes = objectTypeIds.map((objectTypeId) => ({
    objectTypeId,
    indexed: indexedObjectTypes.has(objectTypeId)
  }));
  if (branch.status !== "active") {
    return {
      ...base,
      status: "unavailable",
      source: "global_branching",
      objectTypes,
      catalogRevision: branch.catalogRevision,
      reason: "branch_inactive"
    };
  }
  return {
    ...base,
    status: objectTypes.every((objectType) => objectType.indexed) ? "ready" : "incomplete",
    source: "global_branching",
    objectTypes,
    catalogRevision: branch.catalogRevision
  };
}

function ontologyProjectTargets(
  resources: OntologyWorkingStateResourceRef[]
): OntologyProjectResourceTarget[] {
  return resources.flatMap((resource) => {
    if (!isPlatformProjectOntologyResourceKind(resource.kind)) return [];
    return [{ resourceKind: resource.kind, resourceId: resource.id }];
  });
}

async function ontologyWorkingStateResourceVisibility(
  request: IncomingMessage,
  context: OntologyRouteContext,
  url: URL
): Promise<(resource: OntologyWorkingStateResourceRef) => boolean> {
  const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
    auth: context.auth,
    projects: context.projects,
    scope: ontologyScopeFromUrl(url),
    area: "ontology working state"
  });
  return (resource) => {
    const id = resource.id.trim();
    return Boolean(id && isPlatformProjectOntologyResourceKind(resource.kind)
      && visibility.canView({ resourceKind: resource.kind, resourceId: id }));
  };
}

function ontologyWorkingStateIsVisible(
  workingState: OntologyWorkingState,
  canSeeResource: (resource: OntologyWorkingStateResourceRef) => boolean,
  viewerId?: string
): boolean {
  // A newly created ontology resource is not present in the active registry
  // yet, so resource-level visibility cannot authorize its author's own
  // pending working state. Keep the exception scoped to the verified author
  // and non-terminal phases; published/rejected states continue to use the
  // normal project-scoped visibility rules.
  if (
    viewerId
    && workingState.createdBy === viewerId
    && workingState.phase !== "published"
    && workingState.phase !== "rejected"
  ) {
    return true;
  }
  return workingState.affectedResources.every(canSeeResource);
}

const ONTOLOGY_WORKING_STATE_HISTORY_SAFE_PAYLOAD_KEYS = [
  "ontologyVersionId",
  "publishedVersion",
  "draftKind",
  "phase",
  "revision",
  "status",
  "decision",
  "action",
  "resourceKind",
  "resourceId"
] as const;

function ontologyWorkingStateHistoryForVisibleState(
  response: OntologyWorkingStateHistoryResponse
): OntologyWorkingStateHistoryResponse {
  return {
    ...response,
    events: response.events.map((event) => ({
      ...event,
      // Working-state audit payloads may contain complete draft definitions,
      // connector details, or other project data. The manager only needs a
      // small set of scalar publication/review metadata, so never forward the
      // persisted payload wholesale from this project-scoped route.
      payload: Object.fromEntries(
        ONTOLOGY_WORKING_STATE_HISTORY_SAFE_PAYLOAD_KEYS.flatMap((key) => {
          const value = event.payload[key];
          return (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
            ? [[key, value]]
            : [];
        })
      )
    }))
  };
}

function ontologyWorkingStatesWithVisibleResources(
  response: OntologyWorkingStatesResponse,
  workingStates: OntologyWorkingState[]
): OntologyWorkingStatesResponse {
  return {
    ...response,
    workingStates,
    summary: {
      total: workingStates.length,
      draft: workingStates.filter((state) => state.phase === "draft").length,
      validated: workingStates.filter((state) => state.phase === "validated").length,
      inReview: workingStates.filter((state) => state.phase === "in_review").length,
      conflicted: workingStates.filter((state) => state.conflicts.length > 0).length,
      published: workingStates.filter((state) => state.phase === "published").length,
      rejected: workingStates.filter((state) => state.phase === "rejected").length
    }
  };
}

async function visibleOntologyWorkingStateResponse(
  request: IncomingMessage,
  context: OntologyRouteContext,
  foundryConfig: PlatformFoundryConfigService,
  url: URL,
  user: PlatformAuthUser,
  workingStateId: string,
  scope: OntologyRouteScope
): Promise<OntologyWorkingStateResponse> {
  const result = await foundryConfig.getOntologyWorkingState(workingStateId, scope);
  const canSeeResource = await ontologyWorkingStateResourceVisibility(request, context, url);
  if (!ontologyWorkingStateIsVisible(result.workingState, canSeeResource, user.userId)) {
    throw new HttpRouteError("ontology working state is not visible", 404);
  }
  return result;
}

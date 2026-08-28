import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpRouteError } from "../http/route_helpers.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  routeSessionTenantScope
} from "./route_auth.js";
import { requireRouteProjectAccess } from "./route_project_access.js";
import type { OntologyRouteContext } from "./ontology/ontology_route_context.js";
import {
  currentOntologyRegistry,
  ontologyControlPlaneNamespace
} from "./ontology/ontology_route_context.js";
import { ontologyScopeFromUrl } from "./ontology/ontology_route_scope.js";
import { handleOntologyBranchRoutes } from "./ontology/ontology_branch_routes.js";
import { handleOntologyLifecycleRoutes } from "./ontology/ontology_lifecycle_routes.js";
import { handleOntologyManagerRoutes } from "./ontology/ontology_manager_routes.js";
import { handleOntologyRegistryRoutes } from "./ontology/ontology_registry_routes.js";
import { handleOntologyWorkingStateRoutes } from "./ontology/ontology_working_state_routes.js";
import { handleOntologyRelationshipCandidateRoutes } from "./ontology/ontology_relationship_candidate_routes.js";
import { getOntologyBranch } from "../ontology/branching/ontology_branch_model.js";

export async function handleOntologyRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: OntologyRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/ontology")) {
    return false;
  }
  const session = await requireRouteSessionUser(request, context.auth);
  const user = session.user;
  const tenant = await requireOntologyScopeAccess(request, url, context, session);
  const foundryConfig = context.foundryConfig?.forTenant(tenant);
  const namespace = ontologyControlPlaneNamespace(context);

  const requestContext = { request, response, url, context, user, tenant, foundryConfig, namespace };
  if (await handleOntologyBranchRoutes(request, response, url, context, user, tenant)) return true;
  if (await handleOntologyWorkingStateRoutes(request, response, url, context, user, tenant, foundryConfig)) return true;

  if (await handleOntologyLifecycleRoutes(requestContext)) return true;
  if (await handleOntologyManagerRoutes(requestContext)) return true;
  if (await handleOntologyRelationshipCandidateRoutes(requestContext)) return true;

  if (await handleOntologyRegistryRoutes(requestContext)) return true;

  return false;
}

async function requireOntologyScopeAccess(
  request: IncomingMessage,
  url: URL,
  context: OntologyRouteContext,
  session: Awaited<ReturnType<typeof requireRouteSessionUser>>
): Promise<ResolvedPlatformTenantScope> {
  const scope = ontologyScopeFromUrl(url);
  if (url.searchParams.get("scope")?.trim() === "all") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "platform admin permission is required for full ontology registry scope"
    );
  }
  if (scope.projectId) {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      mode: "read",
      area: "ontology"
    });
    if (scope.branchId && scope.branchId !== "main") {
      if (!context.persistence) throw new HttpRouteError("ontology branch persistence is unavailable", 503);
      await getOntologyBranch({
        persistence: context.persistence,
        namespace: ontologyControlPlaneNamespace(context),
        tenant: {
          organizationId: access.organizationId,
          spaceId: access.spaceId
        },
        projectId: scope.projectId,
        branchId: scope.branchId,
        currentVersion: currentOntologyRegistry(context.ontology).version
      });
    }
    return {
      organizationId: access.organizationId,
      spaceId: access.spaceId
    };
  }
  return routeSessionTenantScope(session);
}

import type { IncomingMessage } from "node:http";
import { canonicalOntologyGroupId } from "../../ontology/registry/ontology_resource_derivation.js";
import {
  PLATFORM_PERMISSION_ONTOLOGY_EDIT,
  PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
  PLATFORM_PERMISSION_ONTOLOGY_PUBLISH,
  PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
  type PlatformAuthService,
  type PlatformAuthRouteSession
} from "../../platform/identity/platform_auth.js";
import {
  projectPrincipalOntologyCapabilities,
  projectPrincipalOntologyResourceCapabilities,
  projectPrincipalRole
} from "../../platform/projects/model/platform_project_model.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type {
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceKind
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { readRouteSession, sessionHasPlatformPermission } from "../route_auth.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessResult
} from "../access/route_project_access.js";

export type OntologyProjectCapability = "edit" | "manageObjectSecurity" | "review" | "publish";

export interface OntologyProjectCapabilities {
  edit: boolean;
  manageObjectSecurity: boolean;
  review: boolean;
  publish: boolean;
}

export interface OntologyProjectResourceTarget {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
}

export async function requireRouteOntologyProjectAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    capability: OntologyProjectCapability;
    area?: string;
    resource?: OntologyProjectResourceTarget;
  }
): Promise<RouteProjectAccessResult> {
  const area = options.area ?? "ontology";
  const resolved = await resolveRouteOntologyProjectAccess(request, {
    auth: options.auth,
    projects: options.projects,
    scope: options.scope,
    area,
    resource: options.resource
  });
  if (resolved.capabilities[options.capability]) return resolved.access;
  throw new HttpRouteError(
    `${area} requires matching account and project ontology ${options.capability} permission`,
    403
  );
}

export async function requireRouteOntologyProjectResourcesAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    capability: OntologyProjectCapability;
    area?: string;
    resources: OntologyProjectResourceTarget[];
  }
): Promise<RouteProjectAccessResult> {
  const area = options.area ?? "ontology";
  const resources = dedupeOntologyProjectResourceTargets(options.resources);
  const resolved = await resolveRouteOntologyProjectAccess(request, {
    auth: options.auth,
    projects: options.projects,
    scope: options.scope,
    area
  });
  const hydratedAccess = await hydrateRouteOntologyResourceAccess(
    resolved.access,
    options.projects,
    resources
  );
  if (!resolved.capabilities[options.capability]) {
    throw new HttpRouteError(
      `${area} requires matching account and project ontology ${options.capability} permission`,
      403
    );
  }
  const session = await readRouteSession(request, options.auth!);
  for (const resource of resources) {
    const capabilities = ontologyProjectCapabilitiesForAccess(hydratedAccess, session, resource);
    if (!capabilities[options.capability]) {
      throw new HttpRouteError(
        `${area} requires ontology ${options.capability} permission for ${resource.resourceKind} ${resource.resourceId}`,
        403
      );
    }
  }
  return hydratedAccess;
}

export async function requireRouteOntologyProjectResourcesViewAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    area?: string;
    resources: OntologyProjectResourceTarget[];
  }
): Promise<RouteProjectAccessResult> {
  const visibility = await resolveRouteOntologyProjectResourceVisibility(request, options);
  for (const resource of dedupeOntologyProjectResourceTargets(options.resources)) {
    if (!visibility.canView(resource)) {
      // Read checks conceal whether a restricted resource exists.
      throw new HttpRouteError(`${options.area ?? "ontology"} resource was not found`, 404);
    }
  }
  return visibility.access;
}

export async function resolveRouteOntologyProjectResourceVisibility(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    area?: string;
  }
): Promise<{
  access: RouteProjectAccessResult;
  canView: (resource: OntologyProjectResourceTarget) => boolean;
}> {
  const area = options.area ?? "ontology";
  const access = await requireRouteProjectAccess(request, {
    auth: options.auth,
    projects: options.projects,
    scope: options.scope,
    mode: "read",
    area
  });
  const hydratedAccess = await hydrateRouteOntologyResourceAccess(access, options.projects, []);
  const session = await readRouteSession(request, options.auth!);
  return {
    access: hydratedAccess,
    canView: (resource) => {
      const capabilities = hydratedAccess.project && hydratedAccess.actor
        ? projectPrincipalOntologyResourceCapabilities(hydratedAccess.project, {
            actor: hydratedAccess.actor,
            groups: hydratedAccess.actorGroups ?? []
          }, normalizedResourceTarget(resource))
        : new Set();
      return capabilities.has("view");
    }
  };
}

function dedupeOntologyProjectResourceTargets(
  resources: OntologyProjectResourceTarget[]
): OntologyProjectResourceTarget[] {
  const unique = new Map<string, OntologyProjectResourceTarget>();
  for (const resource of resources) {
    const target = normalizedResourceTarget(resource);
    if (!target.resourceId) continue;
    unique.set(`${target.resourceKind}:${target.resourceId}`, target);
  }
  return [...unique.values()];
}

function normalizedResourceTarget(resource: OntologyProjectResourceTarget): OntologyProjectResourceTarget {
  const resourceId = resource.resourceKind === "group"
    ? canonicalOntologyGroupId(resource.resourceId)
    : resource.resourceId.trim();
  return { ...resource, resourceId };
}

export async function resolveRouteOntologyProjectAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    area?: string;
    resource?: OntologyProjectResourceTarget;
  }
): Promise<{ access: RouteProjectAccessResult; capabilities: OntologyProjectCapabilities }> {
  const area = options.area ?? "ontology";
  const access = await requireRouteProjectAccess(request, {
    auth: options.auth,
    projects: options.projects,
    scope: options.scope,
    mode: "write",
    area
  });
  const resource = options.resource && normalizedResourceTarget(options.resource);
  const hydratedAccess = resource
    ? await hydrateRouteOntologyResourceAccess(access, options.projects, [resource])
    : access;
  const session = await readRouteSession(request, options.auth!);
  return {
    access: hydratedAccess,
    capabilities: ontologyProjectCapabilitiesForAccess(hydratedAccess, session, resource)
  };
}

async function hydrateRouteOntologyResourceAccess(
  access: RouteProjectAccessResult,
  projects: PlatformProjectService | undefined,
  resources: OntologyProjectResourceTarget[]
): Promise<RouteProjectAccessResult> {
  if (!access.project || !projects?.hydrateOntologyResourceAccess) return access;
  return {
    ...access,
    project: await projects.hydrateOntologyResourceAccess(
      access.project,
      resources,
      access.accessOptions
    )
  };
}

function ontologyProjectCapabilitiesForAccess(
  access: RouteProjectAccessResult,
  session: PlatformAuthRouteSession,
  resource?: OntologyProjectResourceTarget
): OntologyProjectCapabilities {
  const projectRole = access.project && access.actor
    ? projectPrincipalRole(access.project, { actor: access.actor, groups: access.actorGroups ?? [] })
    : null;
  const projectCapabilities = access.project && access.actor
    ? projectPrincipalOntologyCapabilities(access.project, {
        actor: access.actor,
        groups: access.actorGroups ?? []
      })
    : new Set();
  const resourceCapabilities = resource && access.project && access.actor
    ? projectPrincipalOntologyResourceCapabilities(access.project, {
        actor: access.actor,
        groups: access.actorGroups ?? []
      }, resource)
    : undefined;
  const delegated = (permission: PlatformProjectOntologyCapability) => (
    projectRole === "owner" || projectRole === "member"
  ) && projectCapabilities.has(permission) && sessionHasPlatformPermission(session, permission);
  const resourceAllows = (permission: PlatformProjectOntologyCapability) =>
    !resourceCapabilities || resourceCapabilities.has(permission);
  return {
    edit: delegated(PLATFORM_PERMISSION_ONTOLOGY_EDIT)
      && resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_EDIT),
    manageObjectSecurity: delegated(PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE)
      && resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE),
    review: delegated(PLATFORM_PERMISSION_ONTOLOGY_REVIEW)
      && resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_REVIEW),
    publish: delegated(PLATFORM_PERMISSION_ONTOLOGY_PUBLISH)
      && resourceAllows(PLATFORM_PERMISSION_ONTOLOGY_PUBLISH)
  };
}

import type { IncomingMessage } from "node:http";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type { PlatformAuthUser, PlatformPrincipalSource } from "#shared/identity";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { projectPrincipalRole } from "../platform/projects/platform_project_model.js";
import { projectManageAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import { HttpRouteError, routeErrorStatus } from "../http/route_helpers.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "./route_auth.js";
import { objectSetPrincipalFromSession } from "./route_object_set_principal.js";

export type RouteProjectAccessMode = "read" | "write";

export interface RouteProjectAccessResult {
  accessOptions: PlatformProjectAccessOptions;
  actor?: string;
  actorGroups?: string[];
  actorPermissions: string[];
  principalSource: PlatformPrincipalSource;
  principal: PlatformObjectSetPrincipal;
  organizationId: string;
  project?: PlatformProjectRecord;
  resource?: PlatformProjectResourceRecord;
  spaceId: string;
  unrestricted: boolean;
  authUser: PlatformAuthUser;
}

export async function requireRouteProjectAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope?: PlatformProjectContextFilters;
    mode?: RouteProjectAccessMode;
    area?: string;
  }
): Promise<RouteProjectAccessResult> {
  const scope = options.scope ?? {};
  const mode = options.mode ?? "read";
  const area = options.area ?? "project";
  if (!options.auth) {
    throw new HttpRouteError("authentication required", 401);
  }

  const session = await requireRouteSessionUser(request, options.auth);
  const actor = session.user.userId;
  const actorGroups = uniqueRouteProjectGroups([
    ...(session.principal?.groups ?? []),
    ...(session.user.groups ?? [])
  ]);
  const actorPermissions = uniqueRouteProjectGroups([
    ...(session.principal?.permissions ?? []),
    ...(session.user.permissions ?? [])
  ]);
  const actorMarkingIds = uniqueRouteProjectGroups([
    ...(session.principal?.markingIds ?? []),
    ...(session.user.markingIds ?? [])
  ]);
  if (!scope.projectId) {
    throw new HttpRouteError(`${area} access requires projectId`, 400);
  }
  if (!options.projects) {
    throw new HttpRouteError(`${area} project service is unavailable`, 503);
  }
  const tenant = routeSessionTenantScope(session);

  const unrestricted = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE);
  const accessOptions: PlatformProjectAccessOptions = {
    actor,
    ...tenant,
    ...(actorGroups.length ? { actorGroups } : {}),
    ...(actorPermissions.length ? { actorPermissions } : {}),
    ...(actorMarkingIds.length ? { actorMarkingIds } : {}),
    ...(unrestricted ? projectManageAccessElevation(actor) : {})
  };
  const project = (await options.projects.getProject(scope.projectId, accessOptions)).project;
  if (!project) {
    throw new HttpRouteError(`${area} project access is forbidden`, 403);
  }
  if (mode === "write" && !unrestricted) {
    const role = projectPrincipalRole(project, { actor, groups: actorGroups });
    if (role !== "owner" && role !== "member") {
      throw new HttpRouteError(`${area} project write access is forbidden`, 403);
    }
  }
  const resource = scope.resourceId
    ? await requireRouteProjectResource(options.projects, scope, accessOptions, area)
    : undefined;
  return {
    accessOptions,
    actor,
    ...(actorGroups.length ? { actorGroups } : {}),
    actorPermissions,
    principalSource: session.principal?.source ?? "verified_session",
    principal: objectSetPrincipalFromSession(session),
    ...tenant,
    project,
    ...(resource ? { resource } : {}),
    unrestricted,
    authUser: session.user
  };
}

async function requireRouteProjectResource(
  projects: PlatformProjectService,
  scope: PlatformProjectContextFilters,
  accessOptions: PlatformProjectAccessOptions,
  area: string
): Promise<PlatformProjectResourceRecord> {
  if (!projects.getResource) {
    throw new HttpRouteError(`${area} project resource lookup service is unavailable`, 503);
  }
  const resource = await readRouteProjectResourceById(projects, scope, accessOptions);
  if (!resource) {
    throw new HttpRouteError(`${area} project resource not found`, 404);
  }
  if (scope.resourceType && resource.resourceType !== scope.resourceType) {
    throw new HttpRouteError(`${area} project resource type mismatch`, 409);
  }
  if (resource.status === "archived" || resource.status === "deleted") {
    throw new HttpRouteError(
      resource.status === "archived" ? `${area} project resource is archived` : `${area} project resource not found`,
      resource.status === "archived" ? 410 : 404
    );
  }
  return resource;
}

async function readRouteProjectResourceById(
  projects: PlatformProjectService,
  scope: PlatformProjectContextFilters,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(scope.projectId!, scope.resourceId!, accessOptions)).resource;
  } catch (error) {
    if (routeErrorStatus(error) === 404) return null;
    throw error;
  }
}

function uniqueRouteProjectGroups(groups: string[]): string[] {
  return Array.from(new Set(groups.map((group) => group.trim()).filter(Boolean)));
}

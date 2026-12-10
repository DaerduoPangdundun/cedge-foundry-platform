import type { PlatformObjectSetPrincipal } from "#shared/objects";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PLATFORM_PERMISSION_PROJECT_MANAGE
} from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectPermissionAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { ActionAttachmentObjectAccessResolver } from "./action_attachment_service.js";

export function createActionAttachmentObjectAccessResolver(options: {
  resolvePrincipal(
    principalId: string,
    tenant: { organizationId: string; spaceId: string }
  ): Promise<PlatformObjectSetPrincipal | null>;
  projects: Pick<PlatformProjectService, "getProject">;
}): ActionAttachmentObjectAccessResolver {
  return async (principalId, scope) => {
    const principal = await options.resolvePrincipal(principalId, scope);
    if (!principal || principal.id !== principalId) return null;
    const elevationPermission = principal.permissions?.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN)
      ? PLATFORM_PERMISSION_PLATFORM_ADMIN
      : principal.permissions?.includes(PLATFORM_PERMISSION_PROJECT_MANAGE)
        ? PLATFORM_PERMISSION_PROJECT_MANAGE
        : null;
    const project = (await options.projects.getProject(scope.projectId, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      ...(elevationPermission ? {
        actor: principalId,
        ...projectPermissionAccessElevation(principalId, elevationPermission)
      } : {
        actor: principalId,
        ...(principal.groups?.length ? { actorGroups: principal.groups } : {})
      })
    })).project;
    if (!project) return null;
    return {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      projectId: scope.projectId,
      scope: "project",
      mode: "read",
      principal
    };
  };
}

import { createHash } from "node:crypto";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformOperationCredentialSource } from "#shared/platform-operations";
import type { PlatformAuthService } from "../identity/platform_auth.js";
import { intersectPlatformPrincipal } from "../identity/access/platform_principal_authority.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../projects/access/platform_project_access_elevation.js";
import { projectPrincipalRole } from "../projects/model/platform_project_model.js";
import { assertProjectLifecycleOperation } from "../projects/lifecycle/platform_project_lifecycle.js";
import {copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import { PlatformOperationError, type PlatformOperationContext } from "./platform_operation_registry.js";

export interface PlatformOperationAuthorityServices {
  auth(): PlatformAuthService | undefined;
  projects(): PlatformProjectService | undefined;
}
export interface PlatformOperationProjectAuthorityOptions {
  mode?: "read" | "write";
  allowTenant?: boolean;
  requireResource?: boolean;
  requireActiveResource?: boolean;
  resourceTypes?: readonly string[];
  allowedPrincipalSources?: readonly PlatformOperationCredentialSource[];
  requiredPermissions?: readonly string[];
}

export const platformOperationAuthorityDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};

/** Resolve current identity and actual project/resource ACL; domain handlers still authorize their business sources. */
export async function resolvePlatformOperationProjectAuthority(services: Pick<PlatformOperationAuthorityServices,"projects"> & {auth():Pick<PlatformAuthService,"resolveObjectSecurityPrincipal">|undefined}, context: PlatformOperationContext,
  options: PlatformOperationProjectAuthorityOptions = {}) {
  const deny = () => new PlatformOperationError("operation_scope_unavailable", "The operation scope or current permissions are unavailable.", 403);
  try {
    const { actor, organizationId, spaceId } = context, ceiling = context.access.principal;
    if (!actor || !organizationId || !spaceId || ceiling?.id !== actor || context.access.organizationId !== organizationId || context.access.spaceId !== spaceId
      || !(options.allowedPrincipalSources ?? (options.mode === "write" ? ["verified_session", "api_key"] : ["verified_session", "api_key", "mcp_oauth"]))
        .includes(ceiling.source as PlatformOperationCredentialSource)) throw deny();
    const auth = services.auth(), projects = services.projects();
    if (!auth?.resolveObjectSecurityPrincipal || !projects) throw new PlatformOperationError("operation_authority_unavailable", "Operation authority services are unavailable.", 503);
    const current = await auth.resolveObjectSecurityPrincipal(actor, { organizationId, spaceId });
    if (!current || current.id !== actor) throw deny();
    const principal = intersectPlatformPrincipal(current, ceiling);
    if ((options.requiredPermissions ?? []).some(permission => !principal.permissions?.includes(permission))) throw deny();
    const projectAccess = { organizationId, spaceId, actor, actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [],
      actorMarkingIds: principal.markingIds ?? [], ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(actor) : {}) };
    const projectId = context.access.projectId, resourceId = context.access.resourceId, resourceType = context.access.resourceType;
    if (!projectId && (!options.allowTenant || resourceId || resourceType || options.requireResource || options.mode === "write")) throw deny();
    const project = projectId ? (await projects.getProject(projectId, projectAccess)).project : undefined;
    if (projectId && (!project || project.projectId !== projectId || project.metadata?.directoryVisibility === "internal")) throw deny();
    if (project) assertProjectLifecycleOperation(project, options.mode === "write" ? "write" : "read");
    const role = project ? projectPrincipalRole(project, { actor, groups: principal.groups ?? [] }) : undefined;
    const canWrite = Boolean(project && project.status === "active" && (principal.permissions?.includes("project.manage") || role === "owner" || role === "member"));
    if (options.mode === "write" && !canWrite) throw deny();
    if (Boolean(resourceId) !== Boolean(resourceType) || options.requireResource && !resourceId) throw deny();
    const resource = projectId && resourceId && projects.getResource ? (await projects.getResource(projectId, resourceId, projectAccess)).resource : undefined;
    if (resourceId && (!resource || resource.projectId !== projectId || resource.resourceId !== resourceId || resource.resourceType !== resourceType
      || options.requireActiveResource && resource.status !== "active" || options.resourceTypes && !options.resourceTypes.includes(resource.resourceType))) throw deny();
    const access: PlatformObjectSetAccessRequest = { ...context.access, organizationId, spaceId, principal, mode: options.mode === "write" ? "use" : "read",
      ...(projectId ? { datasourceAccess: { source: "project_acl", projectIds: [projectId], verifiedAt: new Date().toISOString() } } : {}) };
    copyPlatformModelAccessContext(context.access,access);
    const fingerprint = platformOperationAuthorityDigest({ actor, organizationId, spaceId, principal, projectId, projectStatus: project?.status, role,
      resourceId, resourceType, resourceStatus: resource?.status });
    return { actor, organizationId, spaceId, principal, projectAccess, project, resource, access, role, canWrite, fingerprint };
  } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as { status?: number } | null)?.status;
    throw new PlatformOperationError("operation_scope_unavailable", "The operation scope or current permissions are unavailable.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 503);
  }
}

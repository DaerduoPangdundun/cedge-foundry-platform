import type {ToolResultRecord} from "#shared";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformProjectAccessOptions, PlatformProjectResourceRecord, PlatformProjectService} from "../../projects/platform_project_contract.js";
import {assertProjectLifecycleOperation} from "../../projects/lifecycle/platform_project_lifecycle.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";

export class ToolResultSourceAccessError extends Error {
  readonly publicMessage: string;
  constructor(message: string, readonly status = 400) { super(message); this.publicMessage = message; }
}
/** Server-owned identity; every call resolves the current principal rather than accepting grants from the caller. */
export type ToolResultSourceIdentity = {actor: string; organizationId: string; spaceId: string; projectId?: string};
export type ToolResultProjectFileSource = {resourceId: string; fileId: string; sha256: string; sizeBytes?: number};
export type ToolResultSourceAuthorityServices = {auth?: PlatformAuthService; projects?: PlatformProjectService};
const validId = (value: unknown): value is string => typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 200;

/** Shared preflight keeps HTTP validation order without copying source policy. */
export function assertToolResultProjectFileSourceServices(context: ToolResultSourceAuthorityServices,
  record: ToolResultRecord, sources: ToolResultProjectFileSource[]) {
  if (!validId(record.projectId) || sources.length > 8
    || new Set(sources.map(source => source.fileId)).size !== sources.length
    || sources.some(source => !validId(source.resourceId) || !validId(source.fileId) || !/^[a-f0-9]{64}$/u.test(source.sha256)
      || source.sizeBytes !== undefined && (!Number.isSafeInteger(source.sizeBytes) || source.sizeBytes < 0))) {
    throw new ToolResultSourceAccessError("Tool result source references are invalid.", 409);
  }
  if (!context.projects?.getProject || !context.projects.getResource || !context.projects.listResourceFiles
    || !context.auth?.resolveObjectSecurityPrincipal) throw new ToolResultSourceAccessError("Tool result source authorization is unavailable.", 503);
  return {projectId: record.projectId, projects: context.projects,
    getResource: context.projects.getResource.bind(context.projects),
    resolvePrincipal: context.auth.resolveObjectSecurityPrincipal.bind(context.auth)};
}

/** Reauthorizes small sealed file references without loading source bytes or creating resource versions. */
export async function authorizeToolResultProjectFileSourceAccess(
  context: ToolResultSourceAuthorityServices, identity: ToolResultSourceIdentity, record: ToolResultRecord, sources: ToolResultProjectFileSource[],
  options: {allowedResourceIds?: readonly string[]} = {}): Promise<PlatformProjectAccessOptions> {
  const {projectId, projects, getResource, resolvePrincipal} = assertToolResultProjectFileSourceServices(context, record, sources);
  if (![identity.actor, identity.organizationId, identity.spaceId].every(validId)
    || identity.projectId !== undefined && identity.projectId !== record.projectId) throw new ToolResultSourceAccessError("Tool result source identity is invalid.", 403);
  const {actor, organizationId, spaceId} = identity, tenant = {organizationId, spaceId};
  const principal = await resolvePrincipal(actor, tenant);
  if (!principal || principal.id !== actor) throw new ToolResultSourceAccessError("Tool result source actor is unavailable.", 403);
  const permissions = principal.permissions ?? [];
  const access: PlatformProjectAccessOptions = {actor, ...tenant, actorGroups: principal.groups ?? [], actorPermissions: permissions,
    actorMarkingIds: principal.markingIds ?? [], ...(permissions.includes("project.manage") ? projectManageAccessElevation(actor) : {})};
  const project = (await projects.getProject(projectId, access)).project;
  if (!project) throw new ToolResultSourceAccessError("Tool result source project access is forbidden.", 403);
  assertProjectLifecycleOperation(project, "read");
  for (const source of sources) {
    if (options.allowedResourceIds && !options.allowedResourceIds.includes(source.resourceId)) throw new ToolResultSourceAccessError("Tool result source is outside the current application resources.", 403);
    const resource: PlatformProjectResourceRecord | null | undefined = (await getResource(projectId, source.resourceId, access)).resource;
    if (!resource || resource.projectId !== record.projectId || resource.resourceId !== source.resourceId || resource.status !== "active") {
      throw new ToolResultSourceAccessError("Tool result source resource is unavailable.", 404);
    }
    let cursor: string | undefined, found = false;
    const cursors = new Set<string>();
    for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
      const page = await projects.listResourceFiles(projectId, source.resourceId, {...access, limit: 200, ...(cursor ? {cursor} : {})});
      const file = page.items.find(item => item.fileId === source.fileId);
      if (file) {
        if (file.projectId !== record.projectId || file.resourceId !== source.resourceId || file.sha256 !== source.sha256
          || source.sizeBytes !== undefined && file.sizeBytes !== source.sizeBytes) throw new ToolResultSourceAccessError("Tool result source file changed.", 409);
        found = true; break;
      }
      cursor = page.page.nextCursor ?? undefined;
      if (!cursor) break;
      if (cursors.has(cursor)) throw new ToolResultSourceAccessError("Tool result source directory repeated a cursor.", 409);
      cursors.add(cursor);
      if (pageNumber === 19) throw new ToolResultSourceAccessError("Tool result source directory exceeds its bounded lookup.", 413);
    }
    if (!found) throw new ToolResultSourceAccessError("Tool result source file is unavailable.", 404);
  }
  return access;
}

import type { WorkshopDraftPayload } from "#shared/workshop";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformWorkshopService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { projectManageAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import { projectPrincipalRole } from "../platform/projects/model/platform_project_model.js";
import { WorkshopRunError } from "./workshop_run_service.js";
import { workshopPublicationSha256 } from "./workshop_publication_sealing.js";

export interface WorkshopPublicationAuthority {
  draftId: string; appId: string; projectId: string; resourceId: string; resourceType: "runtime-workshop";
  version: number; payloadSha256: string; payload: WorkshopDraftPayload;
  actor: string; organizationId: string; spaceId: string; access: PlatformObjectSetAccessRequest;
  reauthorize(): Promise<void>;
}
export interface WorkshopPublicationContext {
  actor: string; organizationId: string; spaceId: string; access: PlatformObjectSetAccessRequest;
}
export async function resolveWorkshopPublicationAuthority(
  services: { workshop: PlatformWorkshopService; projects?: PlatformProjectService; auth?: PlatformAuthService },
  context: WorkshopPublicationContext,
  target: { draftId: string; version: number; payloadSha256: string }
): Promise<WorkshopPublicationAuthority> {
  const unavailable = () => new WorkshopRunError("Published Workshop application is unavailable in this scope", 404);
  const trusted = structuredClone(context), pin = structuredClone(target);
  async function resolve() {
    const { access, actor, organizationId, spaceId } = trusted;
    if (!services.projects?.getResource || !actor || !organizationId || !spaceId || access.principal?.id !== actor
      || access.organizationId !== organizationId || access.spaceId !== spaceId || !access.projectId || !access.resourceId || access.resourceType !== "runtime-workshop"
      || !Number.isSafeInteger(pin.version) || pin.version < 1 || !/^[a-f0-9]{64}$/.test(pin.payloadSha256)) throw unavailable();
    const resolved = services.auth ? await services.auth.resolveExecutionActor?.(actor, { organizationId, spaceId }) : undefined;
    if (services.auth && !resolved) throw unavailable();
    const ceiling = access.principal;
    const currentPrincipal = resolved?.principal ?? ceiling;
    const intersect = (current: readonly string[] | undefined, original: readonly string[] | undefined) => (original ?? []).filter(value => current?.includes(value));
    const principal = { ...ceiling, groups: intersect(currentPrincipal.groups, ceiling.groups), permissions: intersect(currentPrincipal.permissions, ceiling.permissions), markingIds: intersect(currentPrincipal.markingIds, ceiling.markingIds),
      roles: intersect(currentPrincipal.roles, ceiling.roles), organizationIds: intersect(currentPrincipal.organizationIds, ceiling.organizationIds), classificationIds: intersect(currentPrincipal.classificationIds, ceiling.classificationIds),
      attributes: Object.fromEntries(Object.entries(ceiling.attributes ?? {}).filter(([key, value]) => workshopPublicationSha256(value) === workshopPublicationSha256(currentPrincipal.attributes?.[key]))) };
    if (currentPrincipal.id !== actor || principal.id !== actor) throw unavailable();
    const sourceAccess = { organizationId, spaceId, actor, actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
      ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(actor) : {}) };
    const project = (await services.projects.getProject(access.projectId, sourceAccess)).project;
    if (!project || project.status !== "active" || project.metadata?.directoryVisibility === "internal") throw unavailable();
    if (access.mode === "use" && !principal.permissions?.includes("project.manage") && !["owner", "member"].includes(projectPrincipalRole(project, { actor, groups: principal.groups ?? [] }) ?? "")) throw new WorkshopRunError("Workshop write access is forbidden", 403);
    const resource = (await services.projects.getResource(access.projectId, access.resourceId, sourceAccess)).resource;
    if (!resource || resource.status !== "active" || resource.resourceType !== "runtime-workshop" || resource.projectId !== access.projectId || resource.resourceId !== access.resourceId) throw unavailable();
    const current = await services.workshop.getPublishedApp(pin.draftId, { ...sourceAccess, projectId: access.projectId, resourceId: access.resourceId, resourceType: "runtime-workshop" });
    if (!current || current.projectId !== access.projectId || current.resourceId !== access.resourceId || current.resourceType !== "runtime-workshop" || current.draftId !== pin.draftId) throw unavailable();
    // Sharing applies to all historical publications and is always read from the current record.
    if (current.sharePolicy && !["project_members", "explicit_members"].includes(current.sharePolicy.mode)) throw unavailable();
    if (current.sharePolicy?.mode === "explicit_members" && !current.sharePolicy.members.some(member => member.principalId === actor && member.role === "viewer")) throw unavailable();
    const historical = current.versionHistory?.filter(version => version.version === pin.version) ?? [];
    if (historical.length > 1 || current.version === pin.version && historical.some(version => workshopPublicationSha256(version.payload) !== workshopPublicationSha256(current.payload))) throw unavailable();
    const snapshot = current.version === pin.version ? current : historical[0];
    if (!snapshot || workshopPublicationSha256(snapshot.payload) !== pin.payloadSha256) throw unavailable();
    return { draftId: current.draftId, appId: current.appId, projectId: current.projectId, resourceId: current.resourceId, resourceType: "runtime-workshop" as const,
      version: pin.version, payloadSha256: pin.payloadSha256, payload: structuredClone(snapshot.payload), actor, organizationId, spaceId,
      access: { ...access, principal } };
  }
  const authority: WorkshopPublicationAuthority = { ...await resolve(), reauthorize: async () => {
    const current = await resolve();
    // Keep downstream access references constrained by fresh grants, including after awaits.
    Object.assign(authority.access.principal!, current.access.principal);
  } };
  return authority;
}

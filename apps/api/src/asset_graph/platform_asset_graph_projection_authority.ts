import type {PlatformRuntimeServices} from "../core/runtime/platform_runtime_services.js";
import type {AssetGraphProjectionRequest} from "./platform_asset_graph_read_contract.js";
import {intersectPlatformPrincipal} from "../platform/identity/access/platform_principal_authority.js";
import {projectManageAccessElevation} from "../platform/projects/access/platform_project_access_elevation.js";
import type {PlatformProjectAccessOptions} from "../platform/projects/platform_project_contract.js";
import {ontologySourceDigest} from "../ontology/sources/ontology_source_errors.js";
export const assetGraphReadDigest = ontologySourceDigest;
export const assetGraphReadError = (message = "Current project asset graph authority is unavailable.", status = 403): never => {throw Object.assign(new Error(message), {status, publicMessage: message, code: "asset_graph_unavailable"});};
export async function resolveAssetGraphProjectionAuthority(services: Pick<PlatformRuntimeServices, "projects">, request: AssetGraphProjectionRequest) {
  const {consumer} = request, projects = services.projects;
  if (!projects?.getResource || !consumer || consumer.actorId !== consumer.principal.id || consumer.organizationId !== request.organizationId || consumer.spaceId !== request.spaceId)
    return assetGraphReadError();
  const current = await consumer.resolvePrincipal(consumer.actorId, {organizationId: request.organizationId, spaceId: request.spaceId});
  if (!current || current.id !== consumer.actorId) return assetGraphReadError();
  const principal = intersectPlatformPrincipal(current, consumer.principal);
  const access: PlatformProjectAccessOptions = {actor: consumer.actorId, organizationId: request.organizationId, spaceId: request.spaceId,
    actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
    ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(consumer.actorId) : {})};
  const project = (await projects.getProject(request.projectId, access)).project;
  if (!project || project.status !== "active" || project.metadata?.directoryVisibility === "internal") return assetGraphReadError();
  if (Boolean(request.resourceId) !== Boolean(request.resourceType)) return assetGraphReadError();
  if (request.resourceId) {
    const resource = (await projects.getResource(request.projectId, request.resourceId, access)).resource;
    if (!resource || resource.status !== "active" || resource.resourceType !== request.resourceType) return assetGraphReadError();
  }
  return {projects, access, principal, project, objectAccess: {organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId,
    ...(request.resourceId ? {resourceId: request.resourceId, resourceType: request.resourceType} : {}), principal, mode: "read" as const, scope: "project" as const}};
}
export async function omitDenied<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {return await work();} catch (error) {if ([403,404,410,422].includes(Number((error as {status?: number})?.status))) return undefined; throw error;}
}

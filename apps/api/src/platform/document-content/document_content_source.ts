import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {DocumentContentAccessScope} from "./document_content_contract.js";
import {readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {projectManageAccessElevation} from "../projects/access/platform_project_access_elevation.js";
import {resolveProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import {createHash} from "node:crypto";
export const documentContentDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export class DocumentContentError extends Error {
  readonly publicMessage: string;
  constructor(readonly code: string, message: string, readonly status = 403) {super(message); this.publicMessage = message;}
}
export function documentContentDenied(message = "Document source or its current permissions are unavailable.", status = 403): never {
  throw new DocumentContentError("document_content_unavailable", message, status);
}
export async function documentContentSource(projects: PlatformProjectService, scope: DocumentContentAccessScope) {
  scope.signal?.throwIfAborted();
  const access = scope.objectAccess, original = access && readPlatformModelAccessContext(access);
  if (!access || !original || !access.projectId || !access.resourceId || access.resourceType !== "upload-files"
    || access.organizationId !== original.organizationId || access.spaceId !== original.spaceId || access.principal?.id !== original.actorId
    || scope.projectId !== access.projectId || scope.resourceId !== access.resourceId || scope.resourceType !== access.resourceType
    || scope.organizationId !== access.organizationId || scope.spaceId !== access.spaceId) return documentContentDenied();
  const current = await original.resolvePrincipal(original.actorId, {organizationId: original.organizationId, spaceId: original.spaceId});
  if (!current || current.id !== original.actorId) return documentContentDenied();
  const principal = intersectPlatformPrincipal(current, access.principal);
  const projectAccess = {organizationId: access.organizationId, spaceId: access.spaceId, actor: original.actorId, actorGroups: principal.groups,
    actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
    ...(principal.permissions.includes("project.manage") ? projectManageAccessElevation(original.actorId) : {})};
  const project = (await projects.getProject(access.projectId, projectAccess)).project;
  if (!project || project.status !== "active" || project.metadata?.directoryVisibility === "internal") return documentContentDenied();
  const snapshot = await resolveProjectFileSnapshot(projects, access.projectId, access.resourceId, projectAccess);
  scope.signal?.throwIfAborted();
  return {snapshot, authoritySha256: documentContentDigest({principal, projectId: access.projectId, resourceId: access.resourceId}), principal};
}
export async function assertDocumentContentSource(projects: PlatformProjectService, scope: DocumentContentAccessScope,
  before: Awaited<ReturnType<typeof documentContentSource>>) {
  const current = await documentContentSource(projects, scope);
  if (before.authoritySha256 !== current.authoritySha256 || before.snapshot.catalogSha256 !== current.snapshot.catalogSha256)
    return documentContentDenied("Document source or original permissions changed during the read.", 409);
}

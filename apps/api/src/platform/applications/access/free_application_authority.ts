import { createHash } from "node:crypto";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { FreeApplicationContext } from "../runtime/free_application_context.js";
import type { PlatformOperationContext } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { assertProjectLifecycleOperation } from "../../projects/lifecycle/platform_project_lifecycle.js";
import { freeApplicationPublication, resolveFreeApplicationBridge } from "../publication/free_application_publication.js";
import { canonicalApplicationJson } from "../runtime/free_application_json.js";

const unavailable = () => new PlatformOperationError("application_unavailable", "Published application or its bound resources are unavailable.", 404);

/** Current caller authority, distinct from public-share delegation to the publisher. */
export async function resolvePublishedFreeApplicationAuthority(
  services: Pick<FreeApplicationContext, "projects" | "agents">,
  context: PlatformOperationContext,
  expected?: { expectedApplicationVersion: number; expectedArtifactSha256: string }
) {
  const { projects, agents } = services;
  const { access, actor } = context;
  if (!projects?.getResource || !access.projectId || !access.resourceId || access.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) throw unavailable();
  if (!projects.getResource) throw unavailable();
  const principal = access.principal!;
  const sourceAccess: PlatformProjectAccessOptions = {
    organizationId: context.organizationId, spaceId: context.spaceId, actor,
    actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
    ...((principal.permissions ?? []).includes("project.manage") ? projectManageAccessElevation(actor) : {})
  };
  const project = (await projects.getProject(access.projectId, sourceAccess)).project;
  if (!project || project.projectId !== access.projectId || project.status !== "active" || project.metadata?.directoryVisibility === "internal") throw unavailable();
  assertProjectLifecycleOperation(project, "read");
  const resource = (await projects.getResource(access.projectId, access.resourceId, sourceAccess)).resource;
  if (!resource || resource.projectId !== access.projectId || resource.resourceId !== access.resourceId || resource.status !== "active") throw unavailable();
  const publicationValue = freeApplicationPublication(resource);
  if (!publicationValue || expected && (publicationValue.version !== expected.expectedApplicationVersion || publicationValue.artifact.sha256 !== expected.expectedArtifactSha256)) throw unavailable();
  const publication = structuredClone(publicationValue);
  const bridge = await resolveFreeApplicationBridge({ projects, agents, projectId: access.projectId, bridge: publication.bridge, access: sourceAccess });
  const fingerprint = createHash("sha256").update(canonicalApplicationJson({
    actor, organizationId: context.organizationId, spaceId: context.spaceId, projectId: access.projectId, resourceId: access.resourceId,
    version: publication.version, artifact: publication.artifact, sourceTransactionId: publication.sourceTransactionId,
    bridge
  })).digest("hex");
  return { project, resource, publication, bridge, sourceAccess, fingerprint };
}

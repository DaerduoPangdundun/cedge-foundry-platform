import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { DeveloperApplicationOperationBinding } from "#shared/developer-applications";
import type { PlatformOperationSurface, PlatformOperationSdkGrant } from "#shared/platform-operations";
import { platformOperationTargetResourceScope } from "#shared/platform-operations";
import { canonicalOperationBinding } from "./developer_application_operation_bindings.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { resolvePublishedFreeApplicationAuthority } from "../applications/access/free_application_authority.js";
import { projectManageAccessElevation } from "../projects/access/platform_project_access_elevation.js";
import { assertProjectLifecycleOperation } from "../projects/lifecycle/platform_project_lifecycle.js";
import type { DeveloperApplicationAccessContext } from "./developer_application_service.js";
import { PlatformOperationError } from "../operations/platform_operation_registry.js";
import { resolveWorkshopPublicationAuthority } from "../../workshop/workshop_publication_authority.js";
import {verifiedPlatformObjectAccess} from "../identity/access/platform_verified_object_access.js";
import {copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";

/** Trusted composition only: token membership never replaces current operation, resource or domain ACLs. */
export function createDeveloperApplicationOperationResolver(services: Pick<PlatformRuntimeServices, "tools" | "projects" | "agents" | "workshop">) {
  return async (binding: DeveloperApplicationOperationBinding, context: DeveloperApplicationAccessContext, options: {mint?: boolean} = {}): Promise<void | PlatformOperationSdkGrant> => {
    const registry = services.tools?.operations, projects = services.projects;
    if (!registry || !projects?.getResource || !context.projectId || !context.organizationId || !context.spaceId) {
      throw new PlatformOperationError("sdk_operation_unavailable", "Application operation authority is unavailable.", 503);
    }
    const { target, publication } = binding;
    const originalAccess = verifiedPlatformObjectAccess(context), original = originalAccess?.principal;
    const source = context.principalSource ?? original?.source ?? "verified_session";
    if (originalAccess && (!original || original.id !== context.actor || original.source !== source
      || originalAccess.organizationId !== context.organizationId || originalAccess.spaceId !== context.spaceId
      || originalAccess.projectId && originalAccess.projectId !== context.projectId)) {
      throw new PlatformOperationError("sdk_credential_mismatch", "SDK operation authority does not match its original credential.", 403);
    }
    const ceiling = {id: context.actor, groups: context.actorGroups ?? [], permissions: context.actorPermissions ?? [],
      markingIds: context.actorMarkingIds ?? [], source};
    const access: PlatformObjectSetAccessRequest = { organizationId: context.organizationId, spaceId: context.spaceId,
      projectId: context.projectId, ...platformOperationTargetResourceScope(target), mode: "read",
      principal: original ? intersectPlatformPrincipal(original, {...original, ...ceiling}) : ceiling};
    if (originalAccess) copyPlatformModelAccessContext(originalAccess, access);
    const sourceAccess = { organizationId: context.organizationId, spaceId: context.spaceId, actor: context.actor,
      actorGroups: access.principal!.groups ?? [], actorPermissions: access.principal!.permissions ?? [], actorMarkingIds: access.principal!.markingIds ?? [],
      ...(access.principal!.permissions?.includes("project.manage") ? projectManageAccessElevation(context.actor) : {}) };
    const project = (await projects.getProject(context.projectId, sourceAccess)).project;
    if (!project || project.projectId !== context.projectId || project.status !== "active" || project.metadata?.directoryVisibility === "internal") {
      throw new PlatformOperationError("sdk_target_unavailable", "Application operation target is unavailable.", 404);
    }
    assertProjectLifecycleOperation(project, "read");
    const definition = registry.describe(binding.operation.apiName);
    if (!definition?.sdk || definition.sdk.target !== target.kind) {
      throw new PlatformOperationError("sdk_operation_forbidden", "Operation is not available to application SDKs.", 403);
    }
    if (target.kind === "project_resource" || target.kind === "data_connection_source") {
      const resource = (await projects.getResource(context.projectId, target.resourceId, sourceAccess)).resource;
      if (!resource || resource.projectId !== context.projectId || resource.resourceId !== target.resourceId
        || resource.resourceType !== target.resourceType || !(definition.sdk.resourceStates ?? ["active"]).includes(resource.status as "active" | "draft")) throw new PlatformOperationError("sdk_target_unavailable", "Application operation target is unavailable.", 404);
    }
    const surface = definition.surfaces.find((surface): surface is PlatformOperationSurface => surface === "mcp" || surface === "http");
    if (!surface) throw new PlatformOperationError("sdk_operation_forbidden", "Operation has no public SDK transport.", 403);
    if (definition.sdk.authority) {
      if ((!options.mint && (!binding.authoritySnapshot || binding.requestPins === undefined)) || publication) throw new PlatformOperationError("sdk_explicit_grant_required", "This operation requires a reissued exact SDK authority grant.", 403);
      const resolved = await registry.resolveSdkGrant(binding.operation, target, binding.authoritySnapshot, access, surface);
      if (binding.authoritySnapshot && canonicalOperationBinding(resolved) !== canonicalOperationBinding({authoritySnapshot: binding.authoritySnapshot, requestPins: binding.requestPins})) throw new PlatformOperationError("sdk_authority_changed", "The SDK domain authority or request pins have changed.", 409);
      return resolved;
    }
    if (binding.authoritySnapshot || binding.requestPins !== undefined || target.kind === "project" || target.kind === "ontology_resource") throw new PlatformOperationError("sdk_policy_unsupported", "The operation does not declare this explicit SDK grant policy.", 403);
    if (target.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) {
      if (target.kind !== "project_resource" || !publication || publication.kind === "workshop" || publication.applicationResourceId !== target.resourceId) {
        throw new PlatformOperationError("sdk_publication_required", "Application operations require an exact publication binding.", 403);
      }
      await resolvePublishedFreeApplicationAuthority(services, { actor: context.actor, organizationId: context.organizationId, spaceId: context.spaceId, access }, {
        expectedApplicationVersion: publication.version, expectedArtifactSha256: publication.artifactSha256
      });
    } else if (target.resourceType === "runtime-workshop") {
      if (target.kind !== "project_resource" || publication?.kind !== "workshop" || !services.workshop || publication.applicationResourceId !== target.resourceId) {
        throw new PlatformOperationError("sdk_publication_required", "Workshop operations require an exact Workshop publication binding.", 403);
      }
      await resolveWorkshopPublicationAuthority({ workshop: services.workshop, projects },
        { actor: context.actor, organizationId: context.organizationId, spaceId: context.spaceId, access },
        { draftId: publication.draftId, version: publication.version, payloadSha256: publication.payloadSha256 });
    } else if (publication) {
      // A plugin's source target cannot borrow a free App's broad legacy tool bridge.
      throw new PlatformOperationError("sdk_publication_unsupported", "This target has no published application operation bridge.", 403);
    }
    await registry.authorizeTarget(binding.operation, target, access, surface);
  };
}

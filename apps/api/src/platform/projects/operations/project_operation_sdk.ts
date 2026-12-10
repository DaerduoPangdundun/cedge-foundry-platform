import type { PlatformOperationContext } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest } from "../../operations/platform_operation_project_authority.js";
import type { PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot } from "#shared/platform-operations";
import { projectOperationNeedsResource, type ProjectOperation, type ProjectOperationServices } from "./project_operation_contract.js";

const provider = "platform.projects.target.v1";
export function projectOperationSdkPolicy(action: ProjectOperation) {
  return action === "catalog" ? undefined : { target: projectOperationNeedsResource(action) ? "project_resource" as const : "project" as const,
    authority: { provider }, requestPins: {} };
}
/** Metadata inspection grants authority over a real target, independently of any app's callable publication. */
export async function resolveProjectOperationSdkGrant(services: ProjectOperationServices, action: ProjectOperation, target: Readonly<PlatformOperationTarget>,
  requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext): Promise<PlatformOperationSdkAuthoritySnapshot> {
  const resource = projectOperationNeedsResource(action);
  if (action === "catalog" || target.kind !== (resource ? "project_resource" : "project")
    || target.kind === "project_resource" && (target.resourceId !== context.access.resourceId || target.resourceType !== context.access.resourceType)
    || target.kind === "project" && Boolean(context.access.resourceId || context.access.resourceType))
    throw new PlatformOperationError("project_sdk_target_mismatch", "SDK project operation target does not match its actual scope.", 403);
  const authority = await resolvePlatformOperationProjectAuthority(services, context, { requireResource: resource, allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"] });
  if (!authority.project) throw new PlatformOperationError("project_sdk_target_unavailable", "SDK project is unavailable.", 403);
  const values: Record<string, string> = { projectId: authority.project.projectId };
  if (authority.resource) Object.assign(values, { resourceId: authority.resource.resourceId, resourceType: authority.resource.resourceType });
  const snapshot = { provider, revision: platformOperationAuthorityDigest(values), values };
  if (requested && platformOperationAuthorityDigest(requested) !== platformOperationAuthorityDigest(snapshot))
    throw new PlatformOperationError("project_sdk_authority_changed", "SDK target authority differs from the selected project binding.", 409);
  return snapshot;
}

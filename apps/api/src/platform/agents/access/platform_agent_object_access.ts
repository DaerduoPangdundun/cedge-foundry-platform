import type { PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import { copyPlatformModelAccessContext } from "../../model-resources/platform_model_access_context.js";
import { PlatformAgentError } from "../models/platform_agent_model.js";

type AgentObjectTargetScope = Pick<
  PlatformObjectSetAccessRequest,
  "projectId" | "resourceId" | "resourceType"
>;

// Compatibility exports keep existing Agent callers on the same platform-owned proof.
export {
  bindVerifiedPlatformObjectAccess as bindVerifiedAgentObjectAccess,
  verifiedPlatformObjectAccess as verifiedAgentObjectAccess
} from "../../identity/access/platform_verified_object_access.js";

/** Creates object-read access only from the server-owned Agent operation context. */
export function agentObjectReadAccess(
  request: Pick<PlatformAgentRunRequest, "actor">,
  target: AgentObjectTargetScope,
  verified: PlatformObjectSetAccessRequest | undefined
): PlatformObjectSetAccessRequest {
  const actor = request.actor?.trim();
  if (!actor) throw new PlatformAgentError("agent object access requires an authenticated actor", 401);
  const principal = verified?.principal;
  if (!principal?.id?.trim()) {
    throw new PlatformAgentError("agent object access requires a server-verified principal", 401);
  }
  if (principal.id.trim() !== actor) {
    throw new PlatformAgentError("agent actor does not match the server-verified principal", 403);
  }
  const projectId = target.projectId?.trim();
  const verifiedProjectId = verified?.projectId?.trim();
  if (projectId && verifiedProjectId && projectId !== verifiedProjectId) {
    throw new PlatformAgentError("agent object target is outside the verified project scope", 403);
  }
  const organizationId = verified?.organizationId?.trim();
  const spaceId = verified?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new PlatformAgentError("agent object access requires a verified tenant scope", 403);
  }
  const access: PlatformObjectSetAccessRequest = {
    organizationId,
    spaceId,
    mode: "read",
    principal,
    ...(projectId ? { projectId, scope: "project" as const } : {}),
    ...(target.resourceId?.trim() ? { resourceId: target.resourceId.trim() } : {}),
    ...(target.resourceType?.trim() ? { resourceType: target.resourceType.trim() } : {}),
    ...(verified?.datasourceAccess ? { datasourceAccess: verified.datasourceAccess } : {})
  };
  copyPlatformModelAccessContext(verified!, access);
  return access;
}

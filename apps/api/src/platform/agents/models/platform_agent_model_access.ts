import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAgentObjectSecurityPrincipalResolver} from "../platform_agent_contract.js";

/** Capture only the server-verified initiating credential; the central gate owns fresh intersection. */
export function agentModelAccessContext(access: PlatformObjectSetAccessRequest | undefined,
  resolvePrincipal: PlatformAgentObjectSecurityPrincipalResolver | undefined): AipModelAccessContext | undefined {
  const actorId = access?.principal?.id?.trim(), organizationId = access?.organizationId?.trim(), spaceId = access?.spaceId?.trim();
  if (!actorId || !organizationId || !spaceId || !resolvePrincipal || !access?.principal) return undefined;
  return {actorId, organizationId, spaceId, principal: structuredClone(access.principal), resolvePrincipal};
}

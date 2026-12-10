import type { PlatformPrincipal } from "#shared/identity";
import type { LogicFunctionRunRequest } from "#shared/logic";
import type { AipModelAccessContext } from "../../../aip_control/aip_control.js";

/** Model access uses the initiating credential, independently of project-scoped Object credentials. */
export function logicModelAccessContext(
  request: Pick<LogicFunctionRunRequest, "actor" | "organizationId" | "spaceId">,
  principal: PlatformPrincipal | undefined,
  resolvePrincipal: AipModelAccessContext["resolvePrincipal"] | undefined
): AipModelAccessContext | undefined {
  if (!resolvePrincipal || !principal || principal.id !== request.actor
    || !request.actor || !request.organizationId || !request.spaceId) return undefined;
  return {
    actorId: request.actor,
    organizationId: request.organizationId,
    spaceId: request.spaceId,
    principal,
    resolvePrincipal
  };
}

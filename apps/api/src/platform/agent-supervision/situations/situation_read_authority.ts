import type { AgentGoalScope } from "#shared/agents";
import type { PlatformAgentOperationContext } from "../../agents/platform_agent_contract.js";
import { copyPlatformModelAccessContext, readPlatformModelAccessContext } from "../../model-resources/platform_model_access_context.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { operationalApplicationProjectObjectAccess } from "../../applications/operational/platform_operational_application_access.js";
/** Revalidate the current transport credential, including for every later stream publication. */
export async function currentSituationReadAuthority(scope: AgentGoalScope, context?: PlatformAgentOperationContext): Promise<PlatformAgentOperationContext | undefined> {
  const objectAccess = operationalApplicationProjectObjectAccess(context?.objectAccess, scope.projectId);
  if (!objectAccess || objectAccess.organizationId !== scope.organizationId || objectAccess.spaceId !== scope.spaceId || objectAccess.principal?.id !== scope.actor)
    return;
  if (context?.objectAccess)
    copyPlatformModelAccessContext(context.objectAccess, objectAccess);
  const modelAccess = readPlatformModelAccessContext(objectAccess) ?? context?.modelAccess;
  if (!modelAccess || modelAccess.actorId !== scope.actor || modelAccess.organizationId !== scope.organizationId || modelAccess.spaceId !== scope.spaceId)
    return;
  try {
    const current = await modelAccess.resolvePrincipal(scope.actor, { organizationId: scope.organizationId, spaceId: scope.spaceId });
    if (!current || current.id !== scope.actor)
      return;
    const principal = intersectPlatformPrincipal(current, objectAccess.principal);
    return { ...context, principal, objectAccess: { ...objectAccess, principal }, modelAccess: { ...modelAccess, principal } };
  }
  catch {
    return;
  }
}

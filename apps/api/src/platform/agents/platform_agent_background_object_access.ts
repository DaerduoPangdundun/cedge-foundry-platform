import type { PlatformAgentJobRecord } from "#shared/agents";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import type {
  PlatformAgentObjectSecurityPrincipalResolver,
  PlatformAgentOperationContext
} from "./platform_agent_contract.js";
import { PlatformAgentError } from "./platform_agent_model.js";
import { assertAgentProjectResource } from "./platform_agent_service_scope.js";
import { requireAgentTenantScope } from "./platform_agent_tenant_scope.js";

/**
 * Refreshes authorization at execution time. Jobs persist only an actor reference;
 * roles, groups, permissions, and project proof are deliberately not snapshotted.
 */
export async function backgroundAgentOperationContext(
  job: PlatformAgentJobRecord,
  context: PlatformAgentOperationContext | undefined,
  projects: PlatformProjectService | undefined,
  resolvePrincipal: PlatformAgentObjectSecurityPrincipalResolver | undefined,
  now: () => Date = () => new Date()
): Promise<PlatformAgentOperationContext | undefined> {
  if (!resolvePrincipal) return context;
  if (!projects) {
    throw new PlatformAgentError("agent background object access requires project authorization", 503);
  }
  const tenant = requireAgentTenantScope(job);
  const actor = job.request.actor.trim();
  if (!actor) {
    throw new PlatformAgentError("agent background job requires an authenticated actor", 401);
  }
  const principal = await resolvePrincipal(actor, tenant);
  if (!principal) {
    throw new PlatformAgentError("agent background job actor is no longer active", 403);
  }
  if (!principal.id?.trim() || principal.id.trim() !== actor) {
    throw new PlatformAgentError("agent background job actor does not match the current principal", 403);
  }
  await assertAgentProjectResource(
    projects,
    job.projectBinding,
    actor,
    tenant,
    principal.groups ?? []
  );
  const objectAccess: PlatformObjectSetAccessRequest = {
    ...tenant,
    mode: "read",
    principal,
    projectId: job.projectId,
    resourceId: job.resourceId,
    resourceType: job.resourceType,
    scope: "project",
    datasourceAccess: {
      source: "project_acl",
      projectIds: [job.projectId],
      verifiedAt: now().toISOString()
    }
  };
  return {
    ...(context ?? {}),
    principal,
    objectAccess
  };
}

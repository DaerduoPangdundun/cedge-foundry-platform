import {resolveAgentJobModelAccess, type AgentModelCredentialResolver} from "../jobs/platform_agent_job_model_authority.js";
import {bindPlatformModelAccessContext, copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import type { PlatformAgentJobRecord } from "#shared/agents";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type {
  PlatformAgentObjectSecurityPrincipalResolver,
  PlatformAgentOperationContext
} from "../platform_agent_contract.js";
import { PlatformAgentError } from "../models/platform_agent_model.js";
import { assertAgentProjectResource } from "./platform_agent_service_scope.js";
import { requireAgentTenantScope } from "./platform_agent_tenant_scope.js";
import {projectPrincipalRole} from "../../projects/model/platform_project_model.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";

/** Runtime tools hold references to this principal; refresh them after every asynchronous authority checkpoint. */
export function refreshBackgroundAgentOperationContext(target: PlatformAgentOperationContext | undefined, fresh: PlatformAgentOperationContext | undefined): void {
  if (!target || !fresh?.principal) return;
  target.modelPrincipal = fresh.modelPrincipal === null ? null : fresh.modelPrincipal ? structuredClone(fresh.modelPrincipal) : null;
  target.modelAccess = fresh.modelAccess;
  const principal = {...fresh.principal, groups: fresh.principal.groups ?? [], permissions: fresh.principal.permissions ?? [], roles: fresh.principal.roles ?? [],
    markingIds: fresh.principal.markingIds ?? [], organizationIds: fresh.principal.organizationIds ?? [], classificationIds: fresh.principal.classificationIds ?? [], attributes: fresh.principal.attributes ?? {}};
  if (target.principal) Object.assign(target.principal, principal); else target.principal = principal;
  if (target.objectAccess && fresh.objectAccess) {
    Object.assign(target.objectAccess, Object.fromEntries(Object.entries(fresh.objectAccess)), {principal: target.principal});
    // Replace the access object: a credential capability is immutable and cannot be rebound in place.
    target.objectAccess = {...target.objectAccess};
    copyPlatformModelAccessContext(fresh.objectAccess, target.objectAccess);
  }
  if (target.projectAccess && fresh.projectAccess) {
    delete target.projectAccess.unrestricted; delete target.projectAccess.elevation;
    Object.assign(target.projectAccess, fresh.projectAccess);
  }
}

/**
 * Refreshes data authorization and resolves the original canonical model credential.
 * A historical principal ceiling without a canonical credential never authorizes a model.
 */
export async function backgroundAgentOperationContext(
  job: PlatformAgentJobRecord,
  context: PlatformAgentOperationContext | undefined,
  projects: PlatformProjectService | undefined,
  resolvePrincipal: PlatformAgentObjectSecurityPrincipalResolver | undefined,
  now: () => Date = () => new Date(),
  resolveCredential?: AgentModelCredentialResolver
): Promise<PlatformAgentOperationContext | undefined> {
  if (!resolvePrincipal) {
    if (job.publication) throw new PlatformAgentError("sealed Agent jobs require current principal authorization", 503);
    if (context) {context.modelPrincipal = null; delete context.modelAccess;}
    return context;
  }
  if (!projects) {
    throw new PlatformAgentError("agent background object access requires project authorization", 503);
  }
  const tenant = requireAgentTenantScope(job);
  const actor = job.request.actor.trim();
  if (!actor) {
    throw new PlatformAgentError("agent background job requires an authenticated actor", 401);
  }
  let principal = await resolvePrincipal(actor, tenant);
  if (!principal) {
    throw new PlatformAgentError("agent background job actor is no longer active", 403);
  }
  if (!principal.id?.trim() || principal.id.trim() !== actor) {
    throw new PlatformAgentError("agent background job actor does not match the current principal", 403);
  }
  const admission = job.modelAdmission;
  if (admission && (admission.actorId !== actor || admission.principal.id !== actor
    || admission.organizationId !== tenant.organizationId || admission.spaceId !== tenant.spaceId))
    throw new PlatformAgentError("Agent model admission does not match this queued execution", 403);
  const modelAccess = await resolveAgentJobModelAccess(job, resolveCredential);
  if (modelAccess) principal = intersectPlatformPrincipal(principal, modelAccess.principal);
  const modelPrincipal = modelAccess?.principal ?? null;
  if (job.publication && !principal.permissions?.includes("agent.run"))
    throw new PlatformAgentError("Agent execution permission is no longer available", 403);
  const projectAccess = job.publication ? {...tenant, actor, actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [],
    actorMarkingIds: principal.markingIds ?? [], ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(actor) : {})} : undefined;
  if (projectAccess) {
    const project = (await projects.getProject(job.projectId, projectAccess)).project;
    if (!project || !principal.permissions?.includes("project.manage") && !["owner", "member"].includes(projectPrincipalRole(project, {actor, groups: principal.groups ?? []}) ?? ""))
      throw new PlatformAgentError("Agent background execution requires current project write access", 403);
  }
  await assertAgentProjectResource(
    projects,
    job.projectBinding,
    actor,
    tenant,
    principal.groups ?? [],
    projectAccess,
    "write"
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
  if (modelAccess) bindPlatformModelAccessContext(objectAccess, modelAccess);
  return {
    ...(context ?? {}),
    principal,
    modelPrincipal,
    modelAccess,
    objectAccess,
    ...(projectAccess ? {projectAccess} : {})
  };
}

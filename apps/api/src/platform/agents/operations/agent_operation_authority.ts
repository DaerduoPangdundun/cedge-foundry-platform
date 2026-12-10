import type {PlatformAgentJobRecord} from "#shared/agents";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {projectPrincipalRole} from "../../projects/model/platform_project_model.js";
import {assertProjectLifecycleOperation} from "../../projects/lifecycle/platform_project_lifecycle.js";
import {PlatformOperationError, type PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import type {PlatformAgentStudioService} from "../platform_agent_contract.js";
import {agentPublicationDigest, agentPublicationPin} from "../registry/platform_agent_publication.js";
import {agentCredentialPrincipal} from "../access/platform_agent_credential_principal.js";

export type AgentOperationServices = Readonly<{agents: () => PlatformAgentStudioService | undefined;
  auth: () => PlatformAuthService | undefined; projects: () => PlatformProjectService | undefined}>;
export async function agentOperationAuthority(services: AgentOperationServices, context: PlatformOperationContext, mutation = false) {
  const credential = context.access.principal, {projectId, resourceId, resourceType} = context.access;
  if (!projectId || !resourceId || resourceType !== "runtime-agent" || credential?.id !== context.actor
    || !["verified_session", "api_key", "mcp_oauth"].includes(credential.source ?? "") || mutation && credential.source !== "verified_session")
    throw new PlatformOperationError("agent_scope_forbidden", "An exact Agent resource and supported primary identity are required.", 403);
  const auth = services.auth(), projects = services.projects(), agents = services.agents();
  if (!auth?.resolveObjectSecurityPrincipal || !projects?.getResource || !agents)
    throw new PlatformOperationError("agent_unavailable", "Agent authority services are unavailable.", 503);
  const tenant = {organizationId: context.organizationId, spaceId: context.spaceId};
  const current = await auth.resolveObjectSecurityPrincipal(context.actor, tenant);
  if (!current || current.id !== context.actor) throw new PlatformOperationError("agent_actor_unavailable", "Agent caller is no longer available.", 403);
  const principal = agentCredentialPrincipal(current, credential);
  const projectAccess = {...tenant, actor: context.actor, actorGroups: principal.groups, actorPermissions: principal.permissions,
    actorMarkingIds: principal.markingIds, ...(principal.permissions.includes("project.manage") ? projectManageAccessElevation(context.actor) : {})};
  const project = (await projects.getProject(projectId, projectAccess)).project;
  if (!project || project.projectId !== projectId || project.metadata?.directoryVisibility === "internal")
    throw new PlatformOperationError("agent_project_forbidden", "Agent project is unavailable.", 403);
  assertProjectLifecycleOperation(project, mutation ? "write" : "read");
  const resource = (await projects.getResource(projectId, resourceId, projectAccess)).resource;
  if (!resource || resource.projectId !== projectId || resource.resourceId !== resourceId || resource.resourceType !== resourceType || resource.status !== "active")
    throw new PlatformOperationError("agent_resource_unavailable", "Agent resource is unavailable.", 404);
  const role = projectPrincipalRole(project, {actor: context.actor, groups: principal.groups});
  const canWrite = project.status === "active" && (principal.permissions.includes("project.manage") || role === "owner" || role === "member");
  if (mutation && (!canWrite || !principal.permissions.includes("agent.run")))
    throw new PlatformOperationError("agent_execution_forbidden", "Current Agent execution and project write access are required.", 403);
  const scope = {...tenant, projectId, resourceId, resourceType: "runtime-agent" as const};
  return {scope, actor: context.actor, principal, projectAccess, canWrite, session: credential.source === "verified_session",
    fingerprint: agentPublicationDigest({scope, actor: context.actor, principal, role, projectStatus: project.status, resourceStatus: resource.status})};
}
export type AgentOperationAuthority = Awaited<ReturnType<typeof agentOperationAuthority>>;
export async function agentOperationDraft(services: AgentOperationServices, authority: AgentOperationAuthority, agentId: string) {
  const draft = await services.agents()!.get(agentId, {...authority.scope, actor: authority.actor, actorGroups: authority.principal.groups});
  if (!draft || draft.agentId !== agentId || draft.projectId !== authority.scope.projectId || draft.resourceId !== authority.scope.resourceId
    || draft.resourceType !== "runtime-agent")
    throw new PlatformOperationError("agent_publication_unavailable", "Published Agent is unavailable in this resource.", 404);
  return structuredClone(draft);
}
export async function agentOperationPublication(services: AgentOperationServices, authority: AgentOperationAuthority, agentId: string) {
  const snapshot = await agentOperationDraft(services, authority, agentId), pin = agentPublicationPin(snapshot);
  return {draft: snapshot, publication: {agentId, version: pin.version, digest: pin.digest, name: snapshot.name,
    description: snapshot.description, ...(snapshot.publishedAt ? {publishedAt: snapshot.publishedAt} : {})}};
}
export function assertAgentJobCaller(job: PlatformAgentJobRecord | null, authority: AgentOperationAuthority, agentId: string): asserts job is PlatformAgentJobRecord {
  if (!job || job.agentId !== agentId || job.jobType !== "agent_run" || job.createdBy !== authority.actor || job.request.actor !== authority.actor
    || job.organizationId !== authority.scope.organizationId || job.spaceId !== authority.scope.spaceId || job.projectId !== authority.scope.projectId
    || job.resourceId !== authority.scope.resourceId || job.resourceType !== authority.scope.resourceType || !job.publication)
    throw new PlatformOperationError("agent_job_unavailable", "Agent job is unavailable to this caller.", 404);
}
export function agentPublicJob(job: PlatformAgentJobRecord, authority: AgentOperationAuthority) {
  const canRetry = authority.session && authority.canWrite && authority.principal.permissions.includes("agent.run") && job.status === "failed"
    && !job.result?.runId && job.attempts < 5 && ["not_started", "known_not_committed"].includes(job.executionSafety?.state ?? "");
  return {jobId: job.jobId, agentId: job.agentId, publication: job.publication!, status: job.status, attempt: job.attempts,
    createdAt: job.createdAt, updatedAt: job.updatedAt, canCancel: authority.session && authority.canWrite && authority.principal.permissions.includes("agent.run") && ["queued", "running"].includes(job.status),
    canRetry, ...(job.result?.runId ? {runId: job.result.runId} : {}), ...(job.canceledAt ? {cancellationRequestedAt: job.canceledAt} : {}),
    ...(job.cancellationCompletedAt ? {cancellationCompletedAt: job.cancellationCompletedAt} : {}),
    ...(job.executionSafety ? {executionSafety: job.executionSafety.state} : {})};
}

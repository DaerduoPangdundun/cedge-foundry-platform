import type {PlatformAgentDraftRecord, PlatformAgentJobRecord, PlatformAgentRunRecord} from "#shared/agents";
import type {PlatformAgentOperationContext, PlatformAgentStudioServiceOptions} from "../platform_agent_contract.js";
import {PlatformAgentError} from "../models/platform_agent_model.js";
import {agentJobPublishedSnapshot, agentPublicationDigest} from "../registry/platform_agent_publication.js";
import type {PlatformToolSourceAuthorityServices} from "../../../core/runtime/platform_runtime_tool_provider.js";
import {validateAgentDraft} from "../registry/platform_agent_validation.js";
import {assertAgentProjectResource} from "../access/platform_agent_service_scope.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {agentCredentialPrincipal} from "../access/platform_agent_credential_principal.js";

/** One domain boundary for every transport. Stored tool records are not authorization proofs. */
export async function authorizeAgentJobResult(options: PlatformAgentStudioServiceOptions,
  sourceServices: PlatformToolSourceAuthorityServices, job: PlatformAgentJobRecord, current: PlatformAgentDraftRecord,
  run: PlatformAgentRunRecord, context: PlatformAgentOperationContext) {
  const snapshot = agentJobPublishedSnapshot(job, current), access = context.objectAccess;
  const resolver = sourceServices.auth?.resolveObjectSecurityPrincipal?.bind(sourceServices.auth);
  if (resolver) sourceServices = {...sourceServices, auth: {...sourceServices.auth!, resolveObjectSecurityPrincipal: async (id, tenant) => {
    const fresh = await resolver(id, tenant), credential = context.principal;
    if (!fresh || !credential || fresh.id !== credential.id) return null;
    return agentCredentialPrincipal(fresh, credential);
  }}};
  const actor = context.principal?.id;
  const fresh = actor && resolver ? await resolver(actor, {organizationId: job.organizationId!, spaceId: job.spaceId!}) : null;
  if (!fresh || fresh.id !== actor || !fresh.permissions?.includes("agent.run") || !context.principal?.permissions?.includes("agent.run"))
    throw new PlatformAgentError("Agent result caller authority is no longer available", 403);
  const principal = agentCredentialPrincipal(fresh, context.principal);
  if (!actor || actor !== job.createdBy || actor !== job.request.actor || !access || access.principal?.id !== actor
    || access.organizationId !== job.organizationId || access.spaceId !== job.spaceId || access.projectId !== job.projectId
    || access.resourceId !== job.resourceId || access.resourceType !== job.resourceType
    || run.runId !== job.result?.runId || run.agentId !== job.agentId || run.projectId !== job.projectId || run.resourceId !== job.resourceId
    || run.resourceType !== job.resourceType || run.runMode !== "published" || run.audit.actor !== actor || run.audit.publishedVersion !== job.publication?.version || run.audit.publishedDigest !== job.publication?.digest
    || job.status !== "completed" || job.executionSafety?.state !== "committed" || run.historyStatus === "deleted")
    throw new PlatformAgentError("Agent job result is unavailable to this caller", 404);
  if (!sourceServices.projects) throw new PlatformAgentError("Agent result resource authorization is unavailable", 503);
  await assertAgentProjectResource(sourceServices.projects, job.projectBinding, actor,
    {organizationId: job.organizationId!, spaceId: job.spaceId!}, principal.groups,
    {organizationId: job.organizationId!, spaceId: job.spaceId!, actor, actorGroups: principal.groups,
      actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
      ...(principal.permissions.includes("project.manage") ? projectManageAccessElevation(actor) : {})});
  const validation = await validateAgentDraft(snapshot, context.objects ?? options.objects, context.tools ?? options.tools,
    context.actions ?? options.actions, context.logic ?? options.logic, "run", {...access, principal});
  if (!validation.ok) throw new PlatformAgentError("Agent result dependencies are no longer authorized", 403);
  // Each successful external observation must have a currently supported sealed source guard.
  // Unknown provenance cannot be converted into a readable narrative by retaining an old answer.
  for (const call of run.toolCalls) {
    if (call.ok === false) throw new PlatformAgentError("Agent failed tool output does not support current source reauthorization", 409);
    const sourceAuthority = sourceServices.tools?.resultSourceAuthority?.(call.name);
    if (!snapshot.toolNames.includes(call.name) || !sourceAuthority || !call.resultRef || !sourceServices.tools)
      throw new PlatformAgentError("Agent result source does not support current reauthorization", 409);
    const filters = {organizationId: job.organizationId!, spaceId: job.spaceId!, projectId: job.projectId,
      resourceId: job.resourceId, resourceType: job.resourceType};
    const record = await sourceServices.tools.getResult(call.resultRef.resultId, filters);
    if (!record || record.resultId !== call.resultRef.resultId || record.sha256 !== call.resultRef.sha256 || record.bytes !== call.resultRef.bytes
      || record.projectId !== job.projectId || record.resourceId !== job.resourceId || record.resourceType !== job.resourceType
      || record.tool.name !== call.name || record.toolCall.name !== call.name || (record.input as Record<string, unknown>)?.actor !== actor || (record.input as Record<string, unknown>)?.agentId !== job.agentId)
      throw new PlatformAgentError("Agent result source seal is unavailable", 409);
    const sealed = structuredClone(record);
    const {applicationResourceId} = sourceAuthority.inspect(sourceServices, sealed);
    await sourceAuthority.authorize(sourceServices, sealed, {...filters, actor, applicationResourceId});
    if (agentPublicationDigest(await sourceServices.tools.getResult(record.resultId, filters)) !== agentPublicationDigest(sealed))
      throw new PlatformAgentError("Agent result source changed during authorization", 409);
  }
  return {runId: run.runId, status: run.status, answer: run.answer,
    ...(run.structuredOutput ? {structuredOutput: structuredClone(run.structuredOutput)} : {})};
}

import { createHash } from "node:crypto";
import type { AgentGoalAssignment, AgentGoalScope, PlatformAgentJobRecord } from "#shared/agents";
import type { PlatformAgentOperationContext, PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions } from "./supervisor_contracts.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { agentPublicationDigest, agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { bindPlatformModelAccessContext } from "../../model-resources/platform_model_access_context.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { assignmentAgent, assignmentDisabledTools } from "./supervisor_specialists.js";
import {deadlineBudgetMatches} from "./supervisor_deadline.js";

export function goalScope(agentId: string, request: PlatformAgentProjectResourceFilters): AgentGoalScope {
  if (!request.organizationId || !request.spaceId || !request.projectId || !request.resourceId || !request.actor || request.resourceType !== "runtime-agent") throw new PlatformAgentError("Complete goal scope required", 400);
  return { organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId, resourceId: request.resourceId, agentId, actor: request.actor };
}
export const goalFilters = (state: AgentGoalState) => ({
  organizationId: state.goal.organizationId, spaceId: state.goal.spaceId, projectId: state.goal.projectId,
  resourceId: state.goal.resourceId, resourceType: "runtime-agent" as const, actor: state.goal.actor, projectBinding: state.authority.snapshot.projectBinding
});

export function goalJobMatches(state: AgentGoalState, job: PlatformAgentJobRecord, role: string, assignment?: AgentGoalAssignment): boolean {
  const goal = state.goal;
  const selected = assignment ?? state.assignments.find(item => item.jobId === job.jobId);
  const target = selected ? assignmentAgent(state, selected).filters : { agentId: goal.agentId, resourceId: goal.resourceId };
  const owner = job.supervisionOwner;
  const pin = selected?.specialistId ? agentPublicationPin(assignmentAgent(state, selected).snapshot) : undefined;
  const disabled=selected?assignmentDisabledTools(state,selected):undefined;
  const ticket=state.tickets.find(value=>value.id===selected?.ticketId);
  const conversation=selected?(selected.conversationId??ticket?.conversationId??`goal:${goal.goalId}:revision:${selected.revision}:${selected.role}:${selected.id}`):undefined;
  return job.agentId === target.agentId && job.jobType === "agent_run" && job.organizationId === goal.organizationId && job.spaceId === goal.spaceId
    && job.projectId === goal.projectId && job.resourceId === target.resourceId && job.resourceType === "runtime-agent" && job.request.actor === goal.actor && job.request.supervisionRole === role
      && (!selected||job.request.conversationId===conversation&&deadlineBudgetMatches(goal,selected,job.request.runtimeBudget))
    && (!owner || !!selected && owner.goalId === goal.goalId && owner.assignmentId === selected.id
      && ["organizationId", "spaceId", "projectId", "resourceId", "agentId", "actor"].every(field => owner.scope[field as keyof AgentGoalScope] === goal[field as keyof AgentGoalScope]))
    && (!disabled||disabled.every(name=>job.request.disabledRuntimeToolNames?.includes(name)))
    && (!pin || pin.version === job.publication?.version && pin.digest === job.publication?.digest && !job.request.sessionId);
}

/** Restore current authority under the immutable original ceiling on every admission and resolver call. */
export async function restoreGoalAuthority(state: AgentGoalState, options: AgentSupervisionOptions): Promise<PlatformAgentOperationContext> {
  return restoreSupervisionAuthority(state.goal, state.authority, options);
}

export async function restoreSupervisionAuthority(goal: AgentGoalScope, authority: Pick<AgentGoalState["authority"], "credential">, options: AgentSupervisionOptions): Promise<PlatformAgentOperationContext> {
  const captured = authority.credential;
  if (!captured || !options.resolveModelAuthorityCredential) throw new PlatformAgentError("Original goal credential cannot be restored", 403);
  const resolve = async () => {
    const fresh = await options.resolveModelAuthorityCredential!(captured.reference);
    if (!fresh || agentPublicationDigest(fresh.reference) !== agentPublicationDigest(captured.reference)) throw new PlatformAgentError("Goal credential has expired or been revoked", 403);
    return { ...fresh, principal: intersectPlatformPrincipal(fresh.principal, captured.principal) };
  };
  const fresh = await resolve();
  const modelAccess = {
    actorId: goal.actor, organizationId: goal.organizationId, spaceId: goal.spaceId, principal: fresh.principal,
    resolvePrincipal: async (actor: string, tenant: { organizationId?: string; spaceId?: string }) => {
      if (actor !== goal.actor || tenant.organizationId !== goal.organizationId || tenant.spaceId !== goal.spaceId) return null;
      try { return (await resolve()).principal; } catch { return null; }
    }
  };
  const objectAccess = bindPlatformModelAccessContext({ organizationId: goal.organizationId, spaceId: goal.spaceId, projectId: goal.projectId, principal: fresh.principal }, modelAccess, resolve);
  return { principal: fresh.principal, modelPrincipal: fresh.principal, modelAccess, objectAccess };
}

/** An owned Session fixes the conversation identity; opaque conversation keys are scoped to their owner. */
export async function canonicalGoalConversation(agents: PlatformAgentStudioService, scope: AgentGoalScope, request: PlatformAgentProjectResourceFilters, value: string, sessionId?: string, active = false): Promise<string> {
  const session = sessionId ?? (value.startsWith("agent-session:") ? value.slice("agent-session:".length) : undefined);
  if (session) {
    const owned = await agents.getSession?.(scope.agentId, session, { ...request, ...scope, resourceType: "runtime-agent", projectBinding: { projectId: scope.projectId, resourceId: scope.resourceId, resourceType: "runtime-agent" } });
    if (!owned || owned.session.sessionId !== session || active && owned.session.status !== "active") throw new PlatformAgentError("Owned session required", 403);
    return `agent-session:${owned.session.sessionId}`;
  }
  if (!value?.trim() || value.length > 200) throw new PlatformAgentError("Conversation identity required", 400);
  if (/^goal-conversation:[a-f0-9]{64}$/u.test(value)) return value;
  return `goal-conversation:${createHash("sha256").update(JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId, scope.resourceId, scope.agentId, scope.actor, value])).digest("hex")}`;
}

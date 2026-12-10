import type { AgentGoalAssignment, AgentGoalScope, PlatformAgentJobRecord, PlatformAgentRunRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { AgentGoalRepository, AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions } from "./supervisor_contracts.js";
import type { PlatformAgentOperationContext, PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import { agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { assignmentAgent } from "./supervisor_specialists.js";
import { createSituationWorkGate,type SituationWorkerEvidence } from "../situations/situation_work_gate.js";
import {impactHistoryQualified} from "./supervisor_impact_evidence.js";
import { currentSituationReadAuthority } from "../situations/situation_read_authority.js";
import type { AgentSituationRepository } from "../situations/situation_contracts.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { assignmentLaunchAllowed } from "./supervisor_model.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import {validExecutionDeadline,deadlineBudgetMatches} from "./supervisor_deadline.js";
export async function filterAgentHistory<T>(rows: T[], allowed: (row: T) => Promise<boolean>): Promise<T[]> {
  const visible = await mapWithConcurrency(rows, 4, async (row) => await allowed(row) ? row : undefined);
  return visible.filter((row): row is T => row !== undefined);
}
type Owner = NonNullable<PlatformAgentJobRecord["supervisionOwner"]>;
interface Identity {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  resourceId: string;
  agentId: string;
  actor: string;
  conversationId?: string;
  owner?: Owner;
  role?: string;
  runId?: string;
  publication?: {
    version: number;
    digest: string;
  };
}
const managedGoal = (value?: string) => /^goal:([a-f0-9]{64}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):/u.exec(value ?? "")?.[1];
export const isManagedAgentConversation = (value: string) => Boolean(managedGoal(value));
const conversation = (s: AgentGoalState, a: AgentGoalAssignment) => a.conversationId ?? s.tickets.find(t => t.id === a.ticketId)?.conversationId ?? `goal:${s.goal.goalId}:revision:${a.revision}:${a.role}:${a.id}`;
/** Shared policy for transport reads, live progress and model history hydration. */
export function createAgentHistoryAccess(namespace: string, goals: AgentGoalRepository | undefined, situations: AgentSituationRepository | undefined, options: AgentSupervisionOptions, agents: () => PlatformAgentStudioService) {
  const caseGate = situations ? createSituationWorkGate(namespace, situations, agents, options) : undefined;
  // Undefined is ordinary history; null is managed history with unverifiable authority.
  async function locate(row: Identity) {
    const id = managedGoal(row.conversationId);
    if (!row.owner && !id)
      return undefined;
    if (!goals || !id || !row.organizationId || !row.spaceId || !row.projectId || !row.actor)
      return null;
    const scope = { organizationId: row.organizationId, spaceId: row.spaceId, projectId: row.projectId, actor: row.actor };
    if (row.owner && (!["organizationId", "spaceId", "projectId", "actor"].every(key => row.owner!.scope[key as keyof AgentGoalScope] === scope[key as keyof typeof scope]) || row.owner.goalId !== id))
      return null;
    const state = row.owner ? await goals.read(namespace, row.owner.scope, id) : await goals.readByIdentity?.(namespace, scope, id);
    if (!state)
      return null;
    const assignment = row.owner ? state.assignments.find(a => a.id === row.owner!.assignmentId) : state.assignments.find(a => conversation(state, a) === row.conversationId
      && assignmentAgent(state, a).filters.agentId === row.agentId && assignmentAgent(state, a).filters.resourceId === row.resourceId);
    return { state, assignment };
  }
  function matches(row: Identity, state: AgentGoalState, assignment?: AgentGoalAssignment) {
    if (!assignment || conversation(state, assignment) !== row.conversationId || row.role && row.role !== assignment.role)
      return false;
    const target = assignmentAgent(state, assignment), pin = agentPublicationPin(target.snapshot);
    return target.filters.agentId === row.agentId && target.filters.resourceId === row.resourceId && state.goal.projectId === row.projectId
      && row.publication?.version === pin.version && row.publication.digest === pin.digest && (!row.runId || !assignment.runId || row.runId === assignment.runId);
  }
  async function readable(row: Identity, context?: PlatformAgentOperationContext) {
    try {
      const found = await locate(row);
      if (found === undefined)
        return true;
      if (!found)
        return false;
      // Non-Case Goals keep the platform's normal project-history policy.
      if (!found.state.authority.caseBinding)
        return true;
      if (!caseGate || !matches(row, found.state, found.assignment))
        return false;
      if(!impactHistoryQualified(found.state,found.assignment!))return false;
      const authority = await currentSituationReadAuthority(found.state.goal, context);
      if (!authority)
        return false;
      const target = await agents().get(row.agentId, { organizationId: row.organizationId, spaceId: row.spaceId, projectId: row.projectId, resourceId: row.resourceId, resourceType: "runtime-agent",
        actor: authority.principal!.id, actorGroups: authority.principal!.groups });
      return !!target && target.projectId === row.projectId && target.resourceId === row.resourceId && await caseGate.readable(found.state, authority);
    }
    catch {
      return false;
    }
  }
  async function admitManaged(agentId: string, request: PlatformAgentRunRequest, context?: PlatformAgentOperationContext, execution = false):Promise<({owner:Owner}&SituationWorkerEvidence)|undefined> {
    if (!managedGoal(request.conversationId)) {
      if (context?.supervisionOwner)
        throw new PlatformAgentError("Supervised work requires its private conversation", 409);
      return;
    }
    if (!context?.supervisionRole || !context.publishedSnapshot)
      throw new PlatformAgentError("Managed work conversations are private; use the Goal input interface", 409);
    const row: Identity = { organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId!, resourceId: request.resourceId!, agentId, actor: request.actor!,
      conversationId: request.conversationId, owner: context.supervisionOwner, role: context.supervisionRole, publication: agentPublicationPin(context.publishedSnapshot) };
    const found = await locate(row);
    if (!found?.assignment || !matches(row, found.state, found.assignment) || !assignmentLaunchAllowed(found.state, found.assignment))
      throw new PlatformAgentError("Managed work conversation authority is unavailable", 403);
    const admission = found.state.authority.caseBinding
      ? execution && found.assignment.role === "worker"
        ? await caseGate?.admitWorker(found.state, context)
        : await caseGate?.allowed(found.state, context) ? {} : undefined
      : {};
    if (!admission)
      throw new PlatformAgentError("Managed work conversation authority is unavailable", 403);
    const g = found.state.goal;
    const owner: Owner = { scope: { organizationId: g.organizationId, spaceId: g.spaceId, projectId: g.projectId, resourceId: g.resourceId, agentId: g.agentId, actor: g.actor }, goalId: g.goalId, assignmentId: found.assignment.id };
    return { owner, ...admission };
  }
  return {
    executionDeadline:async(job:PlatformAgentJobRecord)=>{
      const found=await locate({organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId,resourceId:job.resourceId,agentId:job.agentId,actor:job.request.actor,
        conversationId:job.request.conversationId,owner:job.supervisionOwner,role:job.request.supervisionRole,publication:job.publication});
      if(!found||!matches({organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId,resourceId:job.resourceId,agentId:job.agentId,actor:job.request.actor,
        conversationId:job.request.conversationId,owner:job.supervisionOwner,role:job.request.supervisionRole,publication:job.publication},found.state,found.assignment)
        ||found.assignment?.jobId!==job.jobId||!validExecutionDeadline(found.assignment.executionDeadline)||!deadlineBudgetMatches(found.state.goal,found.assignment,job.request.runtimeBudget))
        throw new PlatformAgentError("The native Job has no provable immutable execution deadline",403);
      return structuredClone(found.assignment.executionDeadline);
    },
    job: (job: PlatformAgentJobRecord, filters: PlatformAgentProjectResourceFilters, context?: PlatformAgentOperationContext) => readable({
      organizationId: job.organizationId === filters.organizationId ? job.organizationId : undefined, spaceId: job.spaceId === filters.spaceId ? job.spaceId : undefined,
      projectId: job.projectId, resourceId: job.resourceId, agentId: job.agentId, actor: job.request.actor, conversationId: job.request.conversationId,
      owner: job.supervisionOwner, role: job.request.supervisionRole, publication: job.publication
    }, context),
    run: (run: PlatformAgentRunRecord, filters: PlatformAgentProjectResourceFilters, context?: PlatformAgentOperationContext) => readable({
      organizationId: filters.organizationId, spaceId: filters.spaceId, projectId: run.projectId, resourceId: run.resourceId, agentId: run.agentId, actor: run.audit?.actor ?? "",
      conversationId: run.conversationId, owner: run.supervisionOwner, runId: run.runId,
      ...(run.audit?.publishedVersion && run.audit?.publishedDigest ? { publication: { version: run.audit.publishedVersion, digest: run.audit.publishedDigest } } : {})
    }, context),
    admit: async (agentId: string, request: PlatformAgentRunRequest, context?: PlatformAgentOperationContext) =>
      (await admitManaged(agentId, request, context))?.owner,
    admitExecution: (agentId: string, request: PlatformAgentRunRequest, context?: PlatformAgentOperationContext) =>
      admitManaged(agentId, request, context, true)
  };
}
export type AgentHistoryAccess = ReturnType<typeof createAgentHistoryAccess>;

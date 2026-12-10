import type { AgentGoalAssignment, AgentGoalScope, PlatformAgentJobRecord } from "#shared/agents";
import type { PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalRepository, AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionJobRef, AgentSupervisionOptions, SupervisorJobControl } from "./supervisor_contracts.js";
import { assignmentLaunchAllowed } from "./supervisor_model.js";
import { goalJobMatches, restoreGoalAuthority } from "./supervisor_authority.js";
import { assignmentAgent } from "./supervisor_specialists.js";
import { agentJobPublishedSnapshot } from "../../agents/platform_agent_contract.js";
import { denyUnwiredSituationGate, type SituationExecutionGate } from "../situations/situation_work_contracts.js";

/** Private queue ownership resolves the root Goal; public references identify the actual execution resource. */
export function createSupervisorDispatchValidation(namespace: string, repo: AgentGoalRepository, agents: () => PlatformAgentStudioService, options: AgentSupervisionOptions,caseGate:SituationExecutionGate=denyUnwiredSituationGate,jobControl?:SupervisorJobControl) {
  async function executionAuthorized(state: AgentGoalState, assignment: AgentGoalAssignment, job: PlatformAgentJobRecord): Promise<boolean> {
    try {
      const context = await restoreGoalAuthority(state, options);
      if(!await caseGate.allowed(state,context))return false;
      if (assignment.specialistId) {
        const target = assignmentAgent(state, assignment);
        const current = await agents().get(target.filters.agentId, { ...target.filters, actorGroups: context.principal?.groups });
        agentJobPublishedSnapshot({ ...job, publishedSnapshot: target.snapshot }, current);
      }
      return true;
    } catch { return false; }
  }
  async function resolvedRef(ref:AgentSupervisionJobRef){
    if (options.supervisionEnabled === false) return;
    const state = await repo.read(namespace, ref.goalScope ?? ref, ref.goalId); if (!state) return;
    const assignment = state.assignments.find(value => value.id === ref.assignmentId);
    if (!assignment || !assignmentLaunchAllowed(state, assignment) || assignment.generation !== ref.generation || assignment.jobId !== ref.jobId || assignment.role !== ref.role) return;
    const target = assignmentAgent(state, assignment);
    if (ref.agentId !== target.filters.agentId || ref.resourceId !== target.filters.resourceId || ref.actor !== state.goal.actor
      || ref.organizationId !== state.goal.organizationId || ref.spaceId !== state.goal.spaceId || ref.projectId !== state.goal.projectId) return;
    if(state.authority.caseBinding&&!jobControl)return;
    const job=jobControl?await jobControl.read(state,assignment):await agents().getJob(ref.agentId,ref.jobId,target.filters);
    if(!job||!goalJobMatches(state,job,ref.role,assignment))return;
    return {state,assignment,job};
  }
  async function validateJobRef(ref: AgentSupervisionJobRef): Promise<boolean> {
    const found=await resolvedRef(ref);if(!found)return false;
    const {state,assignment,job}=found;
    const reclaimable = job && (job.status === "queued" || job.status === "running" && Boolean(job.leaseUntil && Date.parse(job.leaseUntil) <= Date.now()));
    return !!reclaimable && await executionAuthorized(state, assignment, job);
  }
  async function peekJobRef(ref:AgentSupervisionJobRef){
    const found=await resolvedRef(ref);if(!found)return null;
    const j=found.job;return {jobId:j.jobId,jobType:j.jobType,status:j.status,organizationId:j.organizationId,spaceId:j.spaceId,projectId:j.projectId,
      resourceId:j.resourceId,resourceType:j.resourceType,agentId:j.agentId,request:{actor:j.request.actor,supervisionRole:j.request.supervisionRole}};
  }
  async function pendingJobs(filters: PlatformAgentProjectResourceFilters): Promise<AgentSupervisionJobRef[]> {
    if (!filters.organizationId || !filters.spaceId || options.supervisionEnabled === false) return [];
    const states = await repo.list(namespace, { organizationId: filters.organizationId, spaceId: filters.spaceId, projectId: filters.projectId });
    const refs: AgentSupervisionJobRef[] = [];
    for (const state of states.slice(0, 20)) for (const assignment of state.assignments) {
      if (!assignment.jobId || !assignmentLaunchAllowed(state, assignment)) continue;
      const target = assignmentAgent(state, assignment);
      const ref: AgentSupervisionJobRef = {
        organizationId: state.goal.organizationId, spaceId: state.goal.spaceId, projectId: state.goal.projectId,
        resourceId: target.filters.resourceId, agentId: target.filters.agentId, actor: state.goal.actor, resourceType: "runtime-agent", goalId: state.goal.goalId,
        ...(assignment.specialistId ? { goalScope: { organizationId: state.goal.organizationId, spaceId: state.goal.spaceId, projectId: state.goal.projectId,
          resourceId: state.goal.resourceId, agentId: state.goal.agentId, actor: state.goal.actor } } : {}),
        assignmentId: assignment.id, generation: assignment.generation, jobId: assignment.jobId, role: assignment.role
      };
      if (await validateJobRef(ref)) refs.push(ref);
    }
    return refs;
  }
  async function validateJob(job: PlatformAgentJobRecord): Promise<boolean> {
    if (!job.organizationId || !job.spaceId || !job.request.supervisionRole || options.supervisionEnabled === false) return false;
    const scope: AgentGoalScope = { organizationId: job.organizationId, spaceId: job.spaceId, projectId: job.projectId, resourceId: job.resourceId, agentId: job.agentId, actor: job.request.actor };
    const owner = job.supervisionOwner;
    const owned = owner ? await repo.read(namespace, owner.scope, owner.goalId) : undefined;
    for (const state of owner ? owned ? [owned] : [] : await repo.list(namespace, scope)) {
      const assignment = state.assignments.find(value => value.jobId === job.jobId && (!owner || value.id === owner.assignmentId));
      if (assignment && goalJobMatches(state, job, assignment.role, assignment) && assignmentLaunchAllowed(state, assignment)) return executionAuthorized(state, assignment, job);
    }
    return false;
  }
  return { pendingJobs, validateJobRef, validateJob,peekJobRef };
}

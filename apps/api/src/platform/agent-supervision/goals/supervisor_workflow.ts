import type { AgentGoalScope } from "#shared/agents";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalRepository, AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions, SupervisorJobControl } from "./supervisor_contracts.js";
import { activeAssignment, assignmentMatchesFence, assignmentLaunchAllowed as launchAllowed, goalEvent } from "./supervisor_model.js";
import { claimGoalAssignment, nextGoalAssignment, scheduleGoal, settleGoalAssignment } from "./supervisor_engine.js";
import { controlGoal, finishGoalControl } from "./supervisor_commands.js";
import { claimGoalEffect, completeGoalEffect, ensureGoalEffect } from "./supervisor_effects.js";
import { goalJobMatches, restoreGoalAuthority } from "./supervisor_authority.js";
import { readAssignmentJob, enqueueGoalAssignment, goalJobResult } from "./supervisor_executor.js";
import { assignmentAgent } from "./supervisor_specialists.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { readGoalSessionManifest, reconcileGoalSessionManifest } from "./supervisor_sources.js";
import { createSupervisorDispatchValidation } from "./supervisor_dispatch_validation.js";
import { denyUnwiredSituationGate, type SituationExecutionGate } from "../situations/situation_work_contracts.js";
import {prepareImpactEvidence} from "./supervisor_impact_evidence.js";
import {createImpactRefresh} from "./supervisor_impact_refresh.js";
import {assignmentDeadlineExpired} from "./supervisor_deadline.js";

export function createSupervisorWorkflow(namespace: string, repo: AgentGoalRepository, agents: () => PlatformAgentStudioService, options: AgentSupervisionOptions,caseGate:SituationExecutionGate=denyUnwiredSituationGate,jobControl?:SupervisorJobControl) {
  const refreshImpact=createImpactRefresh(namespace,repo,options,caseGate);
  const read = async (scope: AgentGoalScope, id: string): Promise<AgentGoalState> => {
    const state = await repo.read(namespace, scope, id);
    if (!state) throw new PlatformAgentError("Goal not found", 404);
    return state;
  };
  async function cancel(state: AgentGoalState): Promise<void> {
    for (const value of state.assignments.filter(activeAssignment)) {
      if (value.restartRequested || value.revision !== state.goal.revision || assignmentDeadlineExpired(value) || ["pausing", "stopping"].includes(state.goal.status)) {
        await repo.change(namespace, state.goal, state.goal.goalId, current => { const assignment = current.assignments.find(item => item.id === value.id); if (assignment && activeAssignment(assignment)) ensureGoalEffect(current, "cancel", assignment); });
      }
    }
    const fresh = await read(state.goal, state.goal.goalId);
    for (const effect of fresh.effects.filter(value => value.kind === "cancel" && ["pending", "running"].includes(value.status))) {
      const claim = await repo.change(namespace, state.goal, state.goal.goalId, current => {
        const value = current.effects.find(item => item.id === effect.id); return value ? claimGoalEffect(value) : undefined;
      });
      if (!claim) continue;
      try {
        const current = await read(state.goal, state.goal.goalId), assignment = current.assignments.find(item => item.id === claim.assignmentId);
        if (!assignment || !activeAssignment(assignment)) { await repo.change(namespace, state.goal, state.goal.goalId, value => completeGoalEffect(value, claim)); continue; }
        const job = await readAssignmentJob(agents(), current, assignment,jobControl);
        if (!job) throw new Error("Launch cancellation awaits a durable enqueue outcome; reservation retained");
        if (!goalJobMatches(current, job, assignment.role, assignment)) throw new Error("Refusing to cancel a Job outside Goal authority");
        const target = assignmentAgent(current, assignment);
        if(jobControl)await jobControl.cancel(current,assignment,job);
        else await agents().cancelJob(target.filters.agentId, job.jobId, { ...target.filters, reason: "Goal paused, stopped, revised or input superseded" });
        await repo.change(namespace, state.goal, state.goal.goalId, value => {
          const target = value.assignments.find(item => item.id === assignment.id);
          if (target && activeAssignment(target)) target.jobId = job.jobId;
          completeGoalEffect(value, claim);
        });
      } catch (error) { await repo.change(namespace, state.goal, state.goal.goalId, value => completeGoalEffect(value, claim, error instanceof Error ? error.message : String(error))); }
    }
  }

  async function observe(initial: AgentGoalState): Promise<void> {
    for (const assignment of initial.assignments.filter(value => activeAssignment(value) || value.usageState === "unknown")) {
      const job = await readAssignmentJob(agents(), initial, assignment,jobControl);
      if (!job) continue;
      if (!goalJobMatches(initial, job, assignment.role, assignment)) throw new PlatformAgentError("Goal Job escaped its authority", 409);
      await repo.change(namespace, initial.goal, initial.goal.goalId, state => {
        const current = state.assignments.find(value => value.id === assignment.id);
        if (!current || !assignmentMatchesFence(current, assignment) || !activeAssignment(current)) return;
        current.jobId = job.jobId; current.status = "running";
        const effect = state.effects.find(value => value.kind === "launch" && value.assignmentId === current.id);
        if (effect) effect.status = "completed";
      });
      const result = await goalJobResult(agents(), initial, assignment, job,jobControl);
      if(result?.status==="completed"&&result.runId&&result.answer&&assignment.role==="worker"&&!assignment.restartRequested){
        try{result.impactEvidence=await prepareImpactEvidence(initial,assignment,result.answer,{runId:result.runId,runStatus:result.runStatus,tools:result.toolReceipts},options);}
        catch(error){result.impactError=error instanceof PlatformAgentError?error.message:"Current native impact evidence could not be verified";}
      }
      if(result&&assignment.role==="reviewer"&&initial.authority.impactAnalysis)await refreshImpact(await read(initial.goal,initial.goal.goalId));
      if (result) await repo.change(namespace, initial.goal, initial.goal.goalId, state => settleGoalAssignment(state, assignment.id, result, assignment));
    }
  }

  async function launch(initial: AgentGoalState): Promise<void> {
    const quotas = options.supervisionQuotas ?? { tenant: 16, project: 8, model: 8 };
    for (let slot = 0; slot < initial.goal.budget.maxWorkers; slot++) {
      const candidateState = await read(initial.goal, initial.goal.goalId), candidate = nextGoalAssignment(candidateState);
      if (!candidate) break;
      if(!await caseGate.allowed(candidateState))break;
      const modelKey = assignmentAgent(candidateState, candidate).snapshot.model || "runtime-default";
      const claim = await repo.change(namespace, initial.goal, initial.goal.goalId, state => {
        const assignment = claimGoalAssignment(state, new Date(), 60_000, candidate.id);
        if (!assignment) return;
        const effect = ensureGoalEffect(state, "launch", state.assignments.find(value => value.id === assignment.id)!);
        // Assignment lease is the launch fence. Its effect is durably claimed in this same admission.
        const effectClaim = claimGoalEffect(effect);
        if (!effectClaim) return;
        return { assignment, effect: effectClaim };
      }, { admission: { tenantLimit: quotas.tenant, projectLimit: quotas.project, modelLimit: quotas.model, modelKey } });
      if (!claim) break;
      let enqueueAttempted = false;
      let durableJobId: string | undefined;
      try {
        const state = await read(initial.goal, initial.goal.goalId);
        if (!launchAllowed(state, claim.assignment)) {
          await repo.change(namespace, initial.goal, initial.goal.goalId, current => {
            settleGoalAssignment(current, claim.assignment.id, { status: "canceled", executionStarted: false }, claim.assignment);
            completeGoalEffect(current, claim.effect);
          });
          break;
        }
        await restoreGoalAuthority(state, options);
        if(!await caseGate.allowed(state))throw new PlatformAgentError("Situation mandate or current subject access is unavailable",403);
        enqueueAttempted = true;
        const job = await enqueueGoalAssignment(agents(), state, claim.assignment, options);
        durableJobId = job.jobId;
        const accepted = await repo.change(namespace, initial.goal, initial.goal.goalId, current => {
          const assignment = current.assignments.find(value => value.id === claim.assignment.id);
          if (!assignment || !activeAssignment(assignment)) return false;
          // A recovered generation owns the same stable Job. An old receipt may not cancel its live work.
          if (!assignmentMatchesFence(assignment, claim.assignment)) return launchAllowed(current, assignment) && (!assignment.jobId || assignment.jobId === job.jobId);
          assignment.jobId = job.jobId; assignment.status = "running";
          const ticket = current.tickets.find(value => value.id === assignment.ticketId);
          if (ticket && ticket.status !== "superseded") ticket.status = "running";
          completeGoalEffect(current, claim.effect); goalEvent(current, "assignment.started", `${assignment.role}: ${job.jobId}`);
          return launchAllowed(current, assignment);
        });
        if (!accepted) { const target = assignmentAgent(state, claim.assignment);
          if(jobControl)await jobControl.cancel(state,claim.assignment,job);
          else await agents().cancelJob(target.filters.agentId, job.jobId, { ...target.filters, reason: "Goal changed during launch" }); }
      } catch (error) {
        await repo.change(namespace, initial.goal, initial.goal.goalId, state => {
          const assignment = state.assignments.find(value => value.id === claim.assignment.id);
          if (!assignment || !assignmentMatchesFence(assignment, claim.assignment)) return;
          const message = error instanceof Error ? error.message : String(error);
          // A definitive admission denial did not execute; network/5xx may have committed an enqueue.
          if (!enqueueAttempted && error instanceof PlatformAgentError && error.status < 500) {
            settleGoalAssignment(state, assignment.id, { status: "failed", error: message, executionStarted: false }, claim.assignment);
            completeGoalEffect(state, claim.effect);
          } else {
            if (durableJobId) { assignment.jobId = durableJobId; assignment.status = "running"; }
            assignment.error = message;
            completeGoalEffect(state, claim.effect, message);
          }
        });
      }
    }
  }
  async function advanceOne(initial: AgentGoalState): Promise<void> {
    if(initial.authority.caseBinding&&["active","reviewing"].includes(initial.goal.status)&&!await caseGate.allowed(initial)){
      await repo.change(namespace,initial.goal,initial.goal.goalId,state=>{
        if(["active","reviewing"].includes(state.goal.status)){
          controlGoal(state,"pause",state.goal.revision);
          state.goal.attention="Situation mandate or current subject access is unavailable; inspect before resuming.";
        }
      });
    }
    if (initial.goal.sessionId && ["active", "reviewing"].includes(initial.goal.status)) {
      await restoreGoalAuthority(initial, options);
      const manifest = await readGoalSessionManifest(agents(), initial);
      if (manifest) await repo.change(namespace, initial.goal, initial.goal.goalId, state => reconcileGoalSessionManifest(state, manifest));
    }
    await cancel(await read(initial.goal, initial.goal.goalId)); await observe(await read(initial.goal, initial.goal.goalId));
    await refreshImpact(await read(initial.goal,initial.goal.goalId));
    await repo.change(namespace, initial.goal, initial.goal.goalId, state => { finishGoalControl(state); scheduleGoal(state); });
    await launch(await read(initial.goal, initial.goal.goalId));
  }
  return { read, cancel, advanceOne, ...createSupervisorDispatchValidation(namespace, repo, agents, options,caseGate,jobControl) };
}

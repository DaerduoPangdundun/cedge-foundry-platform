import { randomUUID, createHash } from "node:crypto";
import type { AgentGoalAssignment, PlatformAgentLlmAudit } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { activeAssignment, assignmentMatchesFence, currentTickets, goalEvent } from "./supervisor_model.js";
import { budgetWasExceeded, hasUnknownUsage, reserveAssignmentBudget, settleAssignmentBudget, specialistBudgetIsWaiting } from "./supervisor_budget.js";
import { assignmentInputIds, consumeInputsFromRun, inputTargets, markInputsDelivered, outstandingInput } from "./supervisor_inbox.js";
import { ensureGoalEffect } from "./supervisor_effects.js";
import { applySupervisorRouting, installSupervisorPlan, parseSupervisorObject, planPrompt, workerPrompt } from "./supervisor_router.js";
import { applySupervisorReview, reviewPrompt } from "./supervisor_review.js";
import { usesWorkReports, ticketSpecialist, ticketConversation, parseWorkReport, applyWorkReport, hasUnreconciledWriteAttempts } from "./supervisor_reports.js";
import { goalTimeExpired } from "./supervisor_budget.js";
import {goalExecutionDeadline,validExecutionDeadline,assignmentDeadlineExpired} from "./supervisor_deadline.js";
export { DEFAULT_GOAL_BUDGET } from "./supervisor_budget.js";
export { activeAssignment, goalEvent } from "./supervisor_model.js";
export { goalView } from "./supervisor_projection.js";
export { createGoalState, controlGoal, reviseGoal } from "./supervisor_commands.js";
export { addGoalInput } from "./supervisor_inbox.js";
export { receiveGoalEvent, updateGoalPolicy } from "./supervisor_intake.js";

function assignment(state: AgentGoalState, role: AgentGoalAssignment["role"], prompt: string, ticketId?: string, purpose?: AgentGoalAssignment["purpose"]): AgentGoalAssignment {
  const ticket=role==="worker"?state.tickets.find(ticket=>ticket.id===ticketId):undefined;
  const specialistId = ticket?ticketSpecialist(ticket):undefined;
  const value: AgentGoalAssignment = {
    id: randomUUID(), role, prompt, ticketId, purpose, revision: state.goal.revision, inputSeq: state.goal.inputSeq,executionDeadline:goalExecutionDeadline(state.goal),
    inputIds: assignmentInputIds(state, role, ticketId), policyVersion: state.goal.policyVersion,
    status: "pending", generation: 1, attempts: 0, reservedCalls: 0, reservedTokens: 0, reservedCostUsd: 0,
    ...(specialistId ? { specialistId } : {}),...(ticket?{delegationSeq:ticket.reassignments?.length??0}: {})
  };
  value.conversationId=ticket?ticketConversation(state,ticket):`goal:${state.goal.goalId}:revision:${value.revision}:${role}:${value.id}`;
  state.assignments.push(value); ensureGoalEffect(state, "launch", value);
  return value;
}

export function scheduleGoal(state: AgentGoalState): void {
  if (!["active", "reviewing"].includes(state.goal.status) || hasUnknownUsage(state)) return;
  if (state.assignments.some(value => activeAssignment(value) && (value.revision !== state.goal.revision || value.restartRequested))) return;
  const current = state.assignments.filter(value => value.revision === state.goal.revision);
  if(goalTimeExpired(state)){
    state.goal.status="budget_exhausted";state.goal.attention="The work order's original execution deadline expired.";
    for(const value of current){if(activeAssignment(value)){value.restartRequested=true;ensureGoalEffect(state,"cancel",value);}else if(value.status==="pending"){value.status="canceled";value.generation++;}}
    goalEvent(state,"budget.time_exhausted",state.goal.attention);return;
  }
  if(current.some(value=>(value.status==="pending"||activeAssignment(value))&&!validExecutionDeadline(value.executionDeadline))){
    state.goal.status="blocked";state.goal.attention="An older task has no immutable execution deadline; inspect and explicitly resume or revise its Goal.";
    for(const value of current)if(!validExecutionDeadline(value.executionDeadline)&&activeAssignment(value)){value.restartRequested=true;ensureGoalEffect(state,"cancel",value);}
    return;
  }
  if (current.some(value => value.role !== "worker" && (activeAssignment(value) || value.status === "pending"))) return;
  const tickets = currentTickets(state);
  if (!tickets.length) { assignment(state, "planner", planPrompt(state), undefined, "plan"); return; }
  const unrouted = state.inputs.filter(value => outstandingInput(value) && !value.contextOnly && !inputTargets(value).length);
  if (unrouted.length) {
    if (!current.some(activeAssignment)){
      const route=assignment(state, "planner", planPrompt(state, "route"), undefined, "route");
      const handoffs=usesWorkReports(state)?tickets.filter(ticket=>ticket.report?.status==="hand_back"):[];
      if(handoffs.length)route.handoffRefs=handoffs.map(ticket=>({ticketId:ticket.id,assignmentId:ticket.report!.assignmentId,runId:ticket.report!.runId}));
    }
    return;
  }
  const handoffs=usesWorkReports(state)?tickets.filter(ticket=>ticket.report?.status==="hand_back"):[];
  if(handoffs.length){
    if(handoffs.some(ticket=>(ticket.reassignments?.length??0)>=3)){state.goal.status="waiting_for_user";state.goal.attention="A task reached its handoff limit. Review its scope and specialist capabilities.";return;}
    if(!current.some(activeAssignment)){
      const route=assignment(state,"planner",planPrompt(state,"route"),undefined,"route");
      route.handoffRefs=handoffs.map(ticket=>({ticketId:ticket.id,assignmentId:ticket.report!.assignmentId,runId:ticket.report!.runId}));
    }
    return;
  }
  if (tickets.some(ticket => ticket.status === "failed")) { state.goal.status = "blocked"; state.goal.attention = "A worker failed. Inspect its evidence before resuming."; return; }
  if (tickets.every(ticket => ticket.status === "ready") && !current.some(value => activeAssignment(value) || value.status === "pending")) {
    assignment(state, "reviewer", reviewPrompt(state), undefined, "review"); state.goal.status = "reviewing"; return;
  }
  state.goal.status = "active";
  for (const ticket of tickets.filter(value => value.status === "pending" && !value.report && value.dependencies.every(id => tickets.find(item => item.id === id)?.status === "ready"))) {
    if (current.some(value => value.ticketId === ticket.id && (activeAssignment(value) || value.status === "pending"))) continue;
    assignment(state, "worker", workerPrompt(state, ticket), ticket.id, "work");
  }
  if(usesWorkReports(state)&&!state.assignments.some(value=>value.revision===state.goal.revision&&(activeAssignment(value)||value.status==="pending"))){
    const question=tickets.find(ticket=>ticket.report?.status==="needs_human")?.report?.question;
    if(question){state.goal.status="waiting_for_user";state.goal.attention=question;}
    else if(tickets.some(ticket=>ticket.report?.status==="waiting"))state.goal.attention="Waiting for a new addressed input or bound Case observation.";
  }
}

function resourceConflict(state: AgentGoalState, left: AgentGoalAssignment, right: AgentGoalAssignment): boolean {
  if (state.authority.serializeWorkers) return true;
  const first = state.tickets.find(ticket => ticket.id === left.ticketId)?.resources ?? [];
  const second = state.tickets.find(ticket => ticket.id === right.ticketId)?.resources ?? [];
  return first.some(a => second.some(b => a.resourceId === b.resourceId && a.resourceType === b.resourceType && (a.mode === "write" || b.mode === "write")));
}

export function nextGoalAssignment(state: AgentGoalState, now = new Date(), assignmentId?: string): AgentGoalAssignment | undefined {
  if (!["active", "reviewing"].includes(state.goal.status) || hasUnknownUsage(state) || goalTimeExpired(state, now)) return;
  const running = state.assignments.filter(activeAssignment);
  const candidate = state.assignments.find(value => (!assignmentId || value.id === assignmentId) && value.revision === state.goal.revision && !value.restartRequested
    && !assignmentDeadlineExpired(value, now.getTime())
    && (value.status === "pending" || value.status === "launching" && Date.parse(value.leaseUntil ?? "") <= now.getTime())
    && !specialistBudgetIsWaiting(state, value)
    && !running.some(other => other.id !== value.id && (other.revision !== state.goal.revision || other.restartRequested || resourceConflict(state, value, other))));
  if (!candidate || running.filter(value => value.id !== candidate.id).length >= (state.authority.serializeWorkers ? 1 : state.goal.budget.maxWorkers)) return;
  return candidate;
}

export function claimGoalAssignment(state: AgentGoalState, now = new Date(), leaseMs = 60_000, assignmentId?: string): AgentGoalAssignment | undefined {
  const candidate = nextGoalAssignment(state, now, assignmentId);
  if (!candidate) return;
  if (candidate.attempts >= 5) { state.goal.status = "blocked"; state.goal.attention = "Launch outcome remains uncertain after retries; inspect its durable Job before resuming."; return; }
  if (!reserveAssignmentBudget(state, candidate, now)) return;
  if (candidate.status === "launching") candidate.generation++;
  candidate.status = "launching"; candidate.leaseToken = randomUUID(); candidate.leaseUntil = new Date(now.getTime() + leaseMs).toISOString(); candidate.attempts++;
  markInputsDelivered(state, candidate);
  return structuredClone(candidate);
}

export interface AssignmentResult {
  status: "completed" | "failed" | "canceled"; runId?: string; answer?: string; error?: string;
  llm?: PlatformAgentLlmAudit; evidence?: string[]; executionStarted?: boolean;
  runStatus?: import("#shared/agents").PlatformAgentRunRecord["status"];
  toolReceipts?: import("./supervisor_reports.js").WorkerReportEvidence["tools"];
  impactEvidence?:import("#shared/agents").AgentSituationImpactEvidence;impactError?:string;
  modelUsage?:import("./supervisor_contracts.js").SupervisorModelUsage;
}
export function settleGoalAssignment(state: AgentGoalState, id: string, result: AssignmentResult, fence?: { generation: number; leaseToken?: string }): void {
  const value = state.assignments.find(item => item.id === id);
  if (!value || !assignmentMatchesFence(value, fence) || !activeAssignment(value) && value.usageState !== "unknown") return;
  if (!settleAssignmentBudget(state, value, result)) {
    state.goal.attention = value.unknownReason;
    if (!["pausing", "stopping", "paused", "stopped"].includes(state.goal.status)) state.goal.status = "blocked";
    goalEvent(state, "assignment.usage_unknown", value.unknownReason!); return;
  }
  value.status = result.status; value.runId = result.runId; value.error = result.error;
  value.resultFingerprint = createHash("sha256").update(JSON.stringify([result.status, result.runId, result.answer, result.evidence])).digest("hex");
  goalEvent(state, `assignment.${result.status}`, result.error ?? value.role);
  if (value.revision !== state.goal.revision || ["pausing", "stopping", "paused", "stopped"].includes(state.goal.status)) return;
  if (result.status !== "completed" && assignmentDeadlineExpired(value)) {
    state.goal.status = "budget_exhausted"; state.goal.attention = "The work order's original execution deadline expired."; return;
  }
  if (value.restartRequested) {
    const ticket = state.tickets.find(item => item.id === value.ticketId); if (ticket && ticket.status !== "superseded") ticket.status = "pending";
    if(usesWorkReports(state)&&hasUnreconciledWriteAttempts(state,result.toolReceipts)){state.goal.status="waiting_for_user";state.goal.attention="Review the preceding Run's write attempts before applying the follow-up.";}
    return;
  }
  if (budgetWasExceeded(state)) { state.goal.status = "budget_exhausted"; state.goal.attention = "Actual execution usage exceeded the configured budget."; return; }
  if (result.status !== "completed" || !result.runId || !result.answer?.trim()) { state.goal.status = "blocked"; state.goal.attention = result.error ?? "Missing durable worker result."; return; }
  try {
    // An effective input arriving after the sealed assignment cannot be satisfied by its report.
    if (value.role !== "worker" && value.inputSeq !== state.goal.inputSeq) return;
    if (value.role === "planner") {
      const parsed = parseSupervisorObject(result.answer);
      if (value.purpose === "route") applySupervisorRouting(state, value, parsed); else installSupervisorPlan(state, value, parsed);
    } else if (value.role === "worker") {
      const ticket = currentTickets(state).find(item => item.id === value.ticketId);
      if (!ticket) return;
      if(usesWorkReports(state)){
        if(result.impactError)throw new Error(result.impactError);
        applyWorkReport(state,value,ticket,parseWorkReport(state,value,result.answer,{runId:result.runId,runStatus:result.runStatus,tools:result.toolReceipts,impactEvidence:result.impactEvidence}));
        return;
      }
      ticket.status = "ready"; ticket.result = result.answer; ticket.runId = result.runId; ticket.evidence = [...new Set([result.runId, ...(result.evidence ?? [])])];
    } else applySupervisorReview(state, value, parseSupervisorObject(result.answer));
    consumeInputsFromRun(state, value, result.runId);
  } catch (error) { state.goal.status = "blocked"; state.goal.attention = error instanceof Error ? error.message : String(error); }
}

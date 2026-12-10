import { randomUUID } from "node:crypto";
import type { AgentGoalBudget, AgentGoalCommand, AgentGoalScope, AgentGoalSpecialist } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { activeAssignment, goalEvent } from "./supervisor_model.js";
import { criteriaFromTexts } from "./supervisor_router.js";
import { hasUnknownUsage, validateGoalBudget, goalTimeExpired } from "./supervisor_budget.js";
import { ensureGoalEffect } from "./supervisor_effects.js";
import { rerouteOutstandingInputsAfterRevision } from "./supervisor_inbox.js";
import { clearTicketReport, usesWorkReports } from "./supervisor_reports.js";
import { validExecutionDeadline } from "./supervisor_deadline.js";

export function createGoalState(scope: AgentGoalScope, input: { objective: string; conversationId: string; sessionId?: string; criteria?: string[]; budget?: Partial<AgentGoalBudget>; specialists?: AgentGoalSpecialist[]; reportProtocol?: "business_work_report_v1" }, authority: AgentGoalState["authority"]): AgentGoalState {
  const objective = input.objective.trim();
  if (!objective || objective.length > 20_000) throw new PlatformAgentError("Goal requires 1 to 20000 characters", 400);
  const now = new Date().toISOString();
  const state: AgentGoalState = {
    goal: {
      ...scope, goalId: randomUUID(), conversationId: input.conversationId, sessionId: input.sessionId,
      objective, originalInput: input.objective, revision: 1, version: 1, status: "active", mode: "supervised", createdAt: now, updatedAt: now,
      criteria: input.criteria ? criteriaFromTexts(input.criteria, false) : [], budget: validateGoalBudget(input.budget),
      usage: { providerCalls: 0, totalTokens: 0, estimatedCostUsd: 0, costKnown: true, unknownCostCalls: 0, reservedCalls: 0, reservedTokens: 0, reservedCostUsd: 0 },
      inputSeq: 0, plannedThrough: 0, proactiveMode: "off", proactiveRules: [], policyVersion: 1,
      ...(input.specialists?.length ? { specialists: structuredClone(input.specialists) } : {})
    },
    tickets: [], inputs: [], assignments: [], events: [], effects: [], authority:{...authority,...(input.reportProtocol?{reportProtocol:input.reportProtocol}:{})}
  };
  goalEvent(state, "goal.created", objective); return state;
}

export function requestAssignmentCancellation(state: AgentGoalState): void {
  for (const assignment of state.assignments) {
    if (assignment.status === "pending") { assignment.status = "canceled"; assignment.generation++; }
    if (activeAssignment(assignment)) { assignment.restartRequested = true; ensureGoalEffect(state, "cancel", assignment); }
  }
  for (const effect of state.effects) if (effect.kind === "launch" && effect.status === "pending") effect.status = "completed";
}

export function finishGoalControl(state: AgentGoalState): void {
  if (!["pausing", "stopping"].includes(state.goal.status) || state.assignments.some(activeAssignment) || hasUnknownUsage(state)) return;
  state.goal.status = state.goal.status === "pausing" ? "paused" : "stopped";
  if (state.goal.status === "paused") state.goal.mode = "simple";
  goalEvent(state, `goal.${state.goal.status}`, state.goal.status);
}

export function controlGoal(state: AgentGoalState, command: AgentGoalCommand, expectedRevision: number): void {
  if (state.goal.revision !== expectedRevision) throw new PlatformAgentError("Goal revision changed", 409);
  if (["completed", "stopped"].includes(state.goal.status)) throw new PlatformAgentError("Goal has ended", 409);
  if (command === "resume") {
    if (!["paused", "blocked", "waiting_for_user", "budget_exhausted", "draft"].includes(state.goal.status)
      || state.assignments.some(activeAssignment) || hasUnknownUsage(state)) throw new PlatformAgentError("Goal is not safely resumable", 409);
    const { usage, budget } = state.goal;
    if (usage.totalTokens + usage.reservedTokens >= budget.maxTotalTokens || usage.providerCalls + usage.reservedCalls >= budget.maxProviderCalls
      || budget.maxEstimatedCostUsd !== undefined && usage.estimatedCostUsd + usage.reservedCostUsd >= budget.maxEstimatedCostUsd || goalTimeExpired(state)) throw new PlatformAgentError("Increase the exhausted goal budget before resuming", 409);
    state.goal.status = "active"; state.goal.mode = "supervised"; delete state.goal.attention;
    // An explicit resume retires unlaunched legacy work; never invent a deadline for an old execution.
    for (const assignment of state.assignments) if (assignment.status === "pending" && !validExecutionDeadline(assignment.executionDeadline)) {
      assignment.status = "canceled"; assignment.generation++;
      for (const effect of state.effects) if (effect.kind === "launch" && effect.assignmentId === assignment.id && effect.status === "pending") effect.status = "completed";
    }
    for (const ticket of state.tickets) if (ticket.revision === state.goal.revision && ["failed", "running"].includes(ticket.status)) ticket.status = "pending";
    if(usesWorkReports(state))for(const ticket of state.tickets)if(ticket.revision===state.goal.revision&&ticket.status!=="superseded"&&ticket.report&&ticket.report.status!=="ready"){
      clearTicketReport(ticket);ticket.status="pending";
    }
  } else {
    for (const cursor of state.goal.businessSourceCheckpoints ?? []) { delete cursor.leaseToken; delete cursor.leaseUntil; }
    state.goal.status = command === "pause" ? "pausing" : "stopping";
    requestAssignmentCancellation(state); finishGoalControl(state);
  }
  goalEvent(state, `goal.${command}`, command);
}

export function reviseGoal(state: AgentGoalState, objective: string, revision: number, budget?: Partial<AgentGoalBudget>, criteria?: string[]): void {
  if (state.goal.revision !== revision || ["completed", "stopped", "stopping"].includes(state.goal.status)) throw new PlatformAgentError("Goal revision cannot be changed", 409);
  if (!objective.trim() || objective.length > 20_000) throw new PlatformAgentError("Invalid objective", 400);
  const nextBudget = validateGoalBudget(budget, state.goal.budget);
  const nextCriteria = criteria ? criteriaFromTexts(criteria, false) : state.goal.criteria.filter(value => !value.inferred).map(value => ({ ...value, status: "pending" as const, evidence: [] }));
  state.goal.revision++; state.goal.objective = objective.trim(); state.goal.criteria = nextCriteria; state.goal.budget = nextBudget;
  delete state.goal.result; delete state.goal.pendingObjective;
  for (const ticket of state.tickets) ticket.status = "superseded";
  requestAssignmentCancellation(state); rerouteOutstandingInputsAfterRevision(state);
  state.goal.status = state.assignments.some(activeAssignment) || hasUnknownUsage(state) ? "pausing" : "active";
  state.goal.attention = state.goal.status === "pausing" ? "Target changed; waiting for previous executions to stop. Resume when paused." : undefined;
  goalEvent(state, "goal.revised", objective);
}

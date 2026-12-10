import type { AgentGoalAssignment, AgentGoalTicket } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import {assignmentDeadlineExpired} from "./supervisor_deadline.js";

export const activeAssignment = (assignment: AgentGoalAssignment): boolean =>
  assignment.status === "launching" || assignment.status === "running";

export const currentTickets = (state: AgentGoalState): AgentGoalTicket[] =>
  state.tickets.filter(ticket => ticket.revision === state.goal.revision && ticket.status !== "superseded");

export function goalEvent(state: AgentGoalState, type: string, message: string): void {
  const text = message.slice(0, 8_000);
  const previous = state.events.at(-1);
  if (previous?.type === type && previous.message === text && previous.revision === state.goal.revision) return;
  state.events.push({ seq: (previous?.seq ?? 0) + 1, type, message: text, at: new Date().toISOString(), revision: state.goal.revision });
}

export function assignmentMatchesFence(assignment: AgentGoalAssignment, fence?: { generation: number; leaseToken?: string }): boolean {
  return !fence || assignment.generation === fence.generation && assignment.leaseToken === fence.leaseToken;
}

export function assignmentLaunchAllowed(state: AgentGoalState, assignment: AgentGoalAssignment): boolean {
  const current = state.assignments.find(value => value.id === assignment.id);
  return ["active", "reviewing"].includes(state.goal.status) && assignment.revision === state.goal.revision
    &&!assignmentDeadlineExpired(assignment)
    && Boolean(current && activeAssignment(current) && !current.restartRequested && assignmentMatchesFence(current, assignment));
}

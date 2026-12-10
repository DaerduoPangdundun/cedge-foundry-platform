import type { AgentGoalAssignment, AgentGoalEffect, AgentGoalEvent, AgentGoalInput, AgentGoalRecordKind, AgentGoalTicket } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { AgentGoalPersistenceError } from "./supervisor_repository_validation.js";

export type AgentGoalChildPayload = AgentGoalTicket | AgentGoalInput | AgentGoalAssignment | AgentGoalEvent | AgentGoalEffect;
export interface AgentGoalChildRecord { kind: AgentGoalRecordKind; recordId: string; payload: AgentGoalChildPayload }
export function* goalChildRecords(state: AgentGoalState): Generator<AgentGoalChildRecord> {
  for (const payload of state.tickets) yield { kind: "ticket", recordId: payload.id, payload };
  for (const payload of state.inputs) yield { kind: "input", recordId: payload.id, payload };
  for (const payload of state.assignments) yield { kind: "assignment", recordId: payload.id, payload };
  for (const payload of state.events) yield { kind: "event", recordId: String(payload.seq), payload };
  for (const payload of state.effects) yield { kind: "effect", recordId: payload.id, payload };
}
/** Unknown persisted discriminators never become tasks or executable effects. */
export function appendGoalChild(state: AgentGoalState, kind: unknown, payload: unknown): void {
  if (!payload || typeof payload !== "object") throw new AgentGoalPersistenceError("Invalid persisted Goal child payload", 500);
  switch (kind) {
    case "ticket": state.tickets.push(payload as AgentGoalTicket); break;
    case "input": state.inputs.push(payload as AgentGoalInput); break;
    case "assignment": state.assignments.push(payload as AgentGoalAssignment); break;
    case "event": state.events.push(payload as AgentGoalEvent); break;
    case "effect": state.effects.push(payload as AgentGoalEffect); break;
    default: throw new AgentGoalPersistenceError("Unknown persisted Goal record kind", 500);
  }
}

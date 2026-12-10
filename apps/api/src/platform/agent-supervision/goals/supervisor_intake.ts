import { randomUUID } from "node:crypto";
import type { AgentGoalEventRule } from "#shared/agents";
import { isAgentGoalEventRule } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { addGoalInput } from "./supervisor_inbox.js";
import { goalEvent, activeAssignment } from "./supervisor_model.js";
import { ensureGoalEffect } from "./supervisor_effects.js";

export function updateGoalPolicy(state: AgentGoalState, mode: "off" | "observe" | "auto", rules: AgentGoalEventRule[], expectedRevision: number): void {
  if (state.goal.revision !== expectedRevision || ["completed", "stopped", "stopping"].includes(state.goal.status)) throw new PlatformAgentError("Goal policy cannot be changed", 409);
  if (!["off", "observe", "auto"].includes(mode) || !Array.isArray(rules) || rules.length > 20 || new Set(rules.map(rule => rule.id)).size !== rules.length
    || rules.some(rule => !isAgentGoalEventRule(rule))) throw new PlatformAgentError("Invalid goal event rules", 400);
  state.goal.proactiveMode = mode; state.goal.proactiveRules = structuredClone(rules); state.goal.policyVersion++;
  delete state.goal.businessSourceCheckpoints;
  const invalidated = new Set<string>();
  for (const input of state.inputs) if (input.source === "event" && ["pending", "delivered"].includes(input.status)) { input.status = "superseded"; invalidated.add(input.id); }
  for (const assignment of state.assignments) if (assignment.inputIds?.some(id => invalidated.has(id))) {
    assignment.restartRequested = true;
    if (assignment.status === "pending") assignment.status = "canceled";
    else if (activeAssignment(assignment)) ensureGoalEffect(state, "cancel", assignment);
  }
  goalEvent(state, "policy.changed", `${mode} v${state.goal.policyVersion}`);
}

export function receiveGoalEvent(state: AgentGoalState, event: { id: string; type: AgentGoalEventRule["eventType"]; text: string; ruleId?: string }): void {
  if (!["active", "reviewing"].includes(state.goal.status) || state.goal.proactiveMode === "off") return;
  // Business events are admitted only by their exact server-owned source rule.
  const rules = state.goal.proactiveRules.filter(rule => rule.enabled && rule.eventType === event.type
    && (event.type !== "business.situation.changed" || event.ruleId === rule.id));
  if (!rules.length || state.inputs.some(input => input.eventKey === event.id) || state.events.some(value => value.type === `event.observed:${event.id}`)) return;
  if (state.goal.proactiveMode === "observe") { goalEvent(state, `event.observed:${event.id}`, `Would accept ${event.type}; no work started.`); return; }
  addGoalInput(state, { id: randomUUID(), eventKey: event.id, text: event.text, source: "event", contextOnly: !rules.some(rule => rule.effect === "followup") });
}

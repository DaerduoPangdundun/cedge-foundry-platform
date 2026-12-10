import { randomUUID } from "node:crypto";
import type { AgentGoalAssignment, AgentGoalEffect } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";

export function ensureGoalEffect(state: AgentGoalState, kind: AgentGoalEffect["kind"], assignment?: AgentGoalAssignment): AgentGoalEffect {
  state.effects ??= [];
  const businessKey = `${state.goal.goalId}:${kind}:${assignment?.id ?? state.goal.revision}`;
  const previous = state.effects.find(effect => effect.kind === kind && effect.businessKey === businessKey);
  if (previous) return previous;
  const effect: AgentGoalEffect = {
    id: randomUUID(), kind, businessKey, ...(assignment ? { assignmentId: assignment.id } : {}),
    generation: 1, status: "pending", attempts: 0,
  };
  state.effects.push(effect);
  return effect;
}

export function claimGoalEffect(effect: AgentGoalEffect, now = new Date(), leaseMs = 60_000): AgentGoalEffect | undefined {
  if (effect.status === "completed" || effect.status === "failed" || effect.nextAttemptAt && Date.parse(effect.nextAttemptAt) > now.getTime()) return;
  if (effect.status === "running" && Date.parse(effect.leaseUntil ?? "") > now.getTime()) return;
  if (effect.status === "running") effect.generation++;
  effect.status = "running";
  effect.leaseToken = randomUUID();
  effect.leaseUntil = new Date(now.getTime() + leaseMs).toISOString();
  effect.attempts++;
  return structuredClone(effect);
}

export function completeGoalEffect(state: AgentGoalState, claim: AgentGoalEffect, error?: string): boolean {
  const effect = state.effects.find(candidate => candidate.id === claim.id);
  if (!effect || effect.generation !== claim.generation || effect.leaseToken !== claim.leaseToken || effect.status !== "running") return false;
  if (error) {
    effect.error = error.slice(0, 4_000);
    effect.status = effect.kind !== "cancel" && effect.attempts >= 5 ? "failed" : "pending";
    effect.nextAttemptAt = new Date(Date.now() + Math.min(60_000, 1_000 * 2 ** Math.min(effect.attempts, 6))).toISOString();
  } else {
    effect.status = "completed";
    delete effect.error;
    delete effect.nextAttemptAt;
  }
  delete effect.leaseUntil;
  delete effect.leaseToken;
  return true;
}

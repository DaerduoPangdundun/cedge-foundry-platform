import { createHash } from "node:crypto";
import { AGENT_GOAL_PERSISTENCE_LIMITS as LIMITS, isAgentGoalEventRule, type AgentGoalScope } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { validateSpecialistDefinitions, validateSpecialistCeiling } from "./supervisor_specialists.js";
import { validateSituationGoalWork } from "../situations/situation_work_validation.js";
import { validateStoredWorkReports } from "./supervisor_reports.js";
import { agentPublicationDigest, agentPublicationPin } from "../../agents/platform_agent_contract.js";
import {validExecutionDeadline,sameExecutionDeadline,goalExecutionDeadline,assignmentDuration} from "./supervisor_deadline.js";

export class AgentGoalPersistenceError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

export const GOAL_SCOPE_FIELDS = ["organizationId", "spaceId", "projectId", "resourceId", "agentId", "actor"] as const;
export function goalIdentifier(value: unknown, label: string, max = 512): asserts value is string {
  if (typeof value !== "string" || !value || value.trim() !== value || value.length > max || value.includes("\0")) {
    throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
  }
}
export function validateGoalScope(namespace: string, scope: Partial<AgentGoalScope>, complete = true): void {
  goalIdentifier(namespace, "namespace", 256);
  for (const field of GOAL_SCOPE_FIELDS) {
    if (complete || field === "organizationId" || field === "spaceId" || scope[field] !== undefined) goalIdentifier(scope[field], field);
  }
}
export const goalScopeTuple = (namespace: string, scope: AgentGoalScope) => [namespace, ...GOAL_SCOPE_FIELDS.map(field => scope[field])];
export function goalTupleKey(values: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
export function goalCreateDigest(state: AgentGoalState): string {
  const g = state.goal;
  const input = [g.originalInput, g.objective, g.mode, g.conversationId, g.sessionId ?? null,
  g.criteria.map(c => [c.text, c.inferred]),
  [g.budget.maxProviderCalls, g.budget.maxTotalTokens, g.budget.maxWorkers, g.budget.maxEstimatedCostUsd ?? null, g.budget.maxDurationMs ?? null],
  g.proactiveMode, g.proactiveRules.map(r => r.source ? [r.id, r.eventType, r.effect, r.enabled,
    [r.source.applicationId, r.source.applicationVersion, r.source.objectSetId, r.source.bindingId ?? null, r.source.intervalMs ?? null,
      ...(r.source.applicationResourceId!==undefined?[r.source.applicationResourceId,r.source.applicationResourceType]:[])]] : [r.id, r.eventType, r.effect, r.enabled])];
  // Unconfigured legacy Goals retain their persisted idempotency digest across this additive upgrade.
  const parts=g.specialists?.length ? [...input, g.specialists.map(s => [s.id, s.agentId, s.resourceId,
    [s.publication.version, s.publication.digest], s.capabilities, s.description, s.toolNames,
    s.budget ? [s.budget.maxProviderCalls, s.budget.maxTotalTokens] : null])] : input;
  const configured=state.authority.reportProtocol?[...parts,state.authority.reportProtocol]:parts;
  return state.authority.caseBinding?agentPublicationDigest([...configured,state.authority.caseBinding,state.authority.caseContext,state.authority.allowedToolNames,
    state.authority.credential,agentPublicationPin(state.authority.snapshot)]):goalTupleKey(configured);
}
export function goalJsonBytes(value: unknown, limit: number, label: string): number {
  let json: string | undefined;
  try { json = JSON.stringify(value); } catch { throw new AgentGoalPersistenceError(`Goal ${label} is not JSON serializable`, 400); }
  if (json === undefined) throw new AgentGoalPersistenceError(`Goal ${label} is not JSON serializable`, 400);
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > limit) throw new AgentGoalPersistenceError(`Goal ${label} exceeds its ${limit}-byte limit`, 413);
  return bytes;
}
function integer(value: unknown, label: string, minimum = 0) {
  if (!Number.isSafeInteger(value) || Number(value) < minimum) throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
}
function nonnegative(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
}
function timestamp(value: unknown, label: string) {
  if (typeof value !== "string" || value.length > 64 || !Number.isFinite(Date.parse(value))) throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
}
function strings(values: unknown, label: string, maximum = 1_000) {
  if (!Array.isArray(values) || values.length > maximum || values.some(v => typeof v !== "string" || v.length > 20_000)) throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
}
function oneOf(value: unknown, allowed: readonly string[], label: string) {
  if (typeof value !== "string" || !allowed.includes(value)) throw new AgentGoalPersistenceError(`Invalid Goal ${label}`, 400);
}
function lease(value: { leaseToken?: string; leaseUntil?: string }, label: string) {
  if ((value.leaseToken === undefined) !== (value.leaseUntil === undefined)) throw new AgentGoalPersistenceError(`Incomplete Goal ${label} lease`, 400);
  if (value.leaseToken !== undefined) { goalIdentifier(value.leaseToken, `${label} lease token`); timestamp(value.leaseUntil, `${label} lease deadline`); }
}

/** Legacy aggregate readers add only the newly introduced effect collection. */
export function normalizeGoalState(value: AgentGoalState): AgentGoalState {
  return { ...structuredClone(value), effects: structuredClone(value.effects ?? []) };
}

export function validateGoalState(state: AgentGoalState, previous?: AgentGoalState): void {
  const g = state.goal;
  validateGoalScope("aggregate", g);
  goalIdentifier(g.goalId, "id", 256); goalIdentifier(g.conversationId, "conversation id", 256);
  if (g.sessionId !== undefined) goalIdentifier(g.sessionId, "session id", 256);
  integer(g.version, "version", 1); integer(g.revision, "revision", 1); integer(g.policyVersion, "policy version", 1);
  integer(g.inputSeq, "input sequence"); integer(g.plannedThrough, "planning cursor");
  if(g.plannedThrough>g.inputSeq) throw new AgentGoalPersistenceError("Goal planning cursor exceeds input sequence",400);
  timestamp(g.createdAt, "createdAt"); timestamp(g.updatedAt, "updatedAt");
  oneOf(g.status, ["draft", "active", "reviewing", "waiting_for_user", "pausing", "paused", "blocked", "budget_exhausted", "stopping", "stopped", "completed"], "status");
  oneOf(g.mode, ["simple", "supervised"], "mode");
  if (typeof g.objective !== "string" || !g.objective.trim() || g.objective.length > 20_000 || typeof g.originalInput !== "string" || !g.originalInput.trim() || g.originalInput.length > 20_000) throw new AgentGoalPersistenceError("Invalid Goal objective", 400);
  integer(g.budget.maxProviderCalls, "provider call budget", 3); integer(g.budget.maxTotalTokens, "token budget", 3_000); integer(g.budget.maxWorkers, "worker budget", 1);
  if (g.budget.maxProviderCalls > 1_000 || g.budget.maxTotalTokens > 10_000_000 || g.budget.maxWorkers > 8) throw new AgentGoalPersistenceError("Goal budget exceeds its hard limit", 400);
  if (g.budget.maxEstimatedCostUsd !== undefined) nonnegative(g.budget.maxEstimatedCostUsd, "cost budget");
  if (g.budget.maxDurationMs !== undefined) {
    integer(g.budget.maxDurationMs, "time budget", 1_000);
    if (g.budget.maxDurationMs > 86400_000) throw new AgentGoalPersistenceError("Goal time budget exceeds its hard limit", 400);
  }
  for (const field of ["providerCalls", "totalTokens", "reservedCalls", "reservedTokens"] as const) integer(g.usage[field], `usage ${field}`);
  if(g.usage.unknownCostCalls!==undefined) integer(g.usage.unknownCostCalls,"usage unknown cost calls");
  if(g.usage.costKnown!==undefined && typeof g.usage.costKnown!=="boolean") throw new AgentGoalPersistenceError("Invalid Goal cost known flag",400);
  for (const field of ["estimatedCostUsd", "reservedCostUsd"] as const) nonnegative(g.usage[field], `usage ${field}`);
  if (!Array.isArray(g.criteria) || g.criteria.length > 100 || new Set(g.criteria.map(c => c.id)).size !== g.criteria.length) throw new AgentGoalPersistenceError("Invalid Goal criteria", 400);
  for (const c of g.criteria) { goalIdentifier(c.id, "criterion id", 256); strings(c.evidence, "criterion evidence"); if (typeof c.text !== "string" || !c.text.trim() || c.text.length > 20_000 || typeof c.inferred !== "boolean") throw new AgentGoalPersistenceError("Invalid Goal criterion", 400); oneOf(c.status, ["pending", "passed", "failed"], "criterion status"); }
  if (!Array.isArray(g.proactiveRules) || g.proactiveRules.length > 20) throw new AgentGoalPersistenceError("Invalid Goal event rules", 400);
  for (const rule of g.proactiveRules) if (!isAgentGoalEventRule(rule)) throw new AgentGoalPersistenceError("Invalid Goal event rule", 400);
  const checkpoints = g.businessSourceCheckpoints;
  if (checkpoints !== undefined) {
    if (!Array.isArray(checkpoints) || checkpoints.length > 20 || new Set(checkpoints.map(c => c.ruleId)).size !== checkpoints.length) throw new AgentGoalPersistenceError("Invalid business source checkpoints", 400);
    for (const c of checkpoints) {
      if (!g.proactiveRules.some(r => r.id === c.ruleId && r.eventType === "business.situation.changed")) throw new AgentGoalPersistenceError("Business source rule is missing", 400);
      oneOf(c.status, ["pending", "healthy", "partial", "unavailable"], "business source status");
      integer(c.policyVersion, "source policy version", 1); integer(c.revision, "source revision", 1);
      integer(c.observedObjects, "source observed count"); integer(c.occurrence, "source occurrence");
      if (!/^[a-f0-9]{64}$/.test(c.sourceKey)) throw new AgentGoalPersistenceError("Invalid business source identity", 400);
      timestamp(c.nextCheckAt, "source next check");
      for (const at of [c.checkedAt, c.lastSuccessfulAt]) if (at !== undefined) timestamp(at, "source timestamp");
      lease(c, "business source");
      if (c.members !== undefined && (!Array.isArray(c.members) || c.members.length > 500 || new Set(c.members.map(m => m.key)).size !== c.members.length
        || c.members.some(m => !/^[a-f0-9]{64}$/.test(m.key) || !/^[a-f0-9]{64}$/.test(m.digest)))) throw new AgentGoalPersistenceError("Invalid business source member index", 400);
    }
  }
  if (new Set(g.proactiveRules.map(r => r.id)).size !== g.proactiveRules.length) throw new AgentGoalPersistenceError("Duplicate Goal event rule", 400);
  oneOf(g.proactiveMode, ["off", "observe", "auto"], "event mode");
  if (!state.authority || !state.authority.snapshot || typeof state.authority.snapshot !== "object") throw new AgentGoalPersistenceError("Goal frozen authority is required", 400);
  validateSituationGoalWork(state);
  validateSpecialistDefinitions(g.specialists);
  const specialists = state.authority.specialists ?? [];
  if (!Array.isArray(specialists) || specialists.length !== (g.specialists?.length ?? 0)
    || new Set(specialists.map(s => s.id)).size !== specialists.length) throw new AgentGoalPersistenceError("Goal specialist snapshots do not match registrations", 400);
  for (const definition of g.specialists ?? []) {
    const sealed = specialists.find(item => item.id === definition.id);
    if (!sealed) throw new AgentGoalPersistenceError("Goal specialist publication is missing", 400);
    validateSpecialistCeiling(state.authority.snapshot, definition, sealed.snapshot);
  }
  let bytes = goalJsonBytes(g, LIMITS.goalBytes, "root") + goalJsonBytes(state.authority, LIMITS.authorityBytes, "authority");
  const buckets = ["tickets", "inputs", "assignments", "events", "effects"] as const;
  for (const kind of buckets) {
    const rows = state[kind];
    if (!Array.isArray(rows) || rows.length > LIMITS[kind]) throw new AgentGoalPersistenceError(`Goal ${kind} exceeds its record limit`, 413);
    const ids = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row !== "object") throw new AgentGoalPersistenceError(`Invalid Goal ${kind} record`, 400);
      const id = "seq" in row && kind === "events" ? String(row.seq) : (row as { id: string }).id;
      goalIdentifier(id, `${kind} record id`, 256);
      if (ids.has(id)) throw new AgentGoalPersistenceError(`Duplicate Goal ${kind} record id`, 409);
      ids.add(id); bytes += goalJsonBytes(row, LIMITS.childBytes, `${kind} record`);
    }
  }
  if (bytes > LIMITS.aggregateBytes) throw new AgentGoalPersistenceError("Goal aggregate exceeds its byte limit", 413);
  const assignments = new Set(state.assignments.map(a => a.id));
  const tickets = new Set(state.tickets.map(t => t.id));
  const inputSeqs = new Set<number>(), eventSeqs = new Set<number>(), eventKeys = new Set<string>(), businessKeys = new Set<string>();
  for (const t of state.tickets) {
    if (t.specialistId !== undefined && !g.specialists?.some(s => s.id === t.specialistId)) throw new AgentGoalPersistenceError("Ticket specialist is unregistered", 400);
    integer(t.revision, "ticket revision", 1); strings(t.dependencies, "ticket dependencies", 256); strings(t.evidence, "ticket evidence");
    oneOf(t.status, ["pending", "running", "ready", "failed", "superseded"], "ticket status");
    if (t.dependencies.some(id => !tickets.has(id) || id === t.id)) throw new AgentGoalPersistenceError("Goal ticket dependency is missing or self-referencing", 400);
    if (t.criterionIds) { strings(t.criterionIds, "ticket criteria", 100); if (t.criterionIds.some(id => !g.criteria.some(c => c.id === id))) throw new AgentGoalPersistenceError("Goal ticket criterion is missing", 400); }
    if (t.resources && (!Array.isArray(t.resources) || t.resources.length > 256)) throw new AgentGoalPersistenceError("Goal ticket resources exceed bound", 413);
    if (t.resources) for (const r of t.resources) { goalIdentifier(r.resourceId, "resource id"); goalIdentifier(r.resourceType, "resource type"); oneOf(r.mode, ["read", "write"], "resource mode"); if (r.resourceId === "*") throw new AgentGoalPersistenceError("Goal resources must be enumerated", 400); }
  }
  for (const i of state.inputs) {
    if (i.policyVersion !== undefined) integer(i.policyVersion, "input policy version", 1);
    integer(i.seq, "input sequence", 1); if (inputSeqs.has(i.seq) || i.seq > g.inputSeq) throw new AgentGoalPersistenceError("Invalid Goal input sequence", 400); inputSeqs.add(i.seq);
    oneOf(i.status, ["pending", "delivered", "consumed", "superseded"], "input status"); oneOf(i.source, ["user", "event"], "input source");
    if (i.eventKey) { goalIdentifier(i.eventKey, "event id"); if (eventKeys.has(i.eventKey)) throw new AgentGoalPersistenceError("Duplicate Goal source event", 409); eventKeys.add(i.eventKey); }
    if (i.ticketId && !tickets.has(i.ticketId)) throw new AgentGoalPersistenceError("Goal input ticket is missing", 400);
    if (i.targetTicketIds) { strings(i.targetTicketIds, "input targets", 256); if (i.targetTicketIds.some(id => !tickets.has(id))) throw new AgentGoalPersistenceError("Goal input target ticket is missing", 400); }
    if (i.deliveries && (!Array.isArray(i.deliveries) || i.deliveries.length > 1000)) throw new AgentGoalPersistenceError("Goal input deliveries exceed bound", 413);
    for (const d of i.deliveries ?? []) { if (!assignments.has(d.assignmentId)) throw new AgentGoalPersistenceError("Goal delivery assignment is missing", 400); integer(d.generation, "delivery generation", 1); oneOf(d.status, ["delivered", "consumed"], "delivery status"); }
  }
  for (const a of state.assignments) {
    if(a.executionDeadline!==undefined){
      if(!validExecutionDeadline(a.executionDeadline))throw new AgentGoalPersistenceError("Invalid assignment execution deadline",400);
      const duration=assignmentDuration(g,a);
      if(duration!==undefined&&(!Number.isSafeInteger(duration)||duration<1000||duration>86400_000))throw new AgentGoalPersistenceError("Assignment execution deadline exceeds its original Goal window",400);
      if(a.revision===g.revision&&!sameExecutionDeadline(a.executionDeadline,goalExecutionDeadline(g)))throw new AgentGoalPersistenceError("Assignment deadline differs from its authorized Goal revision",409);
    }
    if (a.specialistId !== undefined && (a.role !== "worker" || !g.specialists?.some(s => s.id === a.specialistId))) throw new AgentGoalPersistenceError("Assignment specialist does not match its ticket", 400);
    if (a.policyVersion !== undefined) integer(a.policyVersion, "assignment policy version", 1);
    integer(a.generation, "assignment generation", 1); integer(a.revision, "assignment revision", 1); integer(a.inputSeq, "assignment input sequence"); integer(a.attempts, "assignment attempts");
    integer(a.reservedCalls, "assignment reserved calls"); integer(a.reservedTokens, "assignment reserved tokens"); nonnegative(a.reservedCostUsd, "assignment reserved cost");
    oneOf(a.role, ["planner", "worker", "reviewer"], "assignment role"); oneOf(a.status, ["pending", "launching", "running", "completed", "failed", "canceled"], "assignment status"); lease(a, "assignment");
    if (a.purpose !== undefined) oneOf(a.purpose, ["plan", "route", "work", "review"], "assignment purpose");
    if (a.usageState !== undefined) oneOf(a.usageState, ["reserved", "settled", "unknown"], "assignment usage state");
    if (a.usage?.costKnown!==undefined && typeof a.usage.costKnown!=="boolean") throw new AgentGoalPersistenceError("Invalid Goal assignment cost known flag",400);
    if (a.usage) { integer(a.usage.providerCalls, "assignment usage calls"); integer(a.usage.totalTokens, "assignment usage tokens"); if (a.usage.estimatedCostUsd !== undefined) nonnegative(a.usage.estimatedCostUsd, "assignment cost"); }
    if (a.inputIds) { strings(a.inputIds, "assignment input ids", 1000); if (a.inputIds.some(id => !state.inputs.some(i => i.id === id))) throw new AgentGoalPersistenceError("Goal assignment input is missing", 400); }
    if (a.ticketId && !tickets.has(a.ticketId)) throw new AgentGoalPersistenceError("Goal assignment ticket is missing", 400);
  }
  for (const e of state.effects) {
    goalIdentifier(e.businessKey, "effect business key"); if (businessKeys.has(e.businessKey)) throw new AgentGoalPersistenceError("Duplicate Goal effect business key", 409); businessKeys.add(e.businessKey);
    integer(e.generation, "effect generation", 1); integer(e.attempts, "effect attempts"); oneOf(e.kind, ["launch", "cancel", "notify"], "effect kind"); oneOf(e.status, ["pending", "running", "completed", "failed"], "effect status"); lease(e, "effect");
    if (e.assignmentId && !assignments.has(e.assignmentId)) throw new AgentGoalPersistenceError("Goal effect assignment is missing", 400);
  }
  for (const e of state.events) { integer(e.seq, "event sequence", 1); if (eventSeqs.has(e.seq)) throw new AgentGoalPersistenceError("Duplicate Goal event sequence", 409); eventSeqs.add(e.seq); timestamp(e.at, "event timestamp"); }
  validateStoredWorkReports(state,previous);
  if (previous) {
    for (const field of [...GOAL_SCOPE_FIELDS, "goalId", "conversationId", "createdAt", "originalInput"] as const) if (g[field] !== previous.goal[field]) throw new AgentGoalPersistenceError(`Goal immutable ${field} changed`, 409);
    if (goalJsonBytes(state.authority, LIMITS.authorityBytes, "authority") !== goalJsonBytes(previous.authority, LIMITS.authorityBytes, "authority") || JSON.stringify(state.authority) !== JSON.stringify(previous.authority)) throw new AgentGoalPersistenceError("Goal frozen authority cannot change", 409);
    if (JSON.stringify(g.specialists) !== JSON.stringify(previous.goal.specialists)) throw new AgentGoalPersistenceError("Goal specialist manifests cannot change after admission", 409);
    if (g.version !== previous.goal.version || g.revision < previous.goal.revision || g.inputSeq < previous.goal.inputSeq || g.policyVersion < previous.goal.policyVersion) throw new AgentGoalPersistenceError("Goal version or revision changed outside its repository", 409);
    if(g.revision===previous.goal.revision&&(["maxProviderCalls","maxTotalTokens","maxWorkers","maxEstimatedCostUsd","maxDurationMs"] as const).some(key=>g.budget[key]!==previous.goal.budget[key]))throw new AgentGoalPersistenceError("Changing a Goal budget requires an explicit revision",409);
    const prior = new Map(previous.assignments.map(a => [a.id, a]));
    for (const a of state.assignments) {
      if (a.generation < (prior.get(a.id)?.generation ?? 1)) throw new AgentGoalPersistenceError("Goal assignment generation regressed", 409);
      if (prior.has(a.id) && a.specialistId !== prior.get(a.id)!.specialistId) throw new AgentGoalPersistenceError("Assignment specialist cannot change", 409);
      if(prior.has(a.id)&&!sameExecutionDeadline(a.executionDeadline,prior.get(a.id)!.executionDeadline))throw new AgentGoalPersistenceError("Assignment execution deadline is immutable",409);
    }
  }
}

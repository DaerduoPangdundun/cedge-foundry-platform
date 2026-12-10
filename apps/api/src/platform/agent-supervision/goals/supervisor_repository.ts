import { AGENT_GOAL_PERSISTENCE_LIMITS as LIMITS } from "#shared/agents";
import { goalChildRecords } from "./supervisor_repository_records.js";
import type { AgentGoal, AgentGoalAssignment, AgentGoalEffect, AgentGoalEvent, AgentGoalInput, AgentGoalScope, AgentGoalTicket, PlatformAgentDraftRecord, AgentWorkReportProtocol } from "#shared/agents";
import type { ModelAuthorityCredentialSnapshot } from "../../identity/credentials/platform_model_authority_credential.js";
import type { PlatformSecretActor } from "#shared/secrets";
import { AgentGoalPersistenceError, GOAL_SCOPE_FIELDS, goalCreateDigest, goalJsonBytes, goalIdentifier, goalScopeTuple, goalTupleKey, normalizeGoalState, validateGoalScope, validateGoalState } from "./supervisor_repository_validation.js";
import type { AgentBusinessSourceCheckpoint } from "./supervisor_business_contracts.js";
import type { SituationGoalBinding, SituationGoalContext, SituationPolicyGrant } from "../situations/situation_work_contracts.js";

export interface AgentGoalState {
  goal: AgentGoal & { businessSourceCheckpoints?: AgentBusinessSourceCheckpoint[] };
  tickets: AgentGoalTicket[];
  inputs: AgentGoalInput[];
  assignments: AgentGoalAssignment[];
  events: AgentGoalEvent[];
  effects: AgentGoalEffect[];
  /** Server-only frozen execution authority; never part of a public view. */
  authority: { snapshot: PlatformAgentDraftRecord; credential?: ModelAuthorityCredentialSnapshot; credentialActor?: PlatformSecretActor; serializeWorkers?: boolean;
    specialists?: Array<{ id: string; snapshot: PlatformAgentDraftRecord }>;
    caseBinding?: SituationGoalBinding; caseContext?: SituationGoalContext; allowedToolNames?: string[];
    responsePreparation?:import("../situations/situation_response_contracts.js").SituationResponsePlan;
    businessVerification?:import("../situations/situation_verification_contracts.js").SituationVerificationPlan;
    impactAnalysis?:import("../situations/situation_impact_contracts.js").SituationImpactPlan;
    situationPolicyGrant?: SituationPolicyGrant;
    reportProtocol?: AgentWorkReportProtocol;
    originalPrincipalCeiling?:ModelAuthorityCredentialSnapshot["principal"] };
}
export interface AgentGoalAdmission { tenantLimit: number; projectLimit: number; modelLimit: number; modelKey: string }
export interface AgentGoalChangeOptions { expectedVersion?: number; admission?: AgentGoalAdmission }
export type AgentGoalListScope = Partial<AgentGoalScope> & Pick<AgentGoalScope, "organizationId" | "spaceId">;
export interface AgentGoalRepository {
  create(namespace: string, state: AgentGoalState, requestId: string): Promise<AgentGoalState>;
  read(namespace: string, scope: AgentGoalScope, goalId: string): Promise<AgentGoalState | null>;
  /** Private lineage resolution for retained Runs whose execution resource is a child Agent. */
  readByIdentity?(namespace:string,scope:Pick<AgentGoalScope,"organizationId"|"spaceId"|"projectId"|"actor">,goalId:string):Promise<AgentGoalState|null>;
  /** Scheduler may enumerate a tenant; public callers must provide their full authorized scope. */
  list(namespace: string, scope: AgentGoalListScope, conversationId?: string): Promise<AgentGoalState[]>;
  /** Admission denial returns undefined without committing any mutation or consuming reservations. */
  change<T>(namespace: string, scope: AgentGoalScope, goalId: string, change: (state: AgentGoalState) => T, options?: AgentGoalChangeOptions): Promise<T>;
}
export const goalScopeMatches = (a: AgentGoalScope, b: AgentGoalScope): boolean => GOAL_SCOPE_FIELDS.every(field => a[field] === b[field]);
export const goalOpen = (goal: AgentGoal): boolean => goal.status !== "completed" && goal.status !== "stopped";
export const activeGoalAssignment = (a: AgentGoalAssignment): boolean => a.status === "launching" || a.status === "running";

export function mutateGoalState<T>(previous: AgentGoalState, change: (state: AgentGoalState) => T, options: AgentGoalChangeOptions = {}): { state: AgentGoalState; result: T } {
  if (options.expectedVersion !== undefined && options.expectedVersion !== previous.goal.version) throw new AgentGoalPersistenceError("Goal version changed", 409);
  const state = normalizeGoalState(previous);
  const result = change(state);
  if (result && typeof (result as { then?: unknown }).then === "function") throw new AgentGoalPersistenceError("Goal repository mutations must be synchronous; execute effects after commit", 400);
  validateGoalState(state, previous);
  if (!options.admission && state.assignments.some(a => activeGoalAssignment(a) && !previous.assignments.some(p => p.id === a.id && activeGoalAssignment(p) && p.modelKey === a.modelKey))) throw new AgentGoalPersistenceError("New active assignments require atomic admission", 409);
  state.goal.version++;
  state.goal.updatedAt = new Date().toISOString();
  return { state, result: structuredClone(result) };
}
export function validateGoalAdmission(admission: AgentGoalAdmission): void {
  goalIdentifier(admission.modelKey, "model admission key", 256);
  for (const value of [admission.tenantLimit, admission.projectLimit, admission.modelLimit]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 1_000) throw new AgentGoalPersistenceError("Invalid Goal admission quota", 400);
  }
}
export function goalAdmissionCounts(state: AgentGoalState, scope: AgentGoalScope, admission: AgentGoalAdmission): { tenant: number; project: number; model: number } {
  const active = state.assignments.filter(activeGoalAssignment);
  return {
    tenant: active.length, project: state.goal.projectId === scope.projectId ? active.length : 0,
    model: active.filter(a => !a.modelKey || a.modelKey === admission.modelKey).length
  };
}
export function goalAdmissionAccepted(counts: { tenant: number; project: number; model: number }, admission: AgentGoalAdmission): boolean {
  return counts.tenant <= admission.tenantLimit && counts.project <= admission.projectLimit && counts.model <= admission.modelLimit;
}

/** A shared serialized aggregate store: independent service instances use the same lock and rollback semantics. */
export function createMemoryAgentGoalRepository(): AgentGoalRepository {
  type History = Map<string, { kind: string; payload: unknown }>;
  const historyFor = (state: AgentGoalState, history: History = new Map(), prior?: AgentGoalState): History => {
    const next = new Map(history), active = new Set(prior ? [...goalChildRecords(prior)].map(r => r.kind + ":" + r.recordId) : []);
    for (const r of goalChildRecords(state)) {
      const key = r.kind + ":" + r.recordId, old = history.get(key);
      if (old && !active.has(key) && JSON.stringify(old.payload) !== JSON.stringify(r.payload)) throw new AgentGoalPersistenceError("Retired Goal record identity cannot be reused for different content", 409);
      next.set(key, { kind: r.kind, payload: structuredClone(r.payload) });
    }
    let bytes = goalJsonBytes(state.goal, LIMITS.goalBytes, "root") + goalJsonBytes(state.authority, LIMITS.authorityBytes, "authority");
    const counts: Record<string, number> = {};
    for (const r of next.values()) { counts[r.kind] = (counts[r.kind] ?? 0) + 1; bytes += goalJsonBytes(r.payload, LIMITS.childBytes, "historical child"); }
    for (const [kind, count] of Object.entries(counts)) if (count > LIMITS[`${kind}s` as "tickets"]) throw new AgentGoalPersistenceError("Goal lifetime record limit exceeded", 413);
    if (bytes > LIMITS.aggregateBytes) throw new AgentGoalPersistenceError("Goal lifetime aggregate byte limit exceeded", 413);
    return next;
  };
  const states = new Map<string, { namespace: string; state: AgentGoalState; history: History }>();
  const requests = new Map<string, { stateKey: string; digest: string }>();
  let tail: Promise<unknown> = Promise.resolve();
  const atomic = <T>(fn: () => T): Promise<T> => { const result = tail.then(fn); tail = result.catch(() => { }); return result; };
  const stateKey = (namespace: string, scope: AgentGoalScope, id: string) => goalTupleKey([...goalScopeTuple(namespace, scope), id]);
  return {
    create: (namespace, input, requestId) => atomic(() => {
      validateGoalScope(namespace, input.goal); goalIdentifier(requestId, "request id", 256);
      const state = normalizeGoalState(input); validateGoalState(state);
      if (state.assignments.some(activeGoalAssignment)) throw new AgentGoalPersistenceError("New Goal cannot contain running assignments", 400);
      const g = state.goal, digest = goalCreateDigest(state);
      const key = goalTupleKey([...goalScopeTuple(namespace, g), g.conversationId, requestId]);
      const prior = requests.get(key);
      if (prior) {
        if (prior.digest !== digest) throw new AgentGoalPersistenceError("Goal idempotency key has different input or configuration", 409);
        return structuredClone(states.get(prior.stateKey)!.state);
      }
      for (const item of states.values()) if (item.namespace === namespace && goalScopeMatches(item.state.goal, g) && item.state.goal.conversationId === g.conversationId && goalOpen(item.state.goal)) throw new AgentGoalPersistenceError("An unfinished goal already exists for this conversation", 409);
      const id = stateKey(namespace, g, g.goalId);
      if ([...states.values()].some(item => item.namespace === namespace && item.state.goal.organizationId === g.organizationId && item.state.goal.spaceId === g.spaceId && item.state.goal.goalId === g.goalId)) throw new AgentGoalPersistenceError("Goal identity already exists", 409);
      states.set(id, { namespace, state, history: historyFor(state) }); requests.set(key, { stateKey: id, digest });
      return structuredClone(state);
    }),
    read: async (namespace, scope, id) => {
      validateGoalScope(namespace, scope); goalIdentifier(id, "id", 256); await tail;
      const value = states.get(stateKey(namespace, scope, id));
      return value ? structuredClone(value.state) : null;
    },
    readByIdentity:async(namespace,scope,id)=>{
      validateGoalScope(namespace,scope,false);goalIdentifier(scope.projectId,"project id");goalIdentifier(scope.actor,"actor");goalIdentifier(id,"id",256);await tail;
      const found=[...states.values()].find(item=>item.namespace===namespace&&item.state.goal.goalId===id&&["organizationId","spaceId","projectId","actor"].every(key=>item.state.goal[key as keyof AgentGoalScope]===scope[key as keyof typeof scope]));
      return found?structuredClone(found.state):null;
    },
    list: async (namespace, scope, conversationId) => {
      validateGoalScope(namespace, scope, false); if (conversationId !== undefined) goalIdentifier(conversationId, "conversation id", 256); await tail;
      return [...states.values()].filter(item => item.namespace === namespace && GOAL_SCOPE_FIELDS.every(field => scope[field] === undefined || item.state.goal[field] === scope[field]) &&
        (conversationId ? item.state.goal.conversationId === conversationId : ["active", "reviewing", "pausing", "stopping"].includes(item.state.goal.status) || item.state.assignments.some(a => activeGoalAssignment(a) || a.usageState === "unknown") || item.state.effects.some(e => ["pending", "running"].includes(e.status))))
        .sort((a, b) => a.state.goal.updatedAt.localeCompare(b.state.goal.updatedAt) || a.state.goal.goalId.localeCompare(b.state.goal.goalId)).slice(0, 100).map(item => structuredClone(item.state));
    },
    change: (namespace, scope, id, fn, options) => atomic(() => {
      validateGoalScope(namespace, scope); goalIdentifier(id, "id", 256);
      const key = stateKey(namespace, scope, id), value = states.get(key);
      if (!value) throw new AgentGoalPersistenceError("Goal not found", 404);
      const changed = mutateGoalState(value.state, fn, options);
      if (options?.admission) {
        const admission = options.admission; validateGoalAdmission(admission);
        for (const a of changed.state.assignments) if (activeGoalAssignment(a) && !a.modelKey) a.modelKey = admission.modelKey;
        const counts = goalAdmissionCounts(changed.state, scope, admission);
        for (const [otherKey, item] of states) {
          if (otherKey === key || item.namespace !== namespace || item.state.goal.organizationId !== scope.organizationId || item.state.goal.spaceId !== scope.spaceId) continue;
          const other = goalAdmissionCounts(item.state, scope, admission); counts.tenant += other.tenant; counts.project += other.project; counts.model += other.model;
        }
        if (!goalAdmissionAccepted(counts, admission)) return undefined as ReturnType<typeof fn>;
        validateGoalState(changed.state);
      }
      states.set(key, { namespace, state: changed.state, history: historyFor(changed.state, value.history, value.state) }); return changed.result;
    })
  };
}

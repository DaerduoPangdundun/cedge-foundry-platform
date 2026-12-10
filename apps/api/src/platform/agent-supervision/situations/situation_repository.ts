import type { AgentGoalScope, AgentSituationControl } from "#shared/agents";
import { GOAL_SCOPE_FIELDS, goalIdentifier, validateGoalScope } from "../goals/supervisor_repository_validation.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import type { AgentSituationRepository, SituationCaseState, SituationEvidenceState, SituationListScope, SituationMonitorState } from "./situation_contracts.js";
import { mutateSituationUnit, situationCreateDigest, situationHash, situationScopeMatches, situationWorkDue, validateSituationMonitor } from "./situation_validation.js";
export type { AgentSituationRepository } from "./situation_contracts.js";
export const situationLimit = (value = 50, maximum = 100) => Math.max(1, Math.min(maximum, Number.isSafeInteger(value) ? value : 50));
export function validateSituationKey(namespace: string, scope: SituationListScope, monitorId?: string) {
  validateGoalScope(namespace, scope, false); if (monitorId !== undefined) goalIdentifier(monitorId, "monitor id", 200);
}
export function situationPage<T extends {updatedAt: string}>(values: T[], identity: (v: T) => string, limit?: number, after?: string, maximum = 100) {
  const cursor = situationPageCursor(after);
  return values.filter(v => !cursor || v.updatedAt > cursor[0] || v.updatedAt === cursor[0] && identity(v) > cursor[1])
    .sort((a,b) => a.updatedAt.localeCompare(b.updatedAt) || identity(a).localeCompare(identity(b))).slice(0, situationLimit(limit,maximum));
}
export function situationPageCursor(after?: string): [string,string] | undefined {
  let cursor: [string, string] | undefined;
  if (after) {
    if (after.length > 2048) throw new PlatformAgentError("Invalid situation cursor",400);
    try { cursor = JSON.parse(Buffer.from(after, "base64url").toString("utf8")); } catch { throw new PlatformAgentError("Invalid situation cursor", 400); }
    if (!Array.isArray(cursor) || cursor.length !== 2 || cursor.some(v => typeof v !== "string") || !Number.isFinite(Date.parse(cursor[0]!))) throw new PlatformAgentError("Invalid situation cursor", 400);
  }
  return cursor;
}
export const situationNextCursor = (at: string, id: string) => Buffer.from(JSON.stringify([at,id]), "utf8").toString("base64url");

/** Same atomic unit as PostgreSQL: source cursor, subject cases and evidence either all commit or all roll back. */
export function createMemoryAgentSituationRepository(): AgentSituationRepository {
  type Entry = {namespace: string; state: SituationMonitorState; cases: Map<string,SituationCaseState>; evidence: SituationEvidenceState[]; controls: AgentSituationControl[]};
  const entries = new Map<string,Entry>(), requests = new Map<string,{id: string; digest: string}>();
  let tail: Promise<unknown> = Promise.resolve();
  const atomic = <T>(fn: () => T): Promise<T> => { const result = tail.then(fn); tail = result.catch(() => {}); return result; };
  const key = (ns: string, scope: SituationListScope, id: string) => situationHash([ns,scope.organizationId,scope.spaceId,id]);
  const entry = (ns: string, scope: AgentGoalScope, id: string) => { const value = entries.get(key(ns,scope,id)); return value && situationScopeMatches(value.state.monitor,scope) ? value : undefined; };
  const matches = (value: Entry, ns: string, scope: SituationListScope) => value.namespace === ns && GOAL_SCOPE_FIELDS.every(k => scope[k] === undefined || scope[k] === value.state.monitor[k]);
  return {
    supportsBusinessResolution:async()=>true,
    create: (ns,state,requestId) => atomic(() => {
      validateGoalScope(ns,state.monitor); goalIdentifier(requestId,"monitor request",200); validateSituationMonitor(state);
      if (state.monitor.caseCount !== 0) throw new PlatformAgentError("New monitor cannot contain case history",400);
      const requestKey = situationHash([ns,...GOAL_SCOPE_FIELDS.map(k => state.monitor[k]),requestId]), digest = situationCreateDigest(state);
      const previous = requests.get(requestKey);
      if (previous) {
        if (previous.digest !== digest) throw new PlatformAgentError("Monitor request has different configuration",409);
        return structuredClone(entries.get(previous.id)!.state);
      }
      const id = key(ns,state.monitor,state.monitor.monitorId);
      if (entries.has(id)) throw new PlatformAgentError("Monitor identity already exists",409);
      entries.set(id,{namespace:ns,state:structuredClone(state),cases:new Map(),evidence:[],controls:[]}); requests.set(requestKey,{id,digest}); return structuredClone(state);
    }),
    read: async (ns,scope,id) => { validateGoalScope(ns,scope); validateSituationKey(ns,scope,id); await tail; return structuredClone(entry(ns,scope,id)?.state ?? null); },
    list: async (ns,scope,options = {}) => {
      validateSituationKey(ns,scope); await tail;
      const found = [...entries.values()].filter(v => matches(v,ns,scope) && (!options.dueAt || v.state.monitor.status === "active"
        && v.state.monitor.nextCheckAt <= options.dueAt && (!v.state.cursor.leaseUntil || v.state.cursor.leaseUntil <= options.dueAt)));
      return structuredClone(situationPage(found.map(v => v.state.monitor),m => m.monitorId,options.limit,options.after,101).map(m => entries.get(key(ns,scope,m.monitorId))!.state));
    },
    readCase: async (ns,scope,id,caseId) => { validateGoalScope(ns,scope); validateSituationKey(ns,scope,id); await tail; return structuredClone(entry(ns,scope,id)?.cases.get(caseId) ?? null); },
    listCases: async (ns,scope,id,options = {}) => { validateGoalScope(ns,scope); validateSituationKey(ns,scope,id); await tail;
      return structuredClone(situationPage([...(entry(ns,scope,id)?.cases.values() ?? [])],c => c.caseId,options.limit,options.after,101)); },
    workingCases: async (ns,scope,limit,dueAt) => { validateSituationKey(ns,scope); await tail;
      return structuredClone([...entries.values()].filter(v => matches(v,ns,scope)).flatMap(v => [...v.cases.values()].filter(c=>situationWorkDue(c,dueAt)))
        .sort((a,b) => a.updatedAt.localeCompare(b.updatedAt) || a.caseId.localeCompare(b.caseId)).slice(0,situationLimit(limit))); },
    evidence: async (ns,scope,id,caseId,after = 0,limit) => { validateGoalScope(ns,scope); validateSituationKey(ns,scope,id); await tail;
      return structuredClone((entry(ns,scope,id)?.evidence ?? []).filter(e => e.caseId === caseId && e.seq > after).slice(0,situationLimit(limit))); },
    controls: async (ns,scope,id,caseId,after = 0,limit) => { validateGoalScope(ns,scope); validateSituationKey(ns,scope,id); await tail;
      return structuredClone((entry(ns,scope,id)?.controls ?? []).filter(c => c.caseId === caseId && c.revision > after).slice(0,situationLimit(limit))); },
    change: (ns,scope,id,caseIds,fn,options) => atomic(() => {
      validateGoalScope(ns,scope); validateSituationKey(ns,scope,id);
      const current = entry(ns,scope,id); if (!current) throw new PlatformAgentError("Monitor not found",404);
      const selected = new Map(caseIds.flatMap(id => current.cases.has(id) ? [[id,current.cases.get(id)!] as const] : []));
      const changed = mutateSituationUnit(current.state,selected,caseIds,fn,options);
      current.state = changed.unit.state;
      for (const c of changed.changed) current.cases.set(c.caseId,c);
      current.evidence.push(...changed.unit.evidence);
      current.controls.push(...changed.unit.controls);
      return changed.result;
    })
  };
}

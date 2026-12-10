import { isDeepStrictEqual } from "node:util";
import {validateSituationResponse} from "./situation_response_validation.js";
import {responseNeedsReconcile} from "./situation_response_state.js";
import {validateSituationVerification} from "./situation_verification_validation.js";
import type { AgentGoalScope } from "#shared/agents";
import { isAgentGoalEventRule } from "#shared/agents";
import { GOAL_SCOPE_FIELDS, goalIdentifier, goalJsonBytes, validateGoalScope } from "../goals/supervisor_repository_validation.js";
import { agentPublicationDigest, agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { validateSpecialistCeiling, validateSpecialistDefinitions } from "../goals/supervisor_specialists.js";
import { validateGoalBudget } from "../goals/supervisor_budget.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import type { SituationCaseState, SituationMonitorState, SituationUnit } from "./situation_contracts.js";
import { validateSituationCaseWork } from "./situation_work_validation.js";
import { validateSituationPolicy } from "./situation_policy.js";
import { situationCaseId } from "./situation_identity.js";
export { situationCaseId, situationHash } from "./situation_identity.js";

export const situationScopeMatches = (a: AgentGoalScope, b: AgentGoalScope) => GOAL_SCOPE_FIELDS.every(key => a[key] === b[key]);
export const situationWorking = (value: SituationCaseState) => responseNeedsReconcile(value.response)||[value.investigation,value.assessment,value.verification].some(work=>work&&["pending", "active", "canceling"].includes(work.state));
export const situationWorkDue = (value:SituationCaseState,dueAt?:string) => [value.investigation,value.assessment,value.verification].some(work=>work&&["pending","active","canceling"].includes(work.state)
  &&(!dueAt||(!work.nextAttemptAt||work.nextAttemptAt<=dueAt)&&(!work.leaseUntil||work.leaseUntil<=dueAt)))
  ||responseNeedsReconcile(value.response)&&(!dueAt||(!value.response!.nextAttemptAt||value.response!.nextAttemptAt<=dueAt)&&(!value.response!.leaseUntil||value.response!.leaseUntil<=dueAt));
const fail = (message: string, status = 400): never => { throw new PlatformAgentError(message, status); };
const integer = (value: number, min: number, max: number, label: string) => { if (!Number.isSafeInteger(value) || value < min || value > max) fail(`Invalid situation ${label}`); };
const time = (value: string, label: string) => { if (typeof value !== "string" || value.length > 64 || !Number.isFinite(Date.parse(value))) fail(`Invalid situation ${label}`); };
const hash = (value: string) => { if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) fail("Invalid situation evidence digest"); };
const lease = (value: {leaseToken?: string; leaseUntil?: string}) => {
  if ((value.leaseToken === undefined) !== (value.leaseUntil === undefined)) fail("Incomplete situation lease");
  if (value.leaseToken !== undefined) { goalIdentifier(value.leaseToken, "situation lease"); time(value.leaseUntil!, "lease deadline"); }
};

export function situationCreateDigest(state: SituationMonitorState): string {
  const { monitor: m } = state;
  return agentPublicationDigest({ name: m.name, objective: m.objective, source: m.source, investigationBudget: m.investigationBudget,
    investigationCriteria: m.investigationCriteria, specialists: m.specialists, maxCases: m.maxCases, maxEvidencePerCase: m.maxEvidencePerCase,
    director: agentPublicationPin(state.authority.snapshot) });
}

export function validateSituationMonitor(state: SituationMonitorState, previous?: SituationMonitorState, renewCredential = false, policyChange = false): void {
  const m = state.monitor;
  validateGoalScope("situation", m); goalIdentifier(m.monitorId, "monitor id", 200);
  if (!m.name?.trim() || m.name.length > 200 || !m.objective?.trim() || m.objective.length > 20_000) fail("Invalid monitor name or objective");
  if (!["active", "paused", "stopped"].includes(m.status) || !["pending", "complete", "partial", "unavailable"].includes(m.coverage)) fail("Invalid monitor state");
  integer(m.version, 1, Number.MAX_SAFE_INTEGER, "version"); integer(m.revision, 1, Number.MAX_SAFE_INTEGER, "revision");
  integer(m.maxCases, 1, 100_000, "case limit"); integer(m.caseCount, 0, m.maxCases, "case count"); integer(m.maxEvidencePerCase, 10, 100_000, "evidence limit");
  for (const at of [m.createdAt, m.updatedAt, m.nextCheckAt, m.checkedAt].filter((v): v is string => v !== undefined)) time(at, "timestamp");
  if (!isAgentGoalEventRule({ id: "source", eventType: "business.situation.changed", effect: "context", enabled: true, source: m.source })) fail("Invalid monitor source");
  validateGoalBudget(m.investigationBudget); validateSpecialistDefinitions(m.specialists);
  validateSituationPolicy(state);
  if (!Array.isArray(m.investigationCriteria) || m.investigationCriteria.length < 1 || m.investigationCriteria.length > 16
    || m.investigationCriteria.some(v => typeof v !== "string" || !v.trim() || v.length > 2000)) fail("Invalid investigation criteria");
  const a = state.authority, root = a.snapshot, credential = a.credential;
  if (!root || root.agentId !== m.agentId || root.projectId !== m.projectId || root.resourceId !== m.resourceId || root.resourceType !== "runtime-agent"
    || root.projectBinding?.projectId !== m.projectId || root.projectBinding.resourceId !== m.resourceId || root.projectBinding.resourceType !== "runtime-agent") fail("Monitor publication escaped its scope");
  agentPublicationPin(root);
  if (!credential || credential.reference.actor !== m.actor || credential.reference.organizationId !== m.organizationId || credential.reference.spaceId !== m.spaceId || credential.principal.id !== m.actor) return fail("Monitor requires its original scoped credential", 403);
  if(a.originalPrincipalCeiling&&(a.originalPrincipalCeiling.id!==m.actor||!isDeepStrictEqual(intersectPlatformPrincipal(credential.principal,credential.principal),intersectPlatformPrincipal(credential.principal,a.originalPrincipalCeiling))))fail("Monitor credential exceeds its original principal ceiling",403);
  const specialists = a.specialists ?? [];
  if (specialists.length !== m.specialists.length || new Set(specialists.map(s => s.id)).size !== specialists.length) fail("Monitor specialist snapshots differ from registrations");
  for (const definition of m.specialists) {
    const child = specialists.find(s => s.id === definition.id); if (!child) return fail("Monitor specialist snapshot missing");
    validateSpecialistCeiling(root, definition, child.snapshot);
  }
  lease(state.cursor); integer(state.cursor.pages, 0, 1000, "scan pages");
  if (!Array.isArray(state.cursor.visited) || state.cursor.visited.length > 1000 || new Set(state.cursor.visited).size !== state.cursor.visited.length) fail("Invalid monitor cursor history");
  state.cursor.visited.forEach(hash);
  if (state.cursor.next !== undefined && (!state.cursor.next || state.cursor.next.length > 8192)) fail("Invalid source cursor");
  goalJsonBytes(m, 1_048_576, "monitor"); goalJsonBytes(state.cursor, 131_072, "monitor cursor"); goalJsonBytes(a, 4_194_304, "monitor authority");
  if (previous) {
    const before = previous.monitor;
    if (!situationScopeMatches(m, before) || m.monitorId !== before.monitorId || m.createdAt !== before.createdAt || m.version !== before.version
      || m.revision < before.revision || m.revision > before.revision+1 || before.status === "stopped" && m.status !== "stopped"
      || m.status !== before.status && m.revision === before.revision || situationCreateDigest(state) !== situationCreateDigest(previous)) fail("Immutable monitor configuration or stopped mandate changed", 409);
    const expectedAuthority={...previous.authority,...(renewCredential?{credential:a.credential}:{}),...(policyChange?{situationPolicyGrant:a.situationPolicyGrant}:{})};
    if(!isDeepStrictEqual({...a,situationPolicyGrant:a.situationPolicyGrant},{...expectedAuthority,situationPolicyGrant:expectedAuthority.situationPolicyGrant}))fail("Monitor authority cannot change",409);
    if(renewCredential&&(m.revision<=before.revision||!isDeepStrictEqual(credential.principal,intersectPlatformPrincipal(credential.principal,previous.authority.credential!.principal))))fail("Credential renewal cannot expand monitor authority",403);
    if(policyChange?(m.revision!==before.revision+1||m.policy?.version!==(before.policy?.version??0)+1):!isDeepStrictEqual(m.policy,before.policy))fail("Policy changes require an explicit versioned control",409);
    if(before.policyUsage&&m.policyUsage?.hour===before.policyUsage.hour&&(m.policyUsage.assessments<before.policyUsage.assessments||m.policyUsage.investigations<before.policyUsage.investigations))fail("Policy usage cannot be released or reset within its hour",409);
    if(before.policyUsage&&(!m.policyUsage||m.policyUsage.hour<before.policyUsage.hour))fail("Policy usage cannot be removed or move backwards",409);
  }
}

export function validateSituationCase(c: SituationCaseState, state: SituationMonitorState, previous?: SituationCaseState): void {
  const m = state.monitor;
  if (!situationScopeMatches(c, m) || c.monitorId !== m.monitorId || c.caseId !== situationCaseId(m.monitorId, c.subject)) fail("Case escaped its monitor scope");
  goalIdentifier(c.subject.objectTypeId, "case object type"); goalIdentifier(c.subject.objectId, "case object id"); hash(c.digest);
  integer(c.version, 1, Number.MAX_SAFE_INTEGER, "case version"); integer(c.revision, 1, Number.MAX_SAFE_INTEGER, "case revision"); integer(c.lastEvidenceSeq, 1, m.maxEvidencePerCase, "evidence sequence");
  for (const at of [c.createdAt, c.updatedAt, c.lastObservedAt]) time(at, "case timestamp");
  if (!["observed", "assessing", "needs_human", "stopping", "stopped", "dismissed", "resolved"].includes(c.status)) fail("Invalid case state");
  if(c.status==="resolved"&&!c.resolution)fail("Case resolution requires an independently verified business outcome",409);
  for(const i of [c.investigation,c.assessment,c.verification])if(i){
    goalIdentifier(i.id, "investigation id", 200); goalIdentifier(i.clientRequestId, "investigation request", 200); hash(i.requestDigest);
    integer(i.evidenceSeq, 1, c.lastEvidenceSeq, "investigation evidence"); integer(i.attempts, 0, Number.MAX_SAFE_INTEGER, "investigation attempts"); lease(i); time(i.requestedAt, "investigation request time");
    if (!["pending", "active", "ended", "failed", "canceling"].includes(i.state) || typeof i.question !== "string" || i.question.length > 4000) fail("Invalid case investigation");
  }
  validateSituationCaseWork(c,state,previous);
  validateSituationResponse(c,state,previous);
  validateSituationVerification(c,state,previous);
  if (previous && (c.version !== previous.version || c.revision < previous.revision || c.lastEvidenceSeq < previous.lastEvidenceSeq
    || c.revision > previous.revision+1 || c.createdAt !== previous.createdAt || !isDeepStrictEqual(c.subject, previous.subject)
    || c.digest !== previous.digest && c.lastEvidenceSeq === previous.lastEvidenceSeq
    || ["stopped","dismissed"].includes(previous.status) && c.status !== previous.status && c.revision === previous.revision)) fail("Case identity, evidence or stopped mandate changed", 409);
  goalJsonBytes(c, 262_144, "situation case");
}

export function mutateSituationUnit<T>(previous: SituationMonitorState, stored: Map<string, SituationCaseState>, ids: string[], fn: (unit: SituationUnit) => T,
  options: {expectedVersion?: number; renewCredential?: boolean; policyChange?:boolean} = {}) {
  if (ids.length > 100 || new Set(ids).size !== ids.length || ids.some(id => !/^[a-f0-9]{64}$/.test(id))) fail("Invalid bounded case mutation");
  if (options.expectedVersion !== undefined && previous.monitor.version !== options.expectedVersion) fail("Monitor version changed", 409);
  const unit: SituationUnit = { state: structuredClone(previous), cases: structuredClone(stored), evidence: [], controls: [] };
  const result = fn(unit);
  if (result && typeof (result as {then?:unknown}).then === "function") fail("Situation mutations must be synchronous");
  if (unit.evidence.length > 100 || unit.controls.length > 100) fail("Situation journal batch exceeds its bound",413);
  for (const key of stored.keys()) if (!unit.cases.has(key)) fail("Case history cannot be deleted");
  if ([...unit.cases.keys()].some(key => !ids.includes(key))) fail("Mutation crossed its declared case identities");
  const added = [...unit.cases.keys()].filter(key => !stored.has(key)).length;
  unit.state.monitor.caseCount = previous.monitor.caseCount + added;
  validateSituationMonitor(unit.state, previous, options.renewCredential,options.policyChange);
  const monitorControls = unit.controls.filter(c => !c.caseId);
  if (unit.state.monitor.revision - previous.monitor.revision !== monitorControls.length) fail("Monitor control and revision must commit together");
  const changed: SituationCaseState[] = [];
  const now = new Date(Math.max(Date.now(), Date.parse(previous.monitor.updatedAt) + 1)).toISOString();
  for (const [id, c] of unit.cases) {
    validateSituationCase(c, unit.state, stored.get(id));
    const evidence = unit.evidence.filter(e => e.caseId === id);
    const priorSeq = stored.get(id)?.lastEvidenceSeq ?? 0;
    const controls = unit.controls.filter(control => control.caseId === id);
    if (c.revision - (stored.get(id)?.revision ?? 1) !== controls.length
      || controls.some((control,n) => control.revision !== (stored.get(id)?.revision ?? 1)+n+1)) fail("Case control and revision must commit together");
    if (c.lastEvidenceSeq - priorSeq !== evidence.length || evidence.some((e,n) => e.seq !== priorSeq+n+1 || e.id !== `${id}:${e.seq}`
      || e.monitorId !== c.monitorId || e.applicationId !== unit.state.monitor.source.applicationId || e.applicationVersion !== unit.state.monitor.source.applicationVersion
      || e.objectSetId !== unit.state.monitor.source.objectSetId || !["first_observed", "changed"].includes(e.change))) fail("Case evidence and checkpoint must commit together");
    for (const e of evidence) { hash(e.digest); time(e.observedAt, "observation time"); }
    if (evidence.length && evidence.at(-1)!.digest !== c.digest) fail("Case digest differs from its evidence");
    if (!isDeepStrictEqual(c, stored.get(id))) { c.version = stored.has(id) ? c.version + 1 : 1; c.updatedAt = now; changed.push(c); }
  }
  if (unit.evidence.some(e => !unit.cases.has(e.caseId))) fail("Evidence has no owned case");
  for (const [index,c] of monitorControls.entries()) if (c.revision !== previous.monitor.revision+index+1) fail("Monitor controls are out of order");
  for (const c of unit.controls) {
    if (c.monitorId !== unit.state.monitor.monitorId || c.actor !== unit.state.monitor.actor || c.caseId && !unit.cases.has(c.caseId)
      || c.id !== `${c.caseId ?? c.monitorId}:control:${c.revision}` || !["pause","resume","stop","reauthorize","dismiss","reopen","investigate","policy","assess","assessed","respond","response_preparing","response_prepared","response_stopped","response_attention","verify","verified","verification_attention","verification_recheck"].includes(c.command)
      || c.reason !== undefined && (typeof c.reason !== "string" || c.reason.length > 4000)) fail("Control event escaped its authorized scope");
    time(c.at,"control timestamp");
    if(c.command==="investigate"||c.command==="respond"){
      const i=c.caseId?unit.cases.get(c.caseId)?.investigation:undefined;
      if(!i?.grant||!c.work||c.work.investigationId!==i.id||c.work.goalId!==i.goalId||c.work.evidenceSeq!==i.evidenceSeq
        ||c.work.clientRequestId!==i.clientRequestId||c.work.mandateId!==i.mandate?.id)fail("Investigation control requires its exact explicit mandate");
    } else if(c.work)fail("Only an investigation command can admit work");
    if(c.command==="respond"||c.command.startsWith("response_")){
      const r=c.caseId?unit.cases.get(c.caseId)?.response:undefined;
      if(!r||!c.response||c.response.id!==r.id||c.response.clientRequestId!==r.clientRequestId||c.response.requestDigest!==r.requestDigest
        ||c.response.goalId!==r.goalId||c.response.state!==r.state||c.response.actionTypeId!==r.action.actionTypeId||c.response.proposalId!==r.proposalId
        ||c.command!=="respond"&&c.origin!=="response_workflow")fail("Response control lacks its exact immutable mandate");
    }else if(c.response)fail("Response metadata belongs only to its workflow controls");
    if(["verify","verified","verification_attention","verification_recheck"].includes(c.command)){
      const v=c.caseId?unit.cases.get(c.caseId)?.verification:undefined;
      if(!v||!c.verification||c.origin!=="response_workflow"||c.verification.id!==v.id||c.verification.responseId!==v.responseId
        ||c.verification.goalId!==v.goalId||c.verification.cycle!==v.cycle||c.verification.disposition!==v.disposition)fail("Verification control lacks its exact independent work order");
    }else if(c.verification)fail("Verification metadata belongs only to its workflow controls");
    if(c.command==="policy"&&(c.caseId||!options.policyChange||c.policyVersion!==unit.state.monitor.policy?.version))fail("Policy control lacks its versioned grant");
    if(c.command==="assess"||c.command==="assessed"){
      const a=c.caseId?unit.cases.get(c.caseId)?.assessment:undefined;
      if(!a||!c.assessment||c.origin!=="policy"||c.assessment.assessmentId!==a.id||c.assessment.goalId!==a.goalId
        ||c.assessment.evidenceSeq!==a.evidenceSeq||c.assessment.policyVersion!==a.policyVersion)fail("Assessment control lacks its exact policy work identity");
    }
  }
  unit.state.monitor.version++; unit.state.monitor.updatedAt = now;
  return { unit, changed, result: structuredClone(result) };
}

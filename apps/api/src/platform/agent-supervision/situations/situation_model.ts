import { randomUUID } from "node:crypto";
import {responseBlocksNewWork,cancelSituationResponse} from "./situation_response_state.js";
import type { AgentGoalScope, AgentSituationMonitorCreate } from "#shared/agents";
import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { BusinessSourceSnapshot } from "../goals/supervisor_business_sources.js";
import { validateGoalBudget } from "../goals/supervisor_budget.js";
import { goalIdentifier } from "../goals/supervisor_repository_validation.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import type { SituationMonitorState, SituationUnit } from "./situation_contracts.js";
import { situationCaseId, situationHash, validateSituationMonitor } from "./situation_validation.js";
import type { SituationInvestigationGrant, SituationInvestigationBasis } from "./situation_work_contracts.js";
import { requestSituationAssessment } from "./situation_assessment_model.js";
import { situationPolicyMandateId, situationInvestigationRequestDigest } from "./situation_identity.js";
import { situationInvestigationGoalId, situationMandateId } from "./situation_identity.js";

export function createSituationMonitor(scope: AgentGoalScope, input: AgentSituationMonitorCreate, authority: AgentGoalState["authority"], now = new Date()): SituationMonitorState {
  const state: SituationMonitorState = { monitor: { ...scope, monitorId: randomUUID(), name: input.name.trim(), objective: input.objective.trim(),
    source: structuredClone(input.source), status: "active", revision: 1, version: 1, createdAt: now.toISOString(), updatedAt: now.toISOString(), nextCheckAt: now.toISOString(),
    coverage: "pending", caseCount: 0, maxCases: input.maxCases ?? 10_000, maxEvidencePerCase: input.maxEvidencePerCase ?? 1000,
    investigationBudget: validateGoalBudget(input.investigationBudget), investigationCriteria: input.investigationCriteria ?? ["Explain current authorized source facts, affected business objects, uncertainties and governed response options with evidence"],
    specialists: structuredClone(input.specialists ?? []) }, authority: structuredClone({...authority,
      ...(authority.credential?{originalPrincipalCeiling:authority.originalPrincipalCeiling??authority.credential.principal}:{})}), cursor: { visited: [], pages: 0 } };
  validateSituationMonitor(state); return state;
}
export interface SituationSourceClaim { monitorId: string; revision: number; token: string; cursor?: string }
export function claimSituationSource(state: SituationMonitorState, now = new Date()): SituationSourceClaim | undefined {
  const m = state.monitor, c = state.cursor;
  if (m.status !== "active" || Date.parse(m.nextCheckAt) > now.getTime() || c.leaseUntil && Date.parse(c.leaseUntil) > now.getTime()) return;
  c.leaseToken = randomUUID(); c.leaseUntil = new Date(now.getTime()+45_000).toISOString();
  return { monitorId: m.monitorId, revision: m.revision, token: c.leaseToken, ...(c.next ? { cursor: c.next } : {}) };
}
export function situationClaimValid(state: SituationMonitorState, claim: SituationSourceClaim, now: Date) {
  return state.monitor.status === "active" && state.monitor.monitorId === claim.monitorId && state.monitor.revision === claim.revision
    && state.cursor.leaseToken === claim.token && Date.parse(state.cursor.leaseUntil ?? "") > now.getTime();
}
export function finishSituationSource(unit: SituationUnit, claim: SituationSourceClaim, snapshot: BusinessSourceSnapshot | undefined, now = new Date(), capacity = false): boolean {
  const { state } = unit, m = state.monitor, cursor = state.cursor;
  if (!situationClaimValid(state,claim,now)) return false;
  m.checkedAt = now.toISOString(); m.nextCheckAt = new Date(now.getTime()+(m.source.intervalMs ?? 60_000)).toISOString();
  delete cursor.leaseToken; delete cursor.leaseUntil;
  if (!snapshot || snapshot.coverage === "unavailable") {
    m.coverage = "unavailable"; m.attention = capacity ? "capacity" : "source_unavailable";
    delete cursor.next; delete cursor.membershipVersion; cursor.pages = 0; cursor.visited = []; return true;
  }
  if (snapshot.operationalRole !== "risk" && snapshot.operationalRole !== "event") throw new PlatformAgentError("Monitor source must be a declared risk or event binding",400);
  for (const member of snapshot.members) {
    const subject = { objectTypeId: member.objectTypeId, objectId: member.objectId }, id = situationCaseId(m.monitorId,subject), previous = unit.cases.get(id);
    if (previous?.digest === member.digest) continue;
    const c = previous ?? { ...Object.fromEntries(["organizationId","spaceId","projectId","resourceId","agentId","actor"].map(k => [k,m[k as keyof AgentGoalScope]])) as unknown as AgentGoalScope,
      monitorId: m.monitorId, caseId: id, subject, status: "observed" as const, revision: 1, version: 1, createdAt: now.toISOString(), updatedAt: now.toISOString(),
      lastObservedAt: now.toISOString(), lastEvidenceSeq: 0, digest: member.digest };
    c.lastEvidenceSeq++; c.digest = member.digest; c.lastObservedAt = now.toISOString();
    if (c.status === "resolved") c.status = "observed";
    if (c.investigation) c.investigation.stale = c.investigation.evidenceSeq !== c.lastEvidenceSeq;
    if (c.assessment) c.assessment.stale = c.assessment.evidenceSeq !== c.lastEvidenceSeq;
    if (c.verification) c.verification.stale = c.verification.evidenceSeq !== c.lastEvidenceSeq;
    unit.cases.set(id,c);
    unit.evidence.push({ id: `${id}:${c.lastEvidenceSeq}`, monitorId: m.monitorId, caseId: id, seq: c.lastEvidenceSeq, observedAt: now.toISOString(),
      change: previous ? "changed" : "first_observed", applicationId: m.source.applicationId, applicationVersion: m.source.applicationVersion,
      objectSetId: m.source.objectSetId, digest: member.digest, ...(snapshot.membershipVersion ? {membershipVersion:snapshot.membershipVersion} : {}) });
  }
  m.coverage = snapshot.coverage; delete m.attention;
  const reset = () => { delete cursor.next; delete cursor.membershipVersion; cursor.pages = 0; cursor.visited = []; };
  if (cursor.membershipVersion && cursor.membershipVersion !== snapshot.membershipVersion) {
    reset(); m.coverage = "partial"; m.attention = "membership_changed"; m.nextCheckAt = new Date(now.getTime()+1000).toISOString();
  } else if (snapshot.nextCursor) {
    const key = situationHash(snapshot.nextCursor);
    if (cursor.visited.includes(key) || cursor.pages >= 999) { reset(); m.coverage = "partial"; m.attention = "paging_unavailable"; }
    else { cursor.next = snapshot.nextCursor; cursor.membershipVersion = snapshot.membershipVersion; cursor.visited.push(key); cursor.pages++;
      m.coverage = "partial"; m.nextCheckAt = new Date(now.getTime()+1000).toISOString(); }
  } else { reset(); if (snapshot.hasMore) { m.coverage = "partial"; m.attention = "paging_unavailable"; } }
  for(const c of unit.cases.values())requestSituationAssessment(unit,c.caseId,c.lastEvidenceSeq===1?"first_observed":"changed",now);
  return true;
}

export function controlSituationMonitor(unit: SituationUnit, command: "pause"|"resume"|"stop"|"reauthorize", expectedRevision: number, reason: string, now = new Date()) {
  const m = unit.state.monitor;
  if (m.revision !== expectedRevision || m.status === "stopped" || command === "resume" && m.status !== "paused") throw new PlatformAgentError("Monitor control is stale or unavailable",409);
  m.revision++;
  if (command !== "reauthorize") m.status = command === "pause" ? "paused" : command === "resume" ? "active" : "stopped";
  delete unit.state.cursor.leaseToken; delete unit.state.cursor.leaseUntil;
  if (command === "resume" || command === "reauthorize") m.nextCheckAt = now.toISOString();
  unit.controls.push({ id: `${m.monitorId}:control:${m.revision}`, monitorId:m.monitorId, revision:m.revision, actor:m.actor, at:now.toISOString(),command,...(reason?{reason}: {}) });
}

export function requestSituationInvestigation(unit: SituationUnit, caseId: string, request: {requestId:string; expectedRevision:number; question?:string; grant:SituationInvestigationGrant; basis?:SituationInvestigationBasis}, now = new Date()) {
  const c = unit.cases.get(caseId), m = unit.state.monitor;
  goalIdentifier(request.requestId,"investigation request",200);
  const question = request.question?.trim() ?? "", digest = situationInvestigationRequestDigest(question,request.basis,request.grant.responsePreparation,request.grant.impactAnalysis);
  if (question.length > 4000) throw new PlatformAgentError("Investigation question exceeds its bound",400);
  if(!request.basis&&m.objective.length+(question?question.length+2:0)>20000)throw new PlatformAgentError("Combined investigation objective exceeds its bound",400);
  if (c?.investigation?.clientRequestId === request.requestId) {
    if (c.investigation.requestDigest !== digest) throw new PlatformAgentError("Investigation request identity has different input",409);
    return;
  }
  if (!c || c.revision !== request.expectedRevision || m.status !== "active" || ["stopping","stopped","dismissed"].includes(c.status)
    || c.investigation && ["pending","active","canceling"].includes(c.investigation.state)
    || c.assessment && ["pending","active","canceling"].includes(c.assessment.state)
    || c.verification && ["pending","active","canceling"].includes(c.verification.state)
    || responseBlocksNewWork(c.response)) throw new PlatformAgentError("Case is not available for a new investigation",409);
  c.revision++; c.status = "assessing";
  const id=situationHash([caseId,request.requestId]),mandateId=request.basis?situationPolicyMandateId(caseId,request.basis.assessmentId,request.basis.policyVersion,request.basis.ruleId):situationMandateId(caseId,request.requestId),goalId=situationInvestigationGoalId(m.monitorId,caseId,id);
  c.investigation = { id, clientRequestId:request.requestId, state:"pending", requestedAt:now.toISOString(),goalId,
    evidenceSeq:c.lastEvidenceSeq,evidenceDigest:c.digest,observedAt:c.lastObservedAt,grant:structuredClone(request.grant),
    mandate:{id:mandateId,kind:request.basis?"policy":"explicit",mode:"read_only",...(request.basis??{})},question,requestDigest:digest,attempts:0 };
  unit.controls.push({ id:`${caseId}:control:${c.revision}`, monitorId:m.monitorId, caseId, revision:c.revision, at:now.toISOString(), actor:m.actor, command:"investigate",
    ...(request.basis?{origin:"policy" as const,policyVersion:request.basis.policyVersion}:{}),work:{investigationId:id,goalId,evidenceSeq:c.lastEvidenceSeq,clientRequestId:request.requestId,mandateId} });
}

export function controlSituationCase(unit: SituationUnit, caseId: string, command: "stop"|"dismiss"|"reopen", expectedRevision: number, reason: string, now = new Date()) {
  const c = unit.cases.get(caseId), m = unit.state.monitor;
  if (!c || c.revision !== expectedRevision || !reason.trim() || reason.length > 2000) throw new PlatformAgentError("Case control is stale or missing a bounded reason",409);
  if (command === "reopen") {
    if (m.status !== "active" || !["stopped","dismissed"].includes(c.status) || responseBlocksNewWork(c.response) || [c.investigation,c.assessment,c.verification].some(w=>w&&["pending","active","canceling"].includes(w.state))) throw new PlatformAgentError("Case cannot be reopened",409);
    c.status = "observed"; delete c.pendingFinalStatus;
  } else {
    cancelSituationResponse(c.response);
    const final = command === "dismiss" ? "dismissed" : "stopped";
    const works=[c.investigation,c.assessment,c.verification].filter(w=>w&&["pending","active","canceling"].includes(w.state));
    if(works.some(w=>w!.goalId||w!.attempts>0)){c.status="stopping";c.pendingFinalStatus=final;for(const work of works)work!.state="canceling";}
    else{c.status=final;for(const work of works)work!.state="ended";delete c.pendingFinalStatus;}
    for(const work of [c.investigation,c.assessment,c.verification])if(work){delete work.leaseToken;delete work.leaseUntil;delete work.nextAttemptAt;}
  }
  c.revision++;
  unit.controls.push({ id:`${caseId}:control:${c.revision}`,monitorId:m.monitorId,caseId,revision:c.revision,at:now.toISOString(),actor:m.actor,command,reason:reason.trim() });
}

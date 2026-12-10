import type { SituationCaseState, SituationUnit } from "./situation_contracts.js";
import type {SituationWorkKind} from "./situation_work_contracts.js";
import {responseBlocksNewWork} from "./situation_response_state.js";
import { matchingSituationRules, reserveSituationPolicyWork } from "./situation_policy.js";
import { situationAssessmentGoalId, situationHash, situationPolicyMandateId } from "./situation_identity.js";

const active=(work:SituationCaseState["investigation"])=>!!work&&["pending","active","canceling"].includes(work.state);

/** Deterministic intake only. The source transaction never calls a provider or worker. */
export function requestSituationAssessment(unit:SituationUnit,caseId:string,change:"first_observed"|"changed",now:Date):boolean {
  const c=unit.cases.get(caseId),m=unit.state.monitor,p=m.policy,authority=unit.state.authority.situationPolicyGrant;
  if(!c||!p||p.mode!=="auto"||!authority||authority.version!==p.version||m.status!=="active"
    ||["stopping","stopped","dismissed","resolved"].includes(c.status)||active(c.investigation)||active(c.assessment)||active(c.verification)||responseBlocksNewWork(c.response)
    ||c.assessment?.policyVersion===p.version&&c.assessment.evidenceSeq===c.lastEvidenceSeq)return false;
  const rules=matchingSituationRules(p,c.subject.objectTypeId,change);if(!rules.length)return false;
  if(!reserveSituationPolicyWork(unit.state,"assessment",now))return false;
  const eligibleRuleIds=rules.map(rule=>rule.id),id=situationHash(["assessment",caseId,p.version,c.lastEvidenceSeq,c.digest]);
  const goalId=situationAssessmentGoalId(m.monitorId,c.caseId,id),requestId=`assessment:${id}`;
  c.assessment={id,clientRequestId:requestId,state:"pending",requestedAt:now.toISOString(),goalId,evidenceSeq:c.lastEvidenceSeq,evidenceDigest:c.digest,
    observedAt:c.lastObservedAt,policyVersion:p.version,policySnapshot:structuredClone(p),eligibleRuleIds,sourceCoverage:m.coverage,grant:structuredClone(authority.grant),
    mandate:{id:situationPolicyMandateId(caseId,id,p.version,"assessment"),kind:"policy",mode:"read_only",policyVersion:p.version,assessmentId:id},
    question:"Assess current facts and return a bounded, evidence-backed situation decision.",requestDigest:situationHash([p.version,c.lastEvidenceSeq,c.digest,eligibleRuleIds]),attempts:0};
  c.revision++;c.status="assessing";
  unit.controls.push({id:`${caseId}:control:${c.revision}`,monitorId:m.monitorId,caseId,revision:c.revision,at:now.toISOString(),actor:m.actor,
    command:"assess",origin:"policy",policyVersion:p.version,assessment:{assessmentId:id,goalId,evidenceSeq:c.lastEvidenceSeq,policyVersion:p.version}});
  return true;
}

export function situationWorkPolicyCurrent(unit:SituationUnit,c:SituationCaseState,kind:SituationWorkKind):boolean {
  const w=c[kind],p=unit.state.monitor.policy;
  if(!w)return false;
  if(kind==="verification")return c.response?.id===c.verification?.responseId&&c.response?.state==="verifying";
  if(kind==="assessment"&&w.evidenceSeq!==c.lastEvidenceSeq)return false;
  if(w.mandate?.kind!=="policy")return true;
  return !!p&&p.mode==="auto"&&unit.state.monitor.status==="active"&&p.version===w.mandate.policyVersion
    &&unit.state.authority.situationPolicyGrant?.version===p.version
    &&(kind==="assessment"||p.rules.some(rule=>rule.id===w.mandate?.ruleId&&rule.enabled&&rule.effect==="investigate_read_only"&&rule.objectTypeIds.includes(c.subject.objectTypeId)));
}

import { isDeepStrictEqual } from "node:util";
import { isAgentGoalEventRule } from "#shared/agents";
import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { SituationCaseState, SituationMonitorState } from "./situation_contracts.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { agentPublicationDigest, agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { situationHash, situationInvestigationGoalId, situationMandateId, situationAssessmentGoalId, situationPolicyMandateId, situationInvestigationRequestDigest } from "./situation_identity.js";
import { situationBindingWorkId } from "./situation_work_contracts.js";
import { validateSituationPolicy } from "./situation_policy.js";
import { situationAssessmentDecisionSchema, situationAssessmentDispositions } from "./situation_assessment_contract.js";
import {validateResponsePlan} from "./situation_response_validation.js";
import {validateVerificationPlan} from "./situation_verification_validation.js";
import {situationVerificationGoalId} from "./situation_identity.js";
import {validateSituationImpactPlan} from "./situation_impact_plan.js";
import {selectedImpactContext} from "./situation_impact_selection.js";

const fail=():never=>{throw new PlatformAgentError("Invalid or expanded situation investigation mandate",409);};
const digest=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const identifier=(v:unknown)=>typeof v==="string"&&!!v&&v.length<=512&&!v.includes("\0");
const tools=(names:unknown,root:string[]):names is string[]=>Array.isArray(names)&&names.length<=256&&new Set(names).size===names.length&&names.every(name=>typeof name==="string"&&root.includes(name));

export function validateSituationCaseWork(c:SituationCaseState,state:SituationMonitorState,previous?:SituationCaseState) {
  validateAssessment(c,state,previous);
  const i=c.investigation;if(!i)return;
  if(i.grant?.businessVerification)fail();
  if(i.grant?.reportProtocol!==undefined&&i.grant.reportProtocol!=="business_work_report_v1")fail();
  if(i.nextAttemptAt!==undefined&&!Number.isFinite(Date.parse(i.nextAttemptAt)))fail();
  if(i.grant){
    if(i.grant.responsePreparation){if(i.mandate?.kind!=="explicit"||i.grant.reportProtocol!=="business_work_report_v1")return fail();validateResponsePlan(i.grant.responsePreparation,state);}
    if(i.grant.impactAnalysis){if(i.grant.responsePreparation||i.grant.reportProtocol!=="business_work_report_v1")return fail();validateSituationImpactPlan(i.grant.impactAnalysis,state,i.grant);}
    const g=i.grant,m=state.monitor,ref=g.credential?.reference,principal=g.credential?.principal,original=state.authority.originalPrincipalCeiling??state.authority.credential!.principal,mandate=i.mandate;
    if(!mandate)return fail();
    if(!i.mandate||!["explicit","policy"].includes(i.mandate.kind)||i.mandate.mode!=="read_only"||!digest(i.mandate.id)||!digest(i.goalId)||!digest(i.evidenceDigest)
      ||!i.observedAt||!Number.isFinite(Date.parse(i.observedAt))||ref?.actor!==m.actor||ref.organizationId!==m.organizationId||ref.spaceId!==m.spaceId
      ||principal?.id!==m.actor||!isDeepStrictEqual(principal,intersectPlatformPrincipal(principal,original))||!tools(g.allowedToolNames,state.authority.snapshot.toolNames))fail();
    const basis=mandate.kind==="policy"?{policyVersion:mandate.policyVersion!,ruleId:mandate.ruleId!,assessmentId:mandate.assessmentId!}:undefined;
    if(basis&&(!Number.isSafeInteger(basis.policyVersion)||basis.policyVersion<1||!identifier(basis.ruleId)||!digest(basis.assessmentId)))fail();
    if(i.id!==situationHash([c.caseId,i.clientRequestId])||i.goalId!==situationInvestigationGoalId(m.monitorId,c.caseId,i.id)
      ||mandate.id!==(basis?situationPolicyMandateId(c.caseId,basis.assessmentId,basis.policyVersion,basis.ruleId):situationMandateId(c.caseId,i.clientRequestId))
      ||i.requestDigest!==situationInvestigationRequestDigest(i.question,basis,g.responsePreparation,g.impactAnalysis))fail();
    if(basis&&previous?.investigation?.id!==i.id&&(c.assessment?.id!==basis.assessmentId||c.assessment.policyVersion!==basis.policyVersion
      ||c.assessment.disposition!=="investigation_queued"||c.assessment.decision?.ruleId!==basis.ruleId||c.assessment.evidenceSeq!==c.lastEvidenceSeq))fail();
  } else if(i.mandate||i.evidenceDigest||i.observedAt)fail();
  const before=previous?.investigation;
  if(before?.id===i.id){
    const sealed=(value:NonNullable<SituationCaseState["investigation"]>)=>({id:value.id,clientRequestId:value.clientRequestId,requestedAt:value.requestedAt,
      evidenceSeq:value.evidenceSeq,evidenceDigest:value.evidenceDigest,observedAt:value.observedAt,question:value.question,requestDigest:value.requestDigest,goalId:value.goalId,grant:value.grant,mandate:value.mandate});
    if(!isDeepStrictEqual(sealed(i),sealed(before)))fail();
    const transitions={pending:["pending","active","canceling","ended"],active:["active","canceling","ended"],canceling:["canceling","ended"],ended:["ended"],failed:["failed"]};
    if(!transitions[before.state].includes(i.state)||i.attempts<before.attempts)fail();
  } else if(previous&&c.revision!==previous.revision+1)fail();
}

function validateAssessment(c:SituationCaseState,state:SituationMonitorState,previous?:SituationCaseState){
  const a=c.assessment;if(!a)return;
  if(a.grant?.responsePreparation||a.grant?.businessVerification||a.grant?.impactAnalysis)fail();
  if(a.grant?.reportProtocol!==undefined&&a.grant.reportProtocol!=="business_work_report_v1")fail();
  if(a.decision&&!situationAssessmentDecisionSchema.safeParse(a.decision).success
    ||a.disposition&&!situationAssessmentDispositions.includes(a.disposition))fail();
  if(!a.grant||!a.mandate||a.mandate.kind!=="policy"||a.mandate.mode!=="read_only"||a.mandate.policyVersion!==a.policyVersion
    ||a.mandate.assessmentId!==a.id||!digest(a.id)||!digest(a.goalId)||!digest(a.evidenceDigest)
    ||a.id!==situationHash(["assessment",c.caseId,a.policyVersion,a.evidenceSeq,a.evidenceDigest])
    ||a.goalId!==situationAssessmentGoalId(c.monitorId,c.caseId,a.id)||a.mandate.id!==situationPolicyMandateId(c.caseId,a.id,a.policyVersion,"assessment")
    ||a.policySnapshot?.version!==a.policyVersion||!["pending","complete","partial","unavailable"].includes(a.sourceCoverage)
    ||!Array.isArray(a.eligibleRuleIds)||!a.eligibleRuleIds.length||new Set(a.eligibleRuleIds).size!==a.eligibleRuleIds.length
    ||a.eligibleRuleIds.some(id=>!a.policySnapshot.rules.some(rule=>rule.id===id&&rule.enabled&&rule.objectTypeIds.includes(c.subject.objectTypeId)
      &&rule.changes.includes(a.evidenceSeq===1?"first_observed":"changed")))
    ||a.requestDigest!==situationHash([a.policyVersion,a.evidenceSeq,a.evidenceDigest,a.eligibleRuleIds]))fail();
  validateSituationPolicy({...state,monitor:{...state.monitor,policy:a.policySnapshot},authority:{...state.authority,
    situationPolicyGrant:{version:a.policyVersion,policyDigest:agentPublicationDigest(a.policySnapshot),grant:a.grant}}});
  const before=previous?.assessment;
  if(before?.id===a.id){
    const sealed=(value:NonNullable<SituationCaseState["assessment"]>)=>({id:value.id,clientRequestId:value.clientRequestId,requestedAt:value.requestedAt,
      evidenceSeq:value.evidenceSeq,evidenceDigest:value.evidenceDigest,observedAt:value.observedAt,question:value.question,requestDigest:value.requestDigest,
      goalId:value.goalId,grant:value.grant,mandate:value.mandate,policyVersion:value.policyVersion,policySnapshot:value.policySnapshot,eligibleRuleIds:value.eligibleRuleIds,sourceCoverage:value.sourceCoverage});
    const transitions={pending:["pending","active","canceling","ended"],active:["active","canceling","ended"],canceling:["canceling","ended"],ended:["ended"],failed:["failed"]};
    if(!isDeepStrictEqual(sealed(a),sealed(before))||!transitions[before.state].includes(a.state)||a.attempts<before.attempts
      ||before.state==="ended"&&(!isDeepStrictEqual(a.decision,before.decision)||a.disposition!==before.disposition))fail();
  }else if(previous&&c.revision!==previous.revision+1)fail();
}

export function validateSituationGoalWork(state:AgentGoalState) {
  const a=state.authority,b=a.caseBinding,c=a.caseContext;
  if(a.allowedToolNames!==undefined&&!tools(a.allowedToolNames,a.snapshot.toolNames))fail();
  if(!b){if(c||a.responsePreparation||a.businessVerification||a.impactAnalysis)fail();return;}
  const ref=a.credential?.reference;
  const workId=situationBindingWorkId(b);
  if(b.kind!==undefined&&!["assessment","investigation","verification"].includes(b.kind)||!identifier(b.monitorId)||!digest(b.caseId)||!digest(workId)||!digest(b.mandateId)||b.mode!=="read_only"
    ||!digest(b.evidenceDigest)||!digest(b.requestDigest)||!Number.isSafeInteger(b.evidenceSeq)||b.evidenceSeq<1
    ||!c||c.kind!=="business_situation_evidence_reference"||c.evidenceSeq!==b.evidenceSeq||c.evidenceDigest!==b.evidenceDigest
    ||!identifier(c.subject?.objectTypeId)||!identifier(c.subject?.objectId)||!Number.isFinite(Date.parse(c.observedAt))
    ||!isAgentGoalEventRule({id:"case",eventType:"business.situation.changed",effect:"context",enabled:true,source:c.source})
    ||!a.allowedToolNames||ref?.actor!==state.goal.actor||ref.organizationId!==state.goal.organizationId||ref.spaceId!==state.goal.spaceId
    ||a.credential?.principal.id!==state.goal.actor)fail();
  agentPublicationPin(a.snapshot);
  if(state.goal.goalId!==(b.kind==="assessment"?situationAssessmentGoalId:b.kind==="verification"?situationVerificationGoalId:situationInvestigationGoalId)(b.monitorId,b.caseId,workId))fail();
  if(b.kind==="assessment"&&(!Number.isSafeInteger(b.policyVersion)||b.policyVersion!<1||c?.assessment?.policyVersion!==b.policyVersion))fail();
  if(a.responsePreparation){
    validateResponsePlan(a.responsePreparation,state);
    const p=a.responsePreparation;
    if(b.kind==="assessment"||b.kind==="verification"||a.reportProtocol!=="business_work_report_v1"||!isDeepStrictEqual(state.goal.budget,p.proposalBudget)
      ||!isDeepStrictEqual(c?.responsePreparation,{id:p.id,action:p.action.descriptor,specialistIds:p.specialistIds,verificationCriteria:p.verification.criteria,...(p.analysis?{selectedOption:selectedImpactContext(p.analysis)}:{})}))fail();
  }else if(c?.responsePreparation)fail();
  if(a.businessVerification){const p=a.businessVerification;validateVerificationPlan(p,state,state.goal.createdAt);
    if(b.kind!=="verification"||b.responseId!==p.responseId||a.responsePreparation||a.reportProtocol!=="business_work_report_v1"
      ||!isDeepStrictEqual(state.goal.budget,p.budget)||state.goal.specialists?.length!==1||state.goal.specialists[0]?.id!==p.specialistId
      ||!isDeepStrictEqual(state.goal.criteria.map(criterion=>criterion.text),p.criteria)
      ||!isDeepStrictEqual(c?.businessVerification,{responseId:p.responseId,specialistId:p.specialistId,criteria:p.criteria,execution:p.execution}))fail();
  }else if(c?.businessVerification||b.kind==="verification")fail();
  if(a.impactAnalysis){validateSituationImpactPlan(a.impactAnalysis,state,a);
    if(b.kind==="assessment"||b.kind==="verification"||a.responsePreparation||a.businessVerification||a.reportProtocol!=="business_work_report_v1"
      ||state.goal.specialists?.length!==1||state.goal.specialists[0]?.id!==a.impactAnalysis.specialistId||!isDeepStrictEqual(c?.impactAnalysis,a.impactAnalysis))fail();
  }else if(c?.impactAnalysis)fail();
}

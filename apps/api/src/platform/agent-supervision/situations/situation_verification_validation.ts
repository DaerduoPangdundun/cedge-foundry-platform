import {isDeepStrictEqual as same} from "node:util";
import type {AgentGoalState} from "../goals/supervisor_repository.js";
import type {SituationCaseState,SituationMonitorState} from "./situation_contracts.js";
import type {SituationVerificationPlan} from "./situation_verification_contracts.js";
import {situationVerificationId,situationVerificationGoalId,situationVerificationMandateId} from "./situation_identity.js";
import {spentVerificationBudget} from "./situation_verification_budget.js";
import {responseBudgetPartition} from "./situation_response_budget.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v),id=(v:unknown)=>typeof v==="string"&&!!v&&v.length<=512;
const time=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v)),n=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
const fail=():never=>{throw new PlatformAgentError("Business verification differs from its original mandate, budget or outcome proof",409);};
export function validateVerificationPlan(p:SituationVerificationPlan,state:Pick<AgentGoalState,"goal">|SituationMonitorState,createdAt:string){
  const specialists="goal"in state?state.goal.specialists??[]:state.monitor.specialists,e=p?.execution;
  if(!p||!hash(p.responseId)||!hash(p.responseRequestDigest)||!hash(p.originalGoalId)||!id(p.specialistId)||!n(p.cycle)||p.cycle<1||p.cycle>3
    ||!specialists.find(s=>s.id===p.specialistId)?.capabilities.includes("business_verification")
    ||!Array.isArray(p.criteria)||!p.criteria.length||p.criteria.length>8||p.criteria.some(text=>typeof text!=="string"||!text.trim()||text.length>1000)||new Set(p.criteria).size!==p.criteria.length
    ||!e||e.version!=="governed_action_execution_v1"||![e.proposalId,e.outboxId,e.actionTypeId,e.actionTypeVersion,e.resourceId,e.resourceType].every(id)
    ||!time(e.completedAt)||!hash(e.receiptDigest)||!hash(e.originDigest)||Date.parse(createdAt)<Date.parse(e.completedAt))return fail();
  const s=p.spent,b=p.budget,r=p.reservedBudget;
  if(!s||!n(s.providerCalls)||!n(s.totalTokens)||!Number.isFinite(s.estimatedCostUsd)||s.estimatedCostUsd<0||typeof s.costKnown!=="boolean"
    ||!b||!r||b.maxWorkers!==1||b.maxProviderCalls<4||b.maxTotalTokens<3000||b.maxProviderCalls+s.providerCalls!==r.maxProviderCalls||b.maxTotalTokens+s.totalTokens!==r.maxTotalTokens
    ||(r.maxEstimatedCostUsd!==undefined?(!s.costKnown||b.maxEstimatedCostUsd!==r.maxEstimatedCostUsd-s.estimatedCostUsd):b.maxEstimatedCostUsd!==undefined))return fail();
  if(p.deadline!==undefined?(!time(p.deadline)||b.maxDurationMs!==Date.parse(p.deadline)-Date.parse(createdAt)||b.maxDurationMs!<1000):b.maxDurationMs!==undefined)return fail();
  if("monitor"in state&&!same(r,responseBudgetPartition(state.monitor.investigationBudget).verification))return fail();
}
export function validateSituationVerification(c:SituationCaseState,state:SituationMonitorState,previous?:SituationCaseState){
  const v=c.verification,r=c.response,history=r?.verificationHistory??[];
  if(history.length>3||history.some((h,index)=>h.cycle!==index+1||h.id!==situationVerificationId(c.caseId,r!.id,h.cycle)
    ||h.goalId!==situationVerificationGoalId(c.monitorId,c.caseId,h.id)||!time(h.endedAt)||!n(h.evidenceSeq)||h.evidenceSeq<1||h.evidenceSeq>c.lastEvidenceSeq
    ||!n(h.usage?.providerCalls)||!n(h.usage?.totalTokens)||!Number.isFinite(h.usage?.estimatedCostUsd)||h.usage.estimatedCostUsd<0
    ||h.usage.reservedCalls!==0||h.usage.reservedTokens!==0||h.usage.reservedCostUsd!==0))return fail();
  if(r?.id===previous?.response?.id&&(previous?.response?.verificationHistory??[]).some((h,index)=>digest(h)!==digest(history[index])))return fail();
  if(!v){if(previous?.verification||c.resolution||c.status==="resolved")return fail();return;}
  const g=v.grant,p=g?.businessVerification,original=state.authority.originalPrincipalCeiling??state.authority.credential!.principal,ref=g?.credential?.reference;
  if(!p||g.responsePreparation||g.reportProtocol!=="business_work_report_v1"||v.responseId!==p.responseId||v.cycle!==p.cycle||v.proposalId!==p.execution.proposalId||v.outboxId!==p.execution.outboxId
    ||v.id!==situationVerificationId(c.caseId,p.responseId,p.cycle)||v.goalId!==situationVerificationGoalId(c.monitorId,c.caseId,v.id)
    ||v.clientRequestId!==`verification:${p.responseId}:${p.cycle}`||v.requestDigest!==digest(p)||v.mandate?.id!==situationVerificationMandateId(p.responseId,v.id)
    ||v.mandate.kind!=="explicit"||v.mandate.mode!=="read_only"||ref?.actor!==c.actor||ref.organizationId!==c.organizationId||ref.spaceId!==c.spaceId
    ||g.credential.principal.id!==c.actor||!same(g.credential.principal,intersectPlatformPrincipal(g.credential.principal,original))
    ||!Array.isArray(g.allowedToolNames)||g.allowedToolNames.some(name=>!state.authority.snapshot.toolNames.includes(name))||!hash(v.evidenceDigest)||!time(v.observedAt))return fail();
  validateVerificationPlan(p,state,v.requestedAt);
  if(v.completionFailures!==undefined&&(!n(v.completionFailures)||v.completionFailures>3))return fail();
  const response=p.responseId===r?.id?r:undefined,plan=c.investigation?.grant?.responsePreparation;
  if(response){
    if(!response.executionReceipt||digest(response.executionReceipt)!==digest(p.execution)||response.goalId!==p.originalGoalId||response.requestDigest!==p.responseRequestDigest
      ||!same(p.spent,spentVerificationBudget(history.filter(h=>h.cycle<v.cycle))))return fail();
    if(plan?.id===r!.id&&(!same(p.criteria,plan.verification.criteria)||p.specialistId!==plan.verification.specialistId
      ||plan.specialistIds.some(key=>state.monitor.specialists.find(s=>s.id===key)?.agentId===state.monitor.specialists.find(s=>s.id===p.specialistId)?.agentId)
      ||!same(g.credential,c.investigation!.grant!.credential)||!same(g.allowedToolNames,c.investigation!.grant!.allowedToolNames)))return fail();
    if(["pending","active","canceling"].includes(v.state)&&(!plan||plan.id!==r!.id||p.cycle!==history.length+1))return fail();
    if(p.deadline!==(p.reservedBudget.maxDurationMs!==undefined?new Date(Date.parse(r!.requestedAt)+p.reservedBudget.maxDurationMs).toISOString():undefined))return fail();
  }else if(["pending","active","canceling"].includes(v.state))return fail();
  const before=previous?.verification;
  if(before?.id===v.id){
    const sealed=(value:typeof v)=>({id:value.id,responseId:value.responseId,cycle:value.cycle,goalId:value.goalId,requestedAt:value.requestedAt,clientRequestId:value.clientRequestId,
      proposalId:value.proposalId,outboxId:value.outboxId,grant:value.grant,mandate:value.mandate,question:value.question,requestDigest:value.requestDigest,evidenceSeq:value.evidenceSeq,evidenceDigest:value.evidenceDigest,observedAt:value.observedAt});
    if(digest(sealed(before))!==digest(sealed(v))||v.attempts<before.attempts||before.state==="ended"&&v.state!=="ended"||before.state==="canceling"&&!["canceling","ended"].includes(v.state))return fail();
  }else if(before&&(!["ended","failed"].includes(before.state)||c.revision!==previous!.revision+1))return fail();
  if(c.status==="resolved")validateCurrentBusinessResolution(c,state);
  const old=previous?.resolution;
  if(old&&digest(c.resolution)!==digest(old)&&!(c.status==="resolved"&&c.resolution?.responseId!==old.responseId))return fail();
}
export function validateCurrentBusinessResolution(c:SituationCaseState,state:SituationMonitorState){
  const x=c.resolution,r=c.response,v=c.verification,p=v?.grant.businessVerification,specialist=state.authority.specialists?.find(s=>s.id===p?.specialistId);
  if(!x||x.version!=="business_verified_v1"||!r||r.state!=="verified"||!r.settled||!v||v.state!=="ended"||v.goalStatus!=="completed"||v.disposition!=="verified"||!p||!specialist
    ||x.responseId!==r.id||x.verificationId!==v.id||x.goalId!==v.goalId||x.proposalId!==v.proposalId||x.outboxId!==v.outboxId||!id(x.runId)||!id(x.assignmentId)
    ||!hash(x.reportDigest)||!hash(x.evidenceDigest)||!hash(x.receiptDigest)||x.receiptDigest!==p.execution.receiptDigest||x.manifestDigest!==digest(specialist.snapshot)
    ||x.evidenceSeq!==c.lastEvidenceSeq||x.evidenceDigest!==c.digest||!time(x.verifiedAt)||Date.parse(x.verifiedAt)<Date.parse(v.requestedAt)
    ||!Array.isArray(x.criteria)||x.criteria.length!==p.criteria.length||x.criteria.some((row,index)=>row.id!==`c${index+1}`||row.text!==p.criteria[index]||row.status!=="passed"||!row.reason||row.reason.length>1000
      ||!row.evidence.length||row.evidence.some(ref=>!ref.startsWith(`run:${x.runId}/tool:`))))return fail();
}

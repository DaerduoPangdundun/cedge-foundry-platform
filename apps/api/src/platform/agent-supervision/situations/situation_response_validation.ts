import {isDeepStrictEqual as same} from "node:util";
import type {AgentGoalState} from "../goals/supervisor_repository.js";
import type {SituationCaseState,SituationMonitorState} from "./situation_contracts.js";
import type {SituationResponsePlan} from "./situation_response_contracts.js";
import {responseNeedsReconcile} from "./situation_response_state.js";
import {responseBudgetPartition} from "./situation_response_budget.js";
import {validateImpactOption} from "./situation_impact_selection.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";
import {actionEvidenceOriginReferenceSchema} from "../../../actions/authority/action_evidence_origin.js";
import {idempotentProposalId} from "../../../actions/proposals/write_proposal_idempotency.js";

const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v),id=(v:unknown)=>typeof v==="string"&&!!v.trim()&&v.trim()===v&&v.length<=256;
const fail=():never=>{throw new PlatformAgentError("Response state differs from its frozen mandate or execution identity",409);};
export function validateResponsePlan(plan:SituationResponsePlan,state:Pick<AgentGoalState,"goal">|SituationMonitorState){
  if(plan?.analysis)validateImpactOption(plan.analysis);
  const specialists="goal"in state?state.goal.specialists??[]:state.monitor.specialists,p=plan?.action;
  if(!plan||!hash(plan.id)||!hash(plan.requestDigest)||!p||![p.actionTypeId,p.actionTypeVersion,p.resourceId,p.resourceType].every(id)||!hash(p.definitionSha256)
    ||!p.descriptor||JSON.stringify(p.descriptor).length>24000||p.descriptor.actionTypeId!==p.actionTypeId||p.descriptor.actionTypeVersion!==p.actionTypeVersion
    ||p.epoch&&(!id(p.epoch.provider)||typeof p.epoch.revision!=="string"||!p.epoch.revision||p.epoch.revision.length>4096)
    ||!Array.isArray(plan.specialistIds)||!plan.specialistIds.length||plan.specialistIds.length>8||new Set(plan.specialistIds).size!==plan.specialistIds.length
    ||plan.specialistIds.some(i=>!specialists.find(s=>s.id===i)?.capabilities.includes("response_proposal")))return fail();
  const verifier=specialists.find(s=>s.id===plan.verification?.specialistId);
  if(!verifier?.capabilities.includes("business_verification")||plan.specialistIds.some(i=>specialists.find(s=>s.id===i)?.agentId===verifier.agentId)
    ||!Array.isArray(plan.verification.criteria)||!plan.verification.criteria.length||plan.verification.criteria.length>8||plan.verification.criteria.some(text=>typeof text!=="string"||!text.trim()||text.length>1000))return fail();
  if("monitor"in state){const budgets=responseBudgetPartition(state.monitor.investigationBudget);if(!same(plan.proposalBudget,budgets.proposal)||!same(plan.verification.budget,budgets.verification))return fail();}
}
export function validateSituationResponse(c:SituationCaseState,state:SituationMonitorState,previous?:SituationCaseState){
  const r=c.response,history=c.responseRequestIds??[];
  if(history.length>256||history.some(i=>!hash(i))||new Set(history).size!==history.length||(previous?.responseRequestIds??[]).some((i,n)=>history[n]!==i))return fail();
  if(!r){if(previous?.response)return fail();return;}
  if(!hash(r.id)||!history.includes(r.id)||!hash(r.requestDigest)||!id(r.clientRequestId)||!hash(r.investigationId)||!hash(r.goalId)
    ||![r.requestedAt,r.updatedAt,...(r.nextAttemptAt?[r.nextAttemptAt]:[])].every(v=>typeof v==="string"&&Number.isFinite(Date.parse(v)))
    ||!Number.isSafeInteger(r.evidenceSeq)||r.evidenceSeq<1||r.evidenceSeq>c.lastEvidenceSeq||!Number.isSafeInteger(r.attempts)||r.attempts<0
    ||!['planning','preparing','prepared','verification_pending','verifying','verified','canceling','stopped','needs_human'].includes(r.state)||!!r.leaseToken!==!!r.leaseUntil
    ||r.leaseUntil&&!Number.isFinite(Date.parse(r.leaseUntil))||r.leaseToken&&!id(r.leaseToken)
    ||r.failures!==undefined&&(!Number.isSafeInteger(r.failures)||r.failures<0||r.failures>3)
    ||r.createAttempted!==undefined&&typeof r.createAttempted!=="boolean"||r.settled!==undefined&&typeof r.settled!=="boolean"
    ||r.settled&&responseNeedsReconcile(r)||!responseNeedsReconcile(r)&&!!r.leaseToken||r.state==="verified"&&!r.settled||r.attention!==undefined&&!['planning_unavailable','proposal_validation_failed','proposal_creation_unknown','proposal_withdrawal_unavailable','execution_requires_review','verification_pending','verification_failed','verification_budget','verification_stale','verification_expired','resolution_storage_unavailable','source_changed','authority_unavailable'].includes(r.attention))return fail();
  const i=c.investigation,plan=i?.grant?.responsePreparation;
  if(responseNeedsReconcile(r)){
    if(i?.id!==r.investigationId||i.goalId!==r.goalId||!plan||plan.id!==r.id||plan.requestDigest!==r.requestDigest)return fail();
    validateResponsePlan(plan,state);
  }
  if(!r.action||![r.action.actionTypeId,r.action.actionTypeVersion,r.action.resourceId,r.action.resourceType].every(id))return fail();
  if(plan?.id===r.id&&["actionTypeId","actionTypeVersion","resourceId","resourceType"].some(key=>r.action[key as keyof typeof r.action]!==plan.action[key as keyof typeof r.action]))return fail();
  if(r.prepared){const p=r.prepared,q=p.request,o=r.origin;
    if(!actionEvidenceOriginReferenceSchema.safeParse(o).success||o!.responseId!==r.id||o!.responseDigest!==r.requestDigest||o!.goalId!==r.goalId||o!.caseId!==c.caseId
      ||p.payloadDigest!==digest(q)||p.expectedProposalId!==idempotentProposalId(q)||q.organizationId!==c.organizationId||q.spaceId!==c.spaceId||q.projectId!==c.projectId||q.requestedBy!==c.actor
      ||q.resourceId!==r.action.resourceId||q.resourceType!==r.action.resourceType||q.actionTypeId!==r.action.actionTypeId||q.expectedActionTypeVersion!==r.action.actionTypeVersion
      ||JSON.stringify(q).length>48000||o!.evidenceSeq!==r.evidenceSeq)return fail();
  }else if(r.origin||r.createAttempted||r.proposalId||r.state==="prepared")return fail();
  if(r.proposalId&&r.proposalId!==r.prepared?.expectedProposalId||r.proposalStatus&&!['draft','approved','rejected','withdrawn','executed','failed','reverted'].includes(r.proposalStatus))return fail();
  if(r.stopCredential){const ref=r.stopCredential.reference;if(ref.actor!==c.actor||ref.organizationId!==c.organizationId||ref.spaceId!==c.spaceId||r.stopCredential.principal.id!==c.actor||JSON.stringify(r.stopCredential).length>8192)return fail();}
  const before=previous?.response;
  if(before?.id===r.id){
    const frozen=(x:typeof r)=>({id:x.id,clientRequestId:x.clientRequestId,requestDigest:x.requestDigest,investigationId:x.investigationId,goalId:x.goalId,requestedAt:x.requestedAt,action:x.action});
    if(!same(frozen(before),frozen(r))||before.prepared&&!same(before.prepared,r.prepared)||before.origin&&!same(before.origin,r.origin)
      ||before.executionReceipt&&!same(before.executionReceipt,r.executionReceipt)
      ||before.createAttempted&&!r.createAttempted||before.settled&&!r.settled||r.attempts<before.attempts||r.evidenceSeq<before.evidenceSeq
      ||r.evidenceSeq!==before.evidenceSeq&&!!before.prepared)return fail();
    const transitions={planning:['planning','preparing','canceling','stopped','needs_human'],preparing:['preparing','prepared','canceling','stopped','needs_human'],prepared:['prepared','verification_pending','canceling','stopped','needs_human'],verification_pending:['verification_pending','verifying','canceling','stopped','needs_human'],verifying:['verifying','verified','verification_pending','canceling','stopped','needs_human'],verified:['verified'],canceling:['canceling','stopped'],stopped:['stopped',...(!before.settled?['canceling']:[])],needs_human:['needs_human','canceling','stopped',...(before.attention==="verification_pending"?['verification_pending']:[])]};
    if(!transitions[before.state].includes(r.state))return fail();
  }else if(before&&(!before.settled||r.state!=="planning"||c.revision!==previous!.revision+1))return fail();
}

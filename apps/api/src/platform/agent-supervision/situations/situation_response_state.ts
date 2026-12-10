import {randomUUID} from "node:crypto";
import type {AgentSituationResponse} from "#shared/agents";
import type {SituationUnit} from "./situation_contracts.js";
import type {SituationResponseState} from "./situation_response_contracts.js";

export const responseNeedsReconcile=(r?:SituationResponseState)=>!!r&&(["planning","preparing","prepared","verification_pending","canceling"].includes(r.state)
  ||r.state==="needs_human"&&r.attention==="verification_pending");
export const responseBlocksNewWork=(r?:SituationResponseState)=>responseNeedsReconcile(r)||!!r?.createAttempted&&!r.settled;
export const publicSituationResponse=(r:SituationResponseState):AgentSituationResponse=>({id:r.id,clientRequestId:r.clientRequestId,investigationId:r.investigationId,goalId:r.goalId,
  requestedAt:r.requestedAt,updatedAt:r.updatedAt,evidenceSeq:r.evidenceSeq,state:r.state,action:structuredClone(r.action),
  ...(r.proposalId?{proposalId:r.proposalId}:{}),...(r.proposalStatus?{proposalStatus:r.proposalStatus}:{}),...(r.attention?{attention:r.attention}:{})});
export function responseEvent(unit:SituationUnit,caseId:string,command:"response_preparing"|"response_prepared"|"response_stopped"|"response_attention",now:Date){
  const c=unit.cases.get(caseId)!,r=c.response!;c.revision++;r.updatedAt=now.toISOString();
  unit.controls.push({id:`${caseId}:control:${c.revision}`,monitorId:c.monitorId,caseId,revision:c.revision,at:now.toISOString(),actor:c.actor,origin:"response_workflow",command,
    response:{id:r.id,clientRequestId:r.clientRequestId,requestDigest:r.requestDigest,goalId:r.goalId,state:r.state,actionTypeId:r.action.actionTypeId,...(r.proposalId?{proposalId:r.proposalId}:{})}});
}
export function cancelSituationResponse(r:SituationResponseState|undefined){
  if(!r||!responseBlocksNewWork(r))return;r.state="canceling";delete r.leaseToken;delete r.leaseUntil;delete r.nextAttemptAt;
}
export function claimSituationResponse(unit:SituationUnit,caseId:string,now:Date){
  const c=unit.cases.get(caseId),r=c?.response;if(!c||!r||!responseNeedsReconcile(r)||r.leaseUntil&&Date.parse(r.leaseUntil)>now.getTime()||r.nextAttemptAt&&Date.parse(r.nextAttemptAt)>now.getTime())return;
  if((unit.state.monitor.status==="stopped"||["stopping","stopped","dismissed"].includes(c.status))&&r.state!=="canceling"){
    r.state="canceling";responseEvent(unit,caseId,"response_attention",now);
  }
  r.leaseToken=randomUUID();r.leaseUntil=new Date(now.getTime()+30000).toISOString();r.attempts++;return {id:r.id,token:r.leaseToken};
}
export function responseClaimValid(r:SituationResponseState|undefined,claim:{id:string;token:string},now:Date){return !!r&&r.id===claim.id&&r.leaseToken===claim.token&&Date.parse(r.leaseUntil??"")>now.getTime();}

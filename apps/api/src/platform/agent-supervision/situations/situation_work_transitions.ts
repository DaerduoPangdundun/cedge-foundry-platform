import { randomUUID } from "node:crypto";
import type { AgentGoalStatus } from "#shared/agents";
import type { SituationUnit } from "./situation_contracts.js";
import type { SituationWorkKind } from "./situation_work_contracts.js";
import { situationWorkPolicyCurrent } from "./situation_assessment_model.js";

export function claimSituationWork(unit:SituationUnit,caseId:string,now:Date,kind:SituationWorkKind="investigation"){
  const c=unit.cases.get(caseId),i=c?.[kind];
  if(!c||!i||!["pending","active","canceling"].includes(i.state)||i.leaseUntil&&Date.parse(i.leaseUntil)>now.getTime()
    ||i.nextAttemptAt&&Date.parse(i.nextAttemptAt)>now.getTime())return;
  if(unit.state.monitor.status==="stopped"){i.state="canceling";c.status="stopping";c.pendingFinalStatus="stopped";}
  else if(i.state!=="canceling"&&!situationWorkPolicyCurrent(unit,c,kind)){i.state="canceling";c.status="needs_human";}
  i.leaseToken=randomUUID();i.leaseUntil=new Date(now.getTime()+30000).toISOString();i.attempts++;
  return {id:i.id,token:i.leaseToken,kind};
}
export type SituationWorkClaim=NonNullable<ReturnType<typeof claimSituationWork>>;
export function situationWorkClaimValid(unit:SituationUnit,caseId:string,claim:SituationWorkClaim,now:Date){
  const i=unit.cases.get(caseId)?.[claim.kind];
  return !!i&&i.id===claim.id&&i.leaseToken===claim.token&&Date.parse(i.leaseUntil??"")>now.getTime();
}
export function activateSituationWork(unit:SituationUnit,caseId:string,claim:SituationWorkClaim,now:Date){
  if(!situationWorkClaimValid(unit,caseId,claim,now)||unit.state.monitor.status!=="active")return false;
  const c=unit.cases.get(caseId)!,i=c[claim.kind]!;if(i.state!=="pending"||!situationWorkPolicyCurrent(unit,c,claim.kind))return false;
  i.state="active";c.status="assessing";delete i.attention;return true;
}
export function finishSituationWork(unit:SituationUnit,caseId:string,claim:SituationWorkClaim,status:AgentGoalStatus|undefined,now:Date,error=false,usageUnknown=false){
  if(!situationWorkClaimValid(unit,caseId,claim,now))return;
  const c=unit.cases.get(caseId)!,i=c[claim.kind]!;
  if(status)i.goalStatus=status;
  if(usageUnknown)i.attention="usage_unknown";else if(error)i.attention="work_unavailable";else delete i.attention;
  if(status==="stopped"||status==="completed"){
    if(claim.kind==="assessment"&&i.state==="canceling"){
      c.assessment!.disposition=c.pendingFinalStatus?"canceled":"stale";c.assessment!.stale=true;
    }
    const otherActive=(["assessment","investigation","verification"] as const).some(kind=>kind!==claim.kind&&c[kind]&&["pending","active","canceling"].includes(c[kind]!.state));
    if(c.pendingFinalStatus){c.status=otherActive?"stopping":c.pendingFinalStatus;if(!otherActive)delete c.pendingFinalStatus;}
    else c.status=otherActive?"assessing":"needs_human";
    i.state="ended";
  }else if(i.state==="active")c.status=status==="active"||status==="reviewing"||status==="draft"?"assessing":"needs_human";
  delete i.leaseToken;delete i.leaseUntil;i.nextAttemptAt=new Date(now.getTime()+(error?15000:2000)).toISOString();
}

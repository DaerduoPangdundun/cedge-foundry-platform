import type {AgentGoalState} from "../goals/supervisor_repository.js";
import type {AgentSupervisionOptions} from "../goals/supervisor_contracts.js";
import type {PlatformAgentStudioService} from "../../agents/platform_agent_contract.js";
import type {AgentSituationRepository,SituationCaseState,SituationUnit} from "./situation_contracts.js";
import type {SituationWorkClaim} from "./situation_work_transitions.js";
import {finishSituationWork,situationWorkClaimValid} from "./situation_work_transitions.js";
import {situationVerificationSourceFresh,verificationEvent} from "./situation_verification_model.js";
import {remainingVerificationBudget} from "./situation_verification_budget.js";
import {selectedBusinessVerification} from "../goals/supervisor_business_verification.js";
import {hasUnknownUsage} from "../goals/supervisor_budget.js";
import {restoreGoalAuthority,goalFilters} from "../goals/supervisor_authority.js";
import {assignmentAgent} from "../goals/supervisor_specialists.js";
import {situationSubjectReadable} from "./situation_work_gate.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";

/** Post-Action business verification, independent from response generation and physical execution. */
export function createSituationVerificationCompletion(namespace:string,repo:AgentSituationRepository,agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions,now:()=>Date){
  return async(initial:SituationCaseState,claim:SituationWorkClaim,goal:AgentGoalState,isCurrent:()=>boolean)=>{
    const update=(fn:(u:SituationUnit,c:SituationCaseState)=>void)=>repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>{
      if(isCurrent()&&situationWorkClaimValid(u,initial.caseId,claim,now()))fn(u,u.cases.get(initial.caseId)!);
    });
    const release=(c:SituationCaseState,delay=2000)=>{const v=c.verification!;delete v.leaseToken;delete v.leaseUntil;v.nextAttemptAt=new Date(now().getTime()+delay).toISOString();};
    const attention=(reason:NonNullable<NonNullable<SituationCaseState["response"]>["attention"]>,end=false)=>update((u,c)=>{
      const v=c.verification!,r=c.response!;
      if(goal.goal.status==="completed"&&!end){v.goalStatus="completed";release(c,15000);}
      else finishSituationWork(u,c.caseId,claim,goal.goal.status,now(),false,hasUnknownUsage(goal));
      if(end)v.state="ended";
      if(["stopping","stopped","dismissed"].includes(c.status)||r.state==="canceling"||r.state==="stopped")return;
      const changed=r.attention!==reason||v.disposition!=="needs_human";v.disposition="needs_human";r.attention=reason;c.status="needs_human";
      if(end){r.state="needs_human";delete v.nextAttemptAt;}else release(c,15000);
      if(changed)verificationEvent(u,c,"verification_attention",now());
    });
    const current=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId),monitor=await repo.read(namespace,initial,initial.monitorId);
    if(!current?.verification||!current.response||!monitor||!isCurrent())return;
    const v=current.verification,r=current.response,p=v.grant.businessVerification!;
    if(v.state==="canceling"||["stopping","stopped","dismissed"].includes(current.status)||monitor.monitor.status==="stopped"){
      await update((u,c)=>{finishSituationWork(u,c.caseId,claim,goal.goal.status,now(),false,hasUnknownUsage(goal));c.verification!.disposition="canceled";});return;
    }
    if(p.deadline&&now().getTime()>=Date.parse(p.deadline)){await attention("verification_expired",true);return;}
    if(goal.goal.status!=="completed"){
      if(["blocked","waiting_for_user","paused","stopped"].includes(goal.goal.status)){await attention("verification_failed",goal.goal.status==="stopped");return;}
      await update((u,c)=>{
        finishSituationWork(u,c.caseId,claim,goal.goal.status,now(),false,hasUnknownUsage(goal));
        if(goal.goal.status==="active"&&c.verification!.disposition==="needs_human"){
          delete c.verification!.disposition;delete c.response!.attention;verificationEvent(u,c,"verification_attention",now());
        }
      });return;
    }
    if(hasUnknownUsage(goal)){await attention("verification_failed");return;}
    try{
      const selected=selectedBusinessVerification(goal),original=current.investigation?.grant?.responsePreparation,port=options.situationResponsePreparation;
      if(!original||original.id!==r.id||!r.prepared||!r.origin||!port?.readExecutionReceipt||goal.goal.criteria.some(row=>row.status!=="passed"))throw Error("Verification evidence unavailable");
      const authority=await restoreGoalAuthority(goal,options),target=assignmentAgent(goal,selected.assignment);
      if(!await situationSubjectReadable(goal.goal,current.subject,options,authority,monitor.monitor.source))throw Error("Verification subject access unavailable");
      const root=await agents().get(goal.goal.agentId,{...goalFilters(goal),actorGroups:authority.principal?.groups}),child=await agents().get(target.filters.agentId,{...target.filters,actorGroups:authority.principal?.groups});
      if(!root||!child||[root,child].some(agent=>!(agent.status==="published"||agent.status==="draft"&&agent.publishedAt)))throw Error("Verification publication unavailable");
      const execution=await port.readExecutionReceipt(current,original.action,r.prepared,r.origin,authority.objectAccess!);
      if(!execution||digest(execution)!==digest(p.execution)){await attention("execution_requires_review",true);return;}
      if(!situationVerificationSourceFresh(monitor,execution,now())){
        await update((u,c)=>{c.verification!.goalStatus="completed";c.verification!.disposition="waiting";release(c);
          if(u.state.monitor.status==="active")u.state.monitor.nextCheckAt=new Date(Math.min(Date.parse(u.state.monitor.nextCheckAt),now().getTime())).toISOString();});return;
      }
      const storage=await repo.supportsBusinessResolution?.()??false;
      if(!storage){await update((u,c)=>{const changed=c.response!.attention!=="resolution_storage_unavailable";
        c.verification!.goalStatus="completed";c.verification!.disposition="needs_human";c.response!.attention="resolution_storage_unavailable";c.status="needs_human";release(c,30000);
        if(changed)verificationEvent(u,c,"verification_attention",now());});return;}
      const fresh=await restoreGoalAuthority(goal,options);
      if(!await situationSubjectReadable(goal.goal,current.subject,options,fresh,monitor.monitor.source))throw Error("Verification authority changed");
      const finalExecution=await port.readExecutionReceipt(current,original.action,r.prepared,r.origin,fresh.objectAccess!);
      if(!finalExecution||digest(finalExecution)!==digest(execution)){await attention("execution_requires_review",true);return;}
      await update((u,c)=>{
        const v=c.verification!,r=c.response!;
        if(v.state!=="active"||r.state!=="verifying"||["stopping","stopped","dismissed"].includes(c.status)||!situationVerificationSourceFresh(u.state,execution,now()))return;
        if(p.deadline&&now().getTime()>=Date.parse(p.deadline)){
          finishSituationWork(u,c.caseId,claim,"completed",now());v.disposition="needs_human";r.state="needs_human";r.attention="verification_expired";c.status="needs_human";delete v.nextAttemptAt;
          verificationEvent(u,c,"verification_attention",now());return;
        }
        finishSituationWork(u,c.caseId,claim,"completed",now());
        r.verificationHistory??=[];
        if(!r.verificationHistory.some(h=>h.id===v.id))r.verificationHistory.push({id:v.id,goalId:v.goalId!,cycle:v.cycle,evidenceSeq:selected.basis.evidenceSeq,usage:structuredClone(goal.goal.usage),endedAt:now().toISOString()});
        if(c.lastEvidenceSeq!==selected.basis.evidenceSeq||c.digest!==selected.basis.evidenceDigest){
          v.disposition="stale";v.stale=true;
          try{remainingVerificationBudget(p.reservedBudget,r.verificationHistory,r.requestedAt,now());r.state="verification_pending";r.attention="verification_pending";c.status="assessing";r.nextAttemptAt=now().toISOString();}
          catch{r.state="needs_human";r.attention="verification_budget";c.status="needs_human";}
          delete v.nextAttemptAt;verificationEvent(u,c,"verification_recheck",now());return;
        }
        const specialist=goal.authority.specialists!.find(s=>s.id===p.specialistId)!;
        c.resolution={version:"business_verified_v1",responseId:r.id,verificationId:v.id,goalId:goal.goal.goalId,proposalId:execution.proposalId,outboxId:execution.outboxId,
          runId:selected.report.runId,assignmentId:selected.assignment.id,reportDigest:digest(selected.report),evidenceSeq:selected.basis.evidenceSeq,evidenceDigest:selected.basis.evidenceDigest,
          receiptDigest:execution.receiptDigest,manifestDigest:digest(specialist.snapshot),verifiedAt:now().toISOString(),
          criteria:goal.goal.criteria.map(criterion=>{const row=selected.result.criteria.find(row=>row.id===criterion.id)!;return {id:criterion.id,text:criterion.text,status:"passed" as const,reason:row.reason,evidence:[...row.evidence]};})};
        c.status="resolved";v.disposition="verified";v.stale=false;v.completionFailures=0;r.state="verified";r.settled=true;delete r.attention;delete v.nextAttemptAt;
        verificationEvent(u,c,"verified",now());
      });
    }catch{
      await update((u,c)=>{
        const v=c.verification!,r=c.response!;v.completionFailures=(v.completionFailures??0)+1;v.goalStatus=goal.goal.status;v.disposition="needs_human";
        r.attention="authority_unavailable";c.status="needs_human";release(c,15000);
        if(v.completionFailures>=3){v.state="ended";r.state="needs_human";delete v.nextAttemptAt;}
        verificationEvent(u,c,"verification_attention",now());
      });
    }
  };
}

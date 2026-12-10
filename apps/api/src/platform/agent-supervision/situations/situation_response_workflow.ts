import type {PlatformAgentProjectResourceFilters,PlatformAgentStudioService} from "../../agents/platform_agent_contract.js";
import type {AgentGoalRepository} from "../goals/supervisor_repository.js";
import type {AgentSupervisionOptions} from "../goals/supervisor_contracts.js";
import type {AgentSituationRepository,SituationCaseState,SituationUnit} from "./situation_contracts.js";
import type {SituationResponseState} from "./situation_response_contracts.js";
import type {ActionResponseReceipt} from "../../../actions/proposals/action_response_preparation_contract.js";
import {restoreGoalAuthority,restoreSupervisionAuthority} from "../goals/supervisor_authority.js";
import {selectedResponseCandidate} from "../goals/supervisor_response_candidates.js";
import {claimSituationResponse,responseClaimValid,responseEvent} from "./situation_response_state.js";
import {createSituationActionEvidenceAuthority,situationActionEvidenceReference} from "./situation_action_evidence.js";
import {requestSituationVerification} from "./situation_verification_model.js";

type Attention=NonNullable<SituationResponseState["attention"]>;

/** Durable proposal saga. Only the Action port can prepare/create/withdraw; no model owns these transitions. */
export function createSituationResponseWorkflow(namespace:string,repo:AgentSituationRepository,goals:AgentGoalRepository,
  agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions,now:()=>Date=()=>new Date()){
  const actions=options.situationResponsePreparation,evidence=createSituationActionEvidenceAuthority(namespace,goals,repo,agents,options,now);
  async function reconcileCase(initial:SituationCaseState,isCurrent:()=>boolean){
    const claim=await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>isCurrent()?claimSituationResponse(u,initial.caseId,now()):undefined);
    if(!claim)return;
    const update=async(fn:(u:SituationUnit,c:SituationCaseState,r:SituationResponseState)=>void)=>repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>{
      const c=u.cases.get(initial.caseId),r=c?.response;
      if(isCurrent()&&c&&responseClaimValid(r,claim,now())){fn(u,c,r!);return true;}return false;
    });
    const release=(r:SituationResponseState)=>{delete r.leaseToken;delete r.leaseUntil;r.nextAttemptAt=new Date(now().getTime()+2000).toISOString();};
    const attention=async(reason:Attention,stopped=false)=>update((u,c,r)=>{
      r.state=stopped?"stopped":"needs_human";r.attention=reason;r.settled=!r.createAttempted;
      if(!["stopping","stopped","dismissed"].includes(c.status))c.status="needs_human";
      release(r);delete r.nextAttemptAt;responseEvent(u,c.caseId,stopped?"response_stopped":"response_attention",now());
    });
    const outcome=async(receipt:ActionResponseReceipt,cancel=false)=>update((u,c,r)=>{
      r.proposalId=receipt.proposalId;r.proposalStatus=receipt.status;r.failures=0;delete r.attention;
      if(receipt.status==="withdrawn"||receipt.status==="rejected"){
        r.state="stopped";r.settled=true;
      }else if(cancel){
        r.state="stopped";r.attention="execution_requires_review";r.settled=false;
      }else if(receipt.status==="executed"||receipt.status==="failed"||receipt.status==="reverted"){
        r.state="needs_human";r.attention=receipt.status==="executed"?"verification_pending":"execution_requires_review";r.settled=false;
      }else r.state="prepared";
      if(!["stopping","stopped","dismissed"].includes(c.status))c.status="needs_human";
      release(r);if(r.state!=="prepared")delete r.nextAttemptAt;
      responseEvent(u,c.caseId,r.state==="prepared"?"response_prepared":r.state==="stopped"?"response_stopped":"response_attention",now());
    });
    const verifyExecuted=async(receipt:ActionResponseReceipt,c:SituationCaseState)=>{
      const plan=c.investigation!.grant!.responsePreparation!,r=c.response!;
      if(!await update((u,c,r)=>{if(r.state!=="verification_pending"||r.proposalStatus!=="executed"){
        r.proposalId=receipt.proposalId;r.proposalStatus="executed";r.state="verification_pending";r.attention="verification_pending";
        responseEvent(u,c.caseId,"response_attention",now());}}))return;
      if(!actions?.readExecutionReceipt){await attention("execution_requires_review");return;}
      const access=(await restoreSupervisionAuthority(c,{credential:c.investigation!.grant!.credential},options)).objectAccess!;
      const execution=await actions.readExecutionReceipt(c,plan.action,r.prepared!,r.origin!,access);
      if(!execution){await attention("execution_requires_review");return;}
      await update((u,c,r)=>{
        if(!requestSituationVerification(u,c.caseId,execution,now())){
          u.state.monitor.nextCheckAt=new Date(Math.min(Date.parse(u.state.monitor.nextCheckAt),now().getTime())).toISOString();
          r.state="verification_pending";r.attention="verification_pending";
        }
        release(r);if(r.state==="verifying")delete r.nextAttemptAt;
      });
    };
    try{
      const state=await repo.read(namespace,initial,initial.monitorId),c=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId),r=c?.response;
      if(!state||!c||!r||!responseClaimValid(r,claim,now())||!isCurrent())return;
      const plan=c.investigation?.grant?.responsePreparation;
      if(!actions||!plan||plan.id!==r.id){await attention("planning_unavailable",r.state==="canceling");return;}
      if(r.state==="canceling"){
        if(!r.createAttempted){await update((u,c,r)=>{r.state="stopped";r.settled=true;release(r);delete r.nextAttemptAt;responseEvent(u,c.caseId,"response_stopped",now());});return;}
        const access=(await restoreSupervisionAuthority(c,{credential:r.stopCredential??c.investigation!.grant!.credential},options)).objectAccess!;
        const receipt=await actions.find(c,plan.action,r.prepared!,r.origin!,access);
        // Absence cannot settle an uncertain in-flight create. A late draft is still fenced by this stopped response.
        if(!receipt){await attention("proposal_creation_unknown",true);return;}
        if(["withdrawn","rejected","executed","failed","reverted"].includes(receipt.status)){await outcome(receipt,true);return;}
        await outcome(await actions.withdraw(c,plan.action,r.prepared!,r.origin!,"Situation response was stopped or its source/authority changed",access),true);return;
      }
      const goal=await goals.read(namespace,c,r.goalId);
      if(r.state==="planning"){
        if(!goal||c.investigation?.state!=="ended"||goal.goal.status!=="completed"){
          if(c.investigation?.state==="failed"||goal&&["blocked","stopped","waiting_for_user"].includes(goal.goal.status))await attention("planning_unavailable");
          else await update((_u,_c,r)=>release(r));return;
        }
        const selected=selectedResponseCandidate(goal),origin=situationActionEvidenceReference(goal,selected.assignment.id),access=(await restoreGoalAuthority(goal,options)).objectAccess!;
        await evidence.authorize(origin,access,"act");
        const prepared=await actions.prepare(c,plan.action,`situation-response:${r.id}`,{question:selected.candidate.rationale,parameters:selected.candidate.parameters,
          ...(selected.candidate.savedObjectSetId?{savedObjectSetId:selected.candidate.savedObjectSetId}:{})},access);
        await evidence.authorize(origin,access,"act");
        await update((u,c,r)=>{
          if(c.lastEvidenceSeq!==origin.evidenceSeq||c.digest!==origin.evidenceDigest)return;
          r.prepared=structuredClone(prepared);r.origin=structuredClone(origin);r.evidenceSeq=origin.evidenceSeq;r.state="preparing";r.failures=0;
          release(r);responseEvent(u,c.caseId,"response_preparing",now());
        });return;
      }
      if(!goal||!r.prepared||!r.origin){await attention("proposal_validation_failed");return;}
      const access=(await restoreGoalAuthority(goal,options)).objectAccess!;
      const existing=await actions.find(c,plan.action,r.prepared,r.origin,access);
      if(existing?.status==="executed"){await verifyExecuted(existing,c);return;}
      if(existing&&["withdrawn","rejected","executed","failed","reverted"].includes(existing.status)){await outcome(existing);return;}
      try{await evidence.authorize(r.origin,access,"act");}
      catch{await update((u,c,r)=>{r.state="canceling";r.attention="source_changed";release(r);responseEvent(u,c.caseId,"response_attention",now());});return;}
      if(existing){
        if(r.state==="prepared"&&r.proposalStatus===existing.status)await update((_u,_c,r)=>release(r));else await outcome(existing);
        return;
      }
      if(r.state==="prepared"){await attention("proposal_creation_unknown");return;}
      const admitted=await update((_u,_c,r)=>{if(r.state==="preparing")r.createAttempted=true;});
      if(!admitted||!isCurrent())return;
      await outcome(await actions.create(c,plan.action,r.prepared,r.origin,access));
    }catch(error){
      const latest=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId),r=latest?.response;
      if(!r||!responseClaimValid(r,claim,now())||!isCurrent())return;
      if(r.state==="verification_pending"){
        await attention((error as {status?:number}).status===422?"verification_budget":"authority_unavailable");return;
      }
      if(r.state==="canceling"){await attention("proposal_withdrawal_unavailable",true);return;}
      if(!r.createAttempted){await attention((error as {status?:number}).status===422?"proposal_validation_failed":"authority_unavailable");return;}
      await update((u,c,r)=>{
        r.failures=(r.failures??0)+1;
        if(r.failures>=3){r.state="needs_human";r.attention="proposal_creation_unknown";r.settled=false;responseEvent(u,c.caseId,"response_attention",now());}
        release(r);r.nextAttemptAt=new Date(now().getTime()+15000).toISOString();
      });
    }
  }
  return {reconcile:async(filters:PlatformAgentProjectResourceFilters,isCurrent:()=>boolean=()=>true)=>{
    if(!filters.organizationId||!filters.spaceId||options.supervisionEnabled===false)return;
    const cases=await repo.workingCases(namespace,{organizationId:filters.organizationId,spaceId:filters.spaceId,projectId:filters.projectId},20,now().toISOString());
    for(const c of cases)if(c.response&&isCurrent())await reconcileCase(c,isCurrent);
  }};
}

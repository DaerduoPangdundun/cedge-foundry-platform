import type { AgentGoalState, AgentGoalRepository } from "../goals/supervisor_repository.js";
import type { PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentSupervisionOptions } from "../goals/supervisor_contracts.js";
import type { AgentSituationRepository, SituationCaseState } from "./situation_contracts.js";
import { controlGoal } from "../goals/supervisor_commands.js";
import { situationInvestigationGoal } from "./situation_work_model.js";
import { createSituationWorkGate } from "./situation_work_gate.js";
import { activateSituationWork, claimSituationWork, finishSituationWork } from "./situation_work_transitions.js";
import { agentPublicationDigest } from "../../agents/platform_agent_contract.js";
import type { SituationWorkKind } from "./situation_work_contracts.js";
import { applySituationAssessmentDecision } from "./situation_assessment_decision.js";
import { deliverSituationObservation } from "./situation_observation_delivery.js";
import {createSituationVerificationCompletion} from "./situation_verification_completion.js";
import {situationEvidenceSourceForSubject} from "./situation_evidence_source.js";
import {installSupervisorPlan} from "../goals/supervisor_router.js";

/** Cross-aggregate saga: durable Case mandate -> draft Goal -> linked Case -> executable Goal. */
export function createSituationWorkflow(namespace:string,repo:AgentSituationRepository,goals:AgentGoalRepository,agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions,now:()=>Date=()=>new Date()) {
  const gate=createSituationWorkGate(namespace,repo,agents,options);
  const completeVerification=createSituationVerificationCompletion(namespace,repo,agents,options,now);
  const same=(expected:AgentGoalState,actual:AgentGoalState)=>expected.goal.goalId===actual.goal.goalId
    &&agentPublicationDigest(expected.authority)===agentPublicationDigest(actual.authority);

  function activateGoal(state:AgentGoalState,kind:SituationWorkKind){
    if(state.goal.status!=="draft")return;
    const context=state.authority.caseContext;
    const task=context&&kind==="investigation"&&!context.impactAnalysis&&!context.responsePreparation&&!context.policyDecision
      &&state.authority.caseBinding?.mode==="read_only"&&state.authority.reportProtocol==="business_work_report_v1"
      &&state.authority.allowedToolNames?.length===0&&!state.goal.specialists?.length&&state.goal.inputSeq===0
      ?situationEvidenceSourceForSubject(options.situationEvidenceSources,context.source,context.subject)?.investigationTask:undefined;
    controlGoal(state,"resume",state.goal.revision);
    if(!task||state.goal.objective!==task.objective||state.goal.criteria.length!==task.criteria.length||
       state.goal.criteria.some((criterion,index)=>criterion.inferred||criterion.text!==task.criteria[index]))return;
    installSupervisorPlan(state,{id:"native-source",inputSeq:0},{reason:"Installed the host plan for the exact source investigation",
      tasks:[{id:"review",title:task.title,instruction:task.instruction,dependencies:[],resources:[]}]});
  }

  async function reconcileCase(initial:SituationCaseState,isCurrent:()=>boolean,kind:SituationWorkKind) {
    const claim=await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>isCurrent()?claimSituationWork(u,initial.caseId,now(),kind):undefined);
    if(!claim)return;
    try{
      const monitor=await repo.read(namespace,initial,initial.monitorId),c=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId);
      if(!monitor||!c?.[kind]||c[kind]!.id!==claim.id)return;
      const template=situationInvestigationGoal(monitor,c,kind);
      // Also materialize this stable draft when canceling. An uncertain earlier create can only find this same stopped Goal.
      let goal=await goals.create(namespace,template,claim.id);
      if(!same(template,goal))throw new Error("Investigation Goal authority differs from its sealed mandate");
      if(!isCurrent())return;
      const current=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId),latest=await repo.read(namespace,initial,initial.monitorId);
      if(!current?.[kind]||current[kind]!.id!==claim.id||!latest)return;
      if(current[kind]!.state==="canceling"||latest.monitor.status==="stopped"){
        await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>{
          const value=u.cases.get(initial.caseId)!,i=value[kind]!;
          if(i.id===claim.id&&u.state.monitor.status==="stopped"){i.state="canceling";value.status="stopping";value.pendingFinalStatus="stopped";}
        });
        if(!["stopped","completed"].includes(goal.goal.status))await goals.change(namespace,goal.goal,goal.goal.goalId,s=>{
          if(!["stopped","completed","stopping"].includes(s.goal.status))controlGoal(s,"stop",s.goal.revision);
        });
      }else if(current[kind]!.state==="pending"&&latest.monitor.status==="active"){
        if(!await gate.admissible(template))throw new Error("Investigation authority or current subject is unavailable");
        const activated=await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>isCurrent()?activateSituationWork(u,initial.caseId,claim,now()):false);
        if(activated)await goals.change(namespace,goal.goal,goal.goal.goalId,s=>activateGoal(s,kind));
      }else if(current[kind]!.state==="active"&&goal.goal.status==="draft"&&await gate.allowed(template)){
        // Recover a crash between linked-Case commit and draft activation.
        await goals.change(namespace,goal.goal,goal.goal.goalId,s=>activateGoal(s,kind));
      }
      goal=(await goals.read(namespace,goal.goal,goal.goal.goalId))!;
      if(kind!=="assessment"&&isCurrent()&&(kind==="verification"?["active","reviewing"]:["active"]).includes(goal.goal.status)
        &&(kind==="verification"||goal.tickets.some(t=>t.report?.status==="waiting"&&t.report.waitingFor?.kind==="case_observation"))&&await gate.allowed(goal)){
        // A receipt can wake only an explicitly waiting task; execution rechecks its live gate.
        const observation=await repo.readCase(namespace,initial,initial.monitorId,initial.caseId);
        const source=await repo.read(namespace,initial,initial.monitorId);
        if(observation&&source&&(kind==="verification"||goal.tickets.some(t=>t.report?.waitingFor?.kind==="case_observation"
          &&observation.lastEvidenceSeq>(t.report.waitingEvidenceSeq??goal.authority.caseBinding!.evidenceSeq))))await goals.change(namespace,goal.goal,goal.goal.goalId,s=>{
          if(isCurrent())deliverSituationObservation(s,source,observation);
        });
        goal=(await goals.read(namespace,goal.goal,goal.goal.goalId))!;
      }
      if(kind==="verification"&&isCurrent()){await completeVerification(initial,claim,goal,isCurrent);return;}
      if(isCurrent())await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>{
        const active=u.cases.get(initial.caseId)?.[kind]?.state==="active";
        finishSituationWork(u,initial.caseId,claim,goal.goal.status,now(),false,goal.assignments.some(a=>a.usageState==="unknown"));
        if(kind==="assessment"&&active)applySituationAssessmentDecision(u,initial.caseId,claim.id,goal,now());
      });
    }catch{
      if(isCurrent())await repo.change(namespace,initial,initial.monitorId,[initial.caseId],u=>finishSituationWork(u,initial.caseId,claim,undefined,now(),true));
    }
  }
  return {
    gate,
    reconcile:async(filters:PlatformAgentProjectResourceFilters,isCurrent:()=>boolean=()=>true)=>{
      if(!filters.organizationId||!filters.spaceId||options.supervisionEnabled===false)return;
      const scope={organizationId:filters.organizationId,spaceId:filters.spaceId,projectId:filters.projectId};
      const cases=await repo.workingCases(namespace,scope,20,now().toISOString());let index=0;
      await Promise.all(Array.from({length:Math.min(4,cases.length)},async()=>{while(index<cases.length&&isCurrent()){
        const c=cases[index++]!;for(const kind of ["assessment","investigation","verification"] as const)if(c[kind])await reconcileCase(c,isCurrent,kind);
      }}));
    }
  };
}

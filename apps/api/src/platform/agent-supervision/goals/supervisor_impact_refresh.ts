import type {AgentGoalRepository,AgentGoalState} from "./supervisor_repository.js";
import type {AgentSupervisionOptions} from "./supervisor_contracts.js";
import type {SituationExecutionGate} from "../situations/situation_work_contracts.js";
import {selectedImpactReport,impactSnapshotReadable} from "./supervisor_impact_evidence.js";
import {restoreGoalAuthority} from "./supervisor_authority.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {addGoalInput,invalidateTickets} from "./supervisor_inbox.js";
import {activeAssignment,goalEvent} from "./supervisor_model.js";
import {controlGoal} from "./supervisor_commands.js";

/** A dependency observation invalidates existing work, never renews its authority or budget. */
export function createImpactRefresh(namespace:string,repo:AgentGoalRepository,options:AgentSupervisionOptions,gate:SituationExecutionGate){
  return async(state:AgentGoalState)=>{
    if(!state.authority.impactAnalysis||!["active","reviewing"].includes(state.goal.status)||!state.tickets.some(t=>t.revision===state.goal.revision&&t.report?.impactAnalysis&&t.status==="ready"))return false;
    const selected=selectedImpactReport(state),old=digest(selected.evidence);
    try{
      const authority=await restoreGoalAuthority(state,options),source=await gate.currentSource?.(state);
      if(!source||!options.situationImpactReader||!authority.objectAccess)throw Error();
      const snapshot=await options.situationImpactReader.snapshot(state.goal,selected.analysis,authority.objectAccess);
      if(!impactSnapshotReadable(selected.evidence.snapshot,snapshot)||!await options.situationImpactReader.readable(state.goal,selected.evidence.readAccess,authority.objectAccess))throw Error();
      const changedSource=source.evidenceSeq!==selected.evidence.evidenceSeq||source.evidenceDigest!==selected.evidence.evidenceDigest;
      let changedNative=false;
      if(!changedSource&&digest(snapshot)===digest(selected.evidence.snapshot)){
        try{await options.situationImpactReader.qualify({...state.goal,...selected.evidence.executionAgent},selected.analysis,authority.objectAccess,selected.evidence.readReceipts.map(row=>({name:row.name,resultId:row.resultId,resultSha256:row.sha256})),snapshot);}
        catch(error){if([404,409].includes((error as {status?:number})?.status??0))changedNative=true;else throw error;}
        if(!changedNative)return false;
      }
      return repo.change(namespace,state.goal,state.goal.goalId,current=>{
        const ticket=current.tickets.find(t=>t.id===selected.ticket.id);
        if(!["active","reviewing"].includes(current.goal.status)||!ticket?.report?.impactEvidence||digest(ticket.report.impactEvidence)!==old)return false;
        const binding=current.authority.caseBinding!,id=`impact-observation:${digest([current.goal.goalId,ticket.id,old,source,digest(snapshot)])}`;
        const input=addGoalInput(current,{id,eventKey:id,source:"event",contextOnly:true,ticketId:ticket.id,text:JSON.stringify({
          kind:changedSource?"business_situation_observation_reference":"business_impact_dependency_observation",monitorId:binding.monitorId,caseId:binding.caseId,
          ...source,dependencyDigest:digest(snapshot),instruction:"Read current published Objects and relationships again under the existing mandate. This observation grants no new permission or budget."})});
        if(changedSource)input.caseObservation={monitorId:binding.monitorId,caseId:binding.caseId,evidenceSeq:source.evidenceSeq};
        invalidateTickets(current,[ticket.id]);current.goal.status="active";delete current.goal.attention;
        for(const a of current.assignments)if(a.role==="reviewer"&&a.revision===current.goal.revision){if(activeAssignment(a))a.restartRequested=true;else if(a.status==="pending")a.status="canceled";}
        goalEvent(current,"impact.evidence_changed",`Recheck existing task ${ticket.id} within its original budget`);return true;
      });
    }catch{
      await repo.change(namespace,state.goal,state.goal.goalId,current=>{
        if(["active","reviewing"].includes(current.goal.status)){controlGoal(current,"pause",current.goal.revision);current.goal.attention="Impact evidence requires current source access; inspect before resuming.";}
      });return true;
    }
  };
}

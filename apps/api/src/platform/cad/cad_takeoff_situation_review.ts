import {z} from "zod";
import type {AgentGoalBusinessSource} from "#shared/agents";
import type {PlatformAgentStudioService} from "../agents/platform_agent_contract.js";
import {situationCaseId} from "../agent-supervision/platform_agent_supervision_storage.js";
import {SITUATION_NATIVE_EVIDENCE_READ} from "../agent-supervision/platform_agent_supervision.js";
import {CAD_INVENTORY_SITUATION_APPLICATION,CAD_INVENTORY_SITUATION_SUBJECT} from "./cad_inventory_situation_observation.js";
import {cadTakeoffReviewProfileSchema,type CadTakeoffReviewPort} from "./cad_takeoff_review_state.js";

const id=z.string().trim().min(1).max(200);
const profilesSchema=z.array(z.strictObject({organizationId:id,spaceId:id,projectId:id,...cadTakeoffReviewProfileSchema.shape})).max(16);
export type CadTakeoffReviewProfiles=z.infer<typeof profilesSchema>;
const key=(value:{organizationId:string;spaceId:string;projectId:string})=>JSON.stringify([value.organizationId,value.spaceId,value.projectId]);

export function configuredCadTakeoffReviewProfiles(raw=process.env.PLATFORM_CAD_TAKEOFF_REVIEW_PROFILES_JSON):CadTakeoffReviewProfiles {
  if(!raw?.trim())return [];
  try{
    const profiles=profilesSchema.parse(JSON.parse(raw));
    if(new Set(profiles.map(key)).size!==profiles.length)throw Error("Duplicate project");
    return profiles;
  }catch{throw Error("PLATFORM_CAD_TAKEOFF_REVIEW_PROFILES_JSON must bind one published review Agent per exact tenant and project");}
}

export const CAD_TAKEOFF_INVESTIGATION_TASK = {
  objective:"Review authorized native drawing quantities, measurement limits and outstanding installation quantities and rates.",
  criteria:[
    "Reconcile measured and unresolved records or layer candidates with units. For duct supplements reconcile initial, confirmed and remaining metres.",
    "Cite the read receipt and missing coverage. For component issues give a floor, original handle and evidence needed.",
  ],
  title:"Inspect native drawing quantities",
  instruction:"Give one finding per criterion and up to two missing inputs. Report duct elbow, tee and straight counts and metres, checked handles and duplicates. Report direct, inferred and unresolved refrigerant lengths and conditional sizing. Name unconfirmed reference sheets when reporting material quantities.",
} as const;

/** Configured, published Agent only; the submitter's exact current authority still governs every read. */
export function createCadTakeoffSituationReview(agents:()=>PlatformAgentStudioService|undefined,profiles:CadTakeoffReviewProfiles):CadTakeoffReviewPort{
  const byProject=new Map(profiles.map(({agentId,resourceId,...scope})=>[key(scope),{agentId,resourceId}]));
  const binding=(job:Parameters<CadTakeoffReviewPort["advance"]>[0])=>({
    applicationId:CAD_INVENTORY_SITUATION_APPLICATION,applicationVersion:1,applicationResourceId:job.resourceId,
    applicationResourceType:"upload-files",objectSetId:job.jobId,intervalMs:60_000,
  });
  const filters=(job:Parameters<CadTakeoffReviewPort["advance"]>[0],profile:z.infer<typeof cadTakeoffReviewProfileSchema>)=>({
    organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId,actor:job.actor,resourceId:profile.resourceId,resourceType:"runtime-agent" as const,
  });
  const matches=(source:AgentGoalBusinessSource,job:Parameters<CadTakeoffReviewPort["advance"]>[0])=>
    source.applicationId===CAD_INVENTORY_SITUATION_APPLICATION&&source.applicationVersion===1&&source.objectSetId===job.jobId&&
    source.applicationResourceId===job.resourceId&&source.applicationResourceType==="upload-files";
  return {
    profile:scope=>byProject.get(key(scope)),
    async advance(job,review,authority){
      const {agentId}=review.profile,filter={...filters(job,review.profile),actorGroups:authority.principal?.groups};
      const studio=agents(),supervision=studio?.supervision,situations=supervision?.situations;
      if(!studio||!supervision||!situations)return {state:"unavailable"};
      if(!review.monitorId){
        const draft=await studio.get(agentId,filter);
        if(!draft||draft.status!=="published"||draft.toolNames.length||draft.objectSetIds.length||
          draft.publishSettings?.knowledgeSources?.length||draft.publishSettings?.retrievalContexts?.length)return {state:"unavailable"};
        const {monitor}=await situations.create(agentId,filter,{name:"CAD takeoff source review",objective:CAD_TAKEOFF_INVESTIGATION_TASK.objective,
          source:binding(job),clientRequestId:`cad-takeoff:${job.jobId}:${job.attempt}`,maxCases:1,maxEvidencePerCase:10,
          investigationCriteria:[...CAD_TAKEOFF_INVESTIGATION_TASK.criteria],
          investigationBudget:{maxProviderCalls:6,maxTotalTokens:65_000,maxWorkers:1,maxDurationMs:240_000}},authority);
        if(!matches(monitor.source,job))return {state:"unavailable"};
        return {state:"pending",monitorId:monitor.monitorId};
      }
      const monitorId=review.monitorId,{monitor}=await situations.get(agentId,monitorId,filter);
      if(!matches(monitor.source,job))return {state:"unavailable"};
      if(monitor.status!=="active"&&!review.goalId)return {state:"unavailable"};
      if(!monitor.caseCount)return {state:"pending"};
      const caseId=situationCaseId(monitorId,{objectTypeId:CAD_INVENTORY_SITUATION_SUBJECT,objectId:`${job.resourceId}/${job.jobId}`});
      const current=(await situations.getCase(agentId,monitorId,caseId,filter,authority)).case;
      if(!current.visible)return {state:"pending"};
      const requestId=`cad-takeoff-review:${job.jobId}:${job.attempt}`;
      const work=current.investigation??(monitor.status==="active"?(await situations.investigate(agentId,monitorId,caseId,filter,
        {requestId,expectedRevision:current.revision},authority)).case.investigation:undefined);
      const goalId=work?.goalId;
      if(!goalId||work?.clientRequestId!==requestId||work.stale||review.goalId&&review.goalId!==goalId)return {state:"unavailable"};
      if(!review.goalId||work.state==="pending")return {state:"pending",goalId};
      if(["blocked","budget_exhausted","waiting_for_user","stopped"].includes(work.goalStatus??"")||work.state==="failed")
        return {state:"unavailable",goalId};
      if(work.goalStatus!=="completed")return {state:"pending",goalId};
      const {view}=await supervision.get(agentId,goalId,filter,authority);
      if(view.redacted)return {state:"pending",goalId};
      if(view.goal.status==="completed"){
        const sourceReceipt=view.tickets.some(ticket=>ticket.report?.evidence.includes(`run:${ticket.report.runId}/tool:${SITUATION_NATIVE_EVIDENCE_READ}`));
        return {state:sourceReceipt&&view.goal.criteria.every(criterion=>criterion.status==="passed")?"reviewed":"unavailable",goalId};
      }
      return {state:"pending",goalId};
    },
    async stop(job,review){
      const situations=agents()?.supervision?.situations;if(!situations||!review.monitorId)return;
      const {agentId}=review.profile,filter=filters(job,review.profile);
      const {monitor}=await situations.get(agentId,review.monitorId,filter);
      if(monitor.status!=="stopped"&&matches(monitor.source,job))
        await situations.command(agentId,monitor.monitorId,filter,{command:"stop",expectedRevision:monitor.revision,reason:"CAD takeoff review concluded"});
    },
  };
}

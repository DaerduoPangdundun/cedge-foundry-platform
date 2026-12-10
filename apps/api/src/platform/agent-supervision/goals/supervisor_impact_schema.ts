import {z} from "zod";
import type {AgentSituationImpactAnalysis,AgentGoalAssignment} from "#shared/agents";
import type {AgentGoalState} from "./supervisor_repository.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";
import {IMPACT_LIMITS,IMPACT_READ_TOOLS,impactObjectKey} from "../situations/situation_impact_contracts.js";

const identifier=z.string().trim().min(1).max(200),id=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),text=z.string().trim().min(1).max(700);
const object=z.strictObject({objectTypeId:identifier,objectId:identifier}),refs=z.array(z.string().trim().min(1).max(512)).min(1).max(8);
export const impactAnalysisSchema=z.strictObject({version:z.literal(1),subject:object,coverage:z.enum(["bounded","partial"]),limitations:z.array(text).max(6),
  observations:z.array(z.strictObject({object,propertyId:identifier,value:z.union([z.string().max(700),z.number().finite(),z.boolean(),z.null()]),evidence:refs})).min(1).max(8),
  affected:z.array(z.strictObject({id,object,impact:text,severity:z.enum(["low","medium","high","critical"]),certainty:z.enum(["observed","predicted"]),
    path:z.array(z.strictObject({linkTypeId:identifier,direction:z.enum(["outgoing","incoming"]),target:object})).min(1).max(IMPACT_LIMITS.maxDepth),evidence:refs})).max(IMPACT_LIMITS.maxAffected),
  options:z.array(z.strictObject({id,title:z.string().trim().min(1).max(200),affectedIds:z.array(id).min(1).max(IMPACT_LIMITS.maxAffected),expectedEffect:text,
    preconditions:z.array(z.string().trim().min(1).max(300)).max(4),tradeoffs:z.array(z.string().trim().min(1).max(300)).max(4),evidence:refs})).max(IMPACT_LIMITS.maxOptions)
}).superRefine((a,ctx)=>{
  const bad=(message:string)=>ctx.addIssue({code:"custom",message});
  if(new Set(a.affected.map(row=>row.id)).size!==a.affected.length||new Set(a.affected.map(row=>impactObjectKey(row.object))).size!==a.affected.length||new Set(a.options.map(row=>row.id)).size!==a.options.length)bad("Impact and option identities must be unique");
  if(a.coverage==="partial"&&!a.limitations.length||!a.affected.length&&a.coverage!=="partial")bad("Missing impact evidence requires explicit partial coverage and limitations");
  for(const row of a.affected){const objects=[a.subject,...row.path.map(step=>step.target)];
    if(impactObjectKey(row.path.at(-1)!.target)!==impactObjectKey(row.object)||new Set(objects.map(impactObjectKey)).size!==objects.length)bad("A dependency path must reach its affected Object without a cycle");}
  if(a.options.some(row=>new Set(row.affectedIds).size!==row.affectedIds.length||row.affectedIds.some(id=>!a.affected.some(affected=>affected.id===id))))bad("Options may reference only this report's affected Objects");
  const objects=new Set([a.subject,...a.affected.flatMap(row=>row.path.map(step=>step.target))].map(impactObjectKey));
  if(!a.observations.some(row=>impactObjectKey(row.object)===impactObjectKey(a.subject))||a.observations.some(row=>!objects.has(impactObjectKey(row.object)))
    ||new Set(a.observations.map(row=>JSON.stringify([impactObjectKey(row.object),row.propertyId]))).size!==a.observations.length)bad("Observed values must belong to exact dependency Objects and include the Case subject");
});
export function impactFail(message:string,status=422):never{throw new PlatformAgentError(message,status);}
export function validateImpactAssignment(state:AgentGoalState,a:AgentGoalAssignment,analysis:AgentSituationImpactAnalysis){
  const p=state.authority.impactAnalysis,b=state.authority.caseBinding;
  const specialist=state.goal.specialists?.find(s=>s.id===a.specialistId);
  if(!p||!b||b.kind==="assessment"||b.kind==="verification"||state.authority.responsePreparation||a.role!=="worker"||a.specialistId!==p.specialistId
    ||!specialist?.capabilities.includes("business_impact_analysis")||specialist.toolNames.length!==IMPACT_READ_TOOLS.length||IMPACT_READ_TOOLS.some(name=>!specialist.toolNames.includes(name)||!state.authority.allowedToolNames?.includes(name))
    ||impactObjectKey(analysis.subject)!==impactObjectKey(state.authority.caseContext!.subject))impactFail("Impact report escaped the selected published specialist or original Case mandate");
}
export function normalizeImpactReferences(analysis:AgentSituationImpactAnalysis,normalize:(refs:string[])=>string[]):AgentSituationImpactAnalysis {
  return {...analysis,observations:analysis.observations.map(row=>({...row,evidence:normalize(row.evidence)})),affected:analysis.affected.map(row=>({...row,evidence:normalize(row.evidence)})),options:analysis.options.map(row=>({...row,evidence:normalize(row.evidence)}))};
}
export function observedImpactFacts(analysis:AgentSituationImpactAnalysis){return analysis.observations.map(row=>({text:JSON.stringify({object:{objectTypeId:row.object.objectTypeId,objectId:row.object.objectId},propertyId:row.propertyId,value:row.value}),evidence:[...row.evidence]}));}

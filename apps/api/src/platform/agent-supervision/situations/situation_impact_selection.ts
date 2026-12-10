import {z} from "zod";
import type {AgentSituationImpactSelection,AgentGoalScope} from "#shared/agents";
import type {AgentGoalRepository} from "../goals/supervisor_repository.js";
import type {AgentSupervisionOptions} from "../goals/supervisor_contracts.js";
import type {SituationCaseState,SituationMonitorState} from "./situation_contracts.js";
import type {SituationImpactOption} from "./situation_impact_contracts.js";
import type {PlatformAgentOperationContext} from "../../agents/platform_agent_contract.js";
import {selectedImpactReport,impactEvidenceSchema,impactSnapshotReadable} from "../goals/supervisor_impact_evidence.js";
import {impactAnalysisSchema,impactFail} from "../goals/supervisor_impact_schema.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {impactObjectKey} from "./situation_impact_contracts.js";

const id=z.string().trim().min(1).max(256),prepared=new WeakSet<object>();
export const impactSelectionSchema=z.strictObject({goalId:id,assignmentId:id,runId:id,optionId:z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)});
export function validateImpactOption(value:SituationImpactOption){
  if(!value||!impactSelectionSchema.safeParse({goalId:value.goalId,assignmentId:value.assignmentId,runId:value.runId,optionId:value.optionId}).success
    ||!impactAnalysisSchema.safeParse(value.analysis).success||!impactEvidenceSchema.safeParse(value.evidence).success||value.goalId!==value.evidence.goalId||value.assignmentId!==value.evidence.assignmentId
    ||value.runId!==value.evidence.runId||value.reportDigest!==value.evidence.reportDigest||value.reportDigest!==digest(value.analysis)||!value.analysis.options.some(o=>o.id===value.optionId))impactFail("Selected impact option differs from its exact sealed report",409);
}
export function assertPreparedImpactOption(value:SituationImpactOption|undefined){if(!value||!prepared.has(value))impactFail("Selected impact data has not passed current host source checks");validateImpactOption(value!);}
export async function assertImpactOptionCurrent(scope:AgentGoalScope,value:SituationImpactOption,options:AgentSupervisionOptions,context:PlatformAgentOperationContext,mode:"read"|"act"="act"){
  validateImpactOption(value);if(!options.situationImpactReader||!context.objectAccess?.principal?.id)impactFail("Selected impact source authority is unavailable",403);
  const current=await options.situationImpactReader.snapshot({...scope,actor:context.objectAccess.principal.id},value.analysis,context.objectAccess);
  if(!impactSnapshotReadable(value.evidence.snapshot,current)||!await options.situationImpactReader.readable({...scope,actor:context.objectAccess.principal.id},value.evidence.readAccess,context.objectAccess))impactFail("Selected impact evidence is no longer readable",403);
  if(mode==="act"&&digest(current)!==digest(value.evidence.snapshot))impactFail("Selected impact dependencies changed; obtain a fresh analysis",409);
  if(mode==="act")await options.situationImpactReader.qualify({...scope,...value.evidence.executionAgent},value.analysis,context.objectAccess,value.evidence.readReceipts.map(row=>({name:row.name,resultId:row.resultId,resultSha256:row.sha256})),current);
}
export async function resolveSituationImpactOption(namespace:string,goals:AgentGoalRepository,state:SituationMonitorState,c:SituationCaseState,input:AgentSituationImpactSelection,options:AgentSupervisionOptions,context:PlatformAgentOperationContext):Promise<SituationImpactOption>{
  input=impactSelectionSchema.parse(input);const goal=await goals.read(namespace,state.monitor,input.goalId),binding=goal?.authority.caseBinding;
  if(!goal||goal.goal.status!=="completed"||!goal.authority.impactAnalysis||!binding||binding.kind==="assessment"||binding.kind==="verification"
    ||binding.monitorId!==c.monitorId||binding.caseId!==c.caseId||impactObjectKey(goal.authority.caseContext!.subject)!==impactObjectKey(c.subject))impactFail("Selected impact investigation is unavailable for this Case",404);
  const selected=selectedImpactReport(goal!);
  if(input.assignmentId!==selected.assignment.id||input.runId!==selected.report.runId||!selected.analysis.options.some(o=>o.id===input.optionId)
    ||selected.evidence.evidenceSeq!==c.lastEvidenceSeq||selected.evidence.evidenceDigest!==c.digest)impactFail("Selected impact option is stale or belongs to another report",409);
  const value:SituationImpactOption={...input,reportDigest:selected.evidence.reportDigest,analysis:structuredClone(selected.analysis),evidence:structuredClone(selected.evidence)};
  await assertImpactOptionCurrent(state.monitor,value,options,context);prepared.add(value);return value;
}
export function selectedImpactContext(value:SituationImpactOption){
  const option=value.analysis.options.find(o=>o.id===value.optionId)!;
  return {source:{goalId:value.goalId,assignmentId:value.assignmentId,runId:value.runId,optionId:value.optionId},coverage:value.analysis.coverage,limitations:value.analysis.limitations,
    option,affected:value.analysis.affected.filter(row=>option.affectedIds.includes(row.id)),instruction:"Previously reviewed data only. Read current facts; this option grants no tool, resource, approval or execution authority."};
}

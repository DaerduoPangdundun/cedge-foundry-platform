import {z} from "zod";
import type {AgentGoalAssignment,AgentSituationImpactAnalysis,AgentSituationImpactEvidence,AgentSituationImpactSnapshot,AgentWorkReportRecord} from "#shared/agents";
import type {AgentGoalState} from "./supervisor_repository.js";
import type {AgentSupervisionOptions} from "./supervisor_contracts.js";
import type {WorkerReportEvidence} from "./supervisor_reports.js";
import {impactAnalysisSchema,impactFail,normalizeImpactReferences,validateImpactAssignment} from "./supervisor_impact_schema.js";
import {IMPACT_READ_TOOLS,impactObjectKey,impactLinkKey} from "../situations/situation_impact_contracts.js";
import {situationReportEvidenceBasis} from "../situations/situation_report_evidence.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {restoreGoalAuthority} from "./supervisor_authority.js";
import {assignmentAgent} from "./supervisor_specialists.js";

const prepared=new WeakSet<object>(),hash=z.string().regex(/^[a-f0-9]{64}$/),id=z.string().trim().min(1).max(256);
const object=z.strictObject({objectTypeId:id,objectId:id});
export const impactEvidenceSchema=z.strictObject({version:z.literal("situation_impact_evidence_v1"),goalId:id,assignmentId:id,runId:id,generation:z.number().int().positive(),inputSeq:z.number().int().nonnegative(),
  evidenceSeq:z.number().int().positive(),evidenceDigest:hash,reportDigest:hash,observedAt:z.string().datetime(),snapshot:z.strictObject({
    objects:z.array(z.strictObject({object,digest:hash,valueDigest:hash,propertyIds:z.array(id).max(256)})).min(1).max(19),
    links:z.array(z.strictObject({source:object,linkTypeId:id,direction:z.enum(["outgoing","incoming"]),target:object,present:z.boolean(),digest:hash,valueDigest:hash})).max(18)}),
  readReceipts:z.array(z.strictObject({name:z.enum(IMPACT_READ_TOOLS),resultId:id,sha256:hash})).min(1).max(128),executionAgent:z.strictObject({agentId:id,resourceId:id}),
  readAccess:z.strictObject({objects:z.array(z.strictObject({object,propertyIds:z.array(id).max(256)})).min(1).max(128),queries:z.array(z.strictObject({source:object,linkTypeId:id,direction:z.enum(["outgoing","incoming"])})).max(128)})});
export const IMPACT_REPORT_STORAGE_LIMIT=64000;
export function impactReferences(analysis:AgentSituationImpactAnalysis){return [...analysis.observations,...analysis.affected,...analysis.options].flatMap(row=>row.evidence);}
function normalizeReads(e:WorkerReportEvidence){
  const known=new Map<string,string>();
  for(const call of e.tools??[])if(call.ok&&call.permission==="read"){
    const ref=`run:${e.runId}/tool:${call.name}`;known.set(call.name,ref);known.set(ref,ref);if(call.resultId)known.set(`result:${call.resultId}`,ref);
  }
  return (refs:string[])=>[...new Set(refs.map(ref=>known.get(ref)??impactFail("Impact analysis needs this Run's own successful read receipts")))];
}
export function validateStoredImpactEvidence(state:AgentGoalState,a:AgentGoalAssignment,analysis:AgentSituationImpactAnalysis,e:AgentSituationImpactEvidence){
  validateImpactAssignment(state,a,analysis);const basis=situationReportEvidenceBasis(state,a);
  const execution=assignmentAgent(state,a).filters;
  if(!impactEvidenceSchema.safeParse(e).success||e.goalId!==state.goal.goalId||e.assignmentId!==a.id||e.runId!==a.runId||e.generation!==a.generation||e.inputSeq!==a.inputSeq
    ||e.executionAgent.agentId!==execution.agentId||e.executionAgent.resourceId!==execution.resourceId
    ||e.evidenceSeq!==basis.evidenceSeq||e.evidenceDigest!==basis.evidenceDigest||e.reportDigest!==digest(analysis))impactFail("Impact witness escaped its exact Run, source delivery or normalized report");
  const objects=new Set([impactObjectKey(analysis.subject)]),edges=new Set<string>();
  for(const row of analysis.affected){let source=analysis.subject;for(const step of row.path){objects.add(impactObjectKey(step.target));edges.add(impactLinkKey({source,...step}));source=step.target;}}
  if(objects.size!==e.snapshot.objects.length||edges.size!==e.snapshot.links.length
    ||new Set(e.snapshot.objects.map(row=>impactObjectKey(row.object))).size!==objects.size
    ||new Set(e.snapshot.links.map(impactLinkKey)).size!==edges.size
    ||e.snapshot.objects.some(row=>!objects.has(impactObjectKey(row.object))||new Set(row.propertyIds).size!==row.propertyIds.length)
    ||e.snapshot.links.some(row=>!edges.has(impactLinkKey(row))||!row.present)
    ||new Set(e.readReceipts.map(row=>row.resultId)).size!==e.readReceipts.length
    ||new Set(e.readAccess.objects.map(row=>impactObjectKey(row.object))).size!==e.readAccess.objects.length
    ||e.readAccess.objects.some(row=>new Set(row.propertyIds).size!==row.propertyIds.length)
    ||new Set(e.readAccess.queries.map(row=>JSON.stringify([impactObjectKey(row.source),row.linkTypeId,row.direction]))).size!==e.readAccess.queries.length
    ||e.readAccess.queries.some(row=>!e.readAccess.objects.some(read=>impactObjectKey(read.object)===impactObjectKey(row.source)))
    ||e.snapshot.links.some(row=>!e.readAccess.queries.some(read=>impactObjectKey(read.source)===impactObjectKey(row.source)&&read.linkTypeId===row.linkTypeId&&read.direction===row.direction))
    ||e.snapshot.objects.some(row=>!e.readAccess.objects.some(read=>impactObjectKey(read.object)===impactObjectKey(row.object)&&row.propertyIds.every(key=>read.propertyIds.includes(key))))
    ||impactReferences(analysis).some(ref=>!IMPACT_READ_TOOLS.some(name=>ref===`run:${e.runId}/tool:${name}`)))impactFail("Impact witness does not cover the report's exact native Object paths");
}
/** External reads finish before the Goal transaction. Only this host can mint the acceptance token. */
export async function prepareImpactEvidence(state:AgentGoalState,a:AgentGoalAssignment,text:string,e:WorkerReportEvidence,options:AgentSupervisionOptions):Promise<AgentSituationImpactEvidence|undefined>{
  let body:Record<string,unknown>;try{body=JSON.parse(text);}catch{return;}
  if(!body?.impactAnalysis)return;
  if(body.status!=="ready"||text.length>10000)impactFail("Impact evidence requires one bounded ready report");
  const analysis=impactAnalysisSchema.parse(body.impactAnalysis);validateImpactAssignment(state,a,analysis);
  if(IMPACT_READ_TOOLS.some(name=>!e.tools?.some(call=>call.name===name&&call.ok&&call.permission==="read")))impactFail("The selected impact Agent must read current Objects and relationships in its own Run");
  const normalized=normalizeImpactReferences(analysis,normalizeReads(e)),authority=await restoreGoalAuthority(state,options);
  if(!options.situationImpactReader||!authority.objectAccess)impactFail("Published impact source reader is unavailable",503);
  const snapshot=await options.situationImpactReader.snapshot(state.goal,normalized,authority.objectAccess);
  if(snapshot.links.some(edge=>!edge.present))impactFail("A claimed dependency path is not confirmed by current published business relations");
  const target=assignmentAgent(state,a).filters,executionAgent={agentId:target.agentId,resourceId:target.resourceId};
  const reads=await options.situationImpactReader.qualify({...state.goal,...executionAgent},normalized,authority.objectAccess,(e.tools??[]).filter(call=>call.ok&&call.permission==="read"&&IMPACT_READ_TOOLS.includes(call.name as typeof IMPACT_READ_TOOLS[number])),snapshot);
  const basis=situationReportEvidenceBasis(state,a),proof:AgentSituationImpactEvidence={version:"situation_impact_evidence_v1",goalId:state.goal.goalId,assignmentId:a.id,runId:e.runId,
    generation:a.generation,inputSeq:a.inputSeq,...basis,reportDigest:digest(normalized),observedAt:new Date().toISOString(),snapshot,...reads,executionAgent};
  validateStoredImpactEvidence(state,{...a,runId:e.runId},normalized,proof);prepared.add(proof);return proof;
}
export function acceptPreparedImpactEvidence(state:AgentGoalState,a:AgentGoalAssignment,analysis:AgentSituationImpactAnalysis,e:AgentSituationImpactEvidence|undefined){
  if(!e||!prepared.has(e))impactFail("Impact analysis has no host-validated native source witness");
  validateStoredImpactEvidence(state,a,analysis,e!);return structuredClone(e!);
}
export function selectedImpactReport(state:AgentGoalState){
  const reports=state.tickets.filter(ticket=>ticket.revision===state.goal.revision&&ticket.status==="ready"&&ticket.report?.status==="ready"&&ticket.report.impactAnalysis);
  if(reports.length!==1)impactFail("Impact review requires one current selected specialist report");
  const ticket=reports[0]!,report=ticket.report!,a=state.assignments.find(a=>a.id===report.assignmentId);
  if(!a||a.status!=="completed"||a.restartRequested||a.runId!==report.runId||a.revision!==state.goal.revision||!report.impactEvidence)impactFail("Impact report lacks its exact completed specialist Run");
  validateStoredImpactEvidence(state,a!,report.impactAnalysis!,report.impactEvidence!);return {ticket,report,assignment:a!,analysis:report.impactAnalysis!,evidence:report.impactEvidence!};
}
export function impactHistoryQualified(state:AgentGoalState,a:AgentGoalAssignment){
  return !state.authority.impactAnalysis||a.role!=="worker"||!!state.tickets.find(t=>t.id===a.ticketId)?.reportHistory?.some(r=>r.assignmentId===a.id&&r.impactAnalysis&&r.impactEvidence);
}
/** Read access and freshness are different: changed values remain readable only with all original visible fields. */
export function impactSnapshotReadable(saved:AgentSituationImpactSnapshot,current:AgentSituationImpactSnapshot){
  return saved.objects.every(old=>{const row=current.objects.find(row=>impactObjectKey(row.object)===impactObjectKey(old.object));return !!row&&old.propertyIds.every(id=>row.propertyIds.includes(id));})
    &&saved.links.every(old=>current.links.some(row=>impactLinkKey(row)===impactLinkKey(old)));
}
export function impactReports(state:AgentGoalState):AgentWorkReportRecord[]{return state.tickets.flatMap(t=>t.reportHistory??[]).filter(r=>!!r.impactAnalysis&&!!r.impactEvidence);}

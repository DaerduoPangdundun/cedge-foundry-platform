import type {ActionEvidenceOriginAuthority,ActionEvidenceOriginReference} from "../../../actions/authority/action_evidence_origin.js";
import {actionEvidenceOriginReferenceSchema} from "../../../actions/authority/action_evidence_origin.js";
import type {AgentGoalScope} from "#shared/agents";
import type {AgentGoalRepository,AgentGoalState} from "../goals/supervisor_repository.js";
import type {AgentSituationRepository} from "./situation_contracts.js";
import type {AgentSupervisionOptions} from "../goals/supervisor_contracts.js";
import type {PlatformAgentStudioService} from "../../agents/platform_agent_contract.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {restoreGoalAuthority,goalFilters} from "../goals/supervisor_authority.js";
import {situationSubjectReadable} from "./situation_work_gate.js";
import {currentSituationReadAuthority} from "./situation_read_authority.js";
import {platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {usesWorkReports} from "../goals/supervisor_reports.js";
import {assignmentAgent} from "../goals/supervisor_specialists.js";
import {assertImpactOptionCurrent} from "./situation_impact_selection.js";
import type {WriteProposalRecord} from "#shared/actions";

const fail=(message:string,status=403):never=>{throw Object.assign(new Error(message),{status});};
const scopeOf=(s:AgentGoalScope):AgentGoalScope=>({organizationId:s.organizationId,spaceId:s.spaceId,projectId:s.projectId,resourceId:s.resourceId,agentId:s.agentId,actor:s.actor});

/** Server-constructed reference to a reviewed current worker report, never a new Action grant. */
export function situationActionEvidenceReference(goal:AgentGoalState,assignmentId:string):ActionEvidenceOriginReference {
  const b=goal.authority.caseBinding,a=goal.assignments.find(a=>a.id===assignmentId),ticket=goal.tickets.find(t=>t.id===a?.ticketId),report=ticket?.report;
  if(!b||b.kind==="assessment"||b.kind==="verification"||!usesWorkReports(goal)||goal.goal.status!=="completed"||!goal.goal.criteria.length||goal.goal.criteria.some(c=>c.status!=="passed")
    ||!a||a.role!=="worker"||a.status!=="completed"||a.restartRequested||a.revision!==goal.goal.revision||ticket?.status!=="ready"
    ||!report||report.status!=="ready"||report.assignmentId!==a.id||report.runId!==a.runId||report.generation!==a.generation
    ||!report.evidence.some(ref=>ref.startsWith(`run:${a.runId}/tool:`)))return fail("Reviewed current investigation tool evidence is required",409);
  const observations=goal.inputs.filter(input=>a.inputIds?.includes(input.id)&&input.seq<=a.inputSeq&&input.contextOnly&&input.caseObservation?.monitorId===b.monitorId&&input.caseObservation.caseId===b.caseId);
  const latest=observations.reduce((seq,input)=>Math.max(seq,input.caseObservation!.evidenceSeq),b.evidenceSeq);
  const observation=observations.find(input=>input.caseObservation!.evidenceSeq===latest);
  let evidenceDigest=b.evidenceDigest;
  if(observation){try{const payload=JSON.parse(observation.text) as {evidenceDigest?:unknown};if(typeof payload.evidenceDigest!=="string")throw Error();evidenceDigest=payload.evidenceDigest;}
    catch{return fail("Case observation lacks its sealed evidence digest",409);}}
  return {kind:"agent_situation_v1",scope:scopeOf(goal.goal),monitorId:b.monitorId,caseId:b.caseId,goalId:goal.goal.goalId,assignmentId:a.id,runId:a.runId!,
    evidenceSeq:latest,evidenceDigest,reportDigest:digest(report),...(goal.authority.responsePreparation?{responseId:goal.authority.responsePreparation.id,responseDigest:goal.authority.responsePreparation.requestDigest}:{})};
}

/** Actions see a narrow live evidence port; they never import the Agent engine or obtain its credentials. */
export function createSituationActionEvidenceAuthority(namespace:string,goals:AgentGoalRepository,cases:AgentSituationRepository,
  agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions,now:()=>Date=()=>new Date()):ActionEvidenceOriginAuthority {
  async function snapshot(ref:ActionEvidenceOriginReference,mode:"read"|"act"){
    if(options.supervisionEnabled===false)return fail("Situation evidence supervision is disabled");
    const goal=await goals.read(namespace,ref.scope,ref.goalId);if(!goal)return fail("Situation evidence Goal is unavailable",404);
    if(digest(situationActionEvidenceReference(goal,ref.assignmentId))!==digest(ref))return fail("Situation evidence differs from the reviewed worker Run",409);
    const monitor=await cases.read(namespace,ref.scope,ref.monitorId),c=await cases.readCase(namespace,ref.scope,ref.monitorId,ref.caseId),b=goal.authority.caseBinding!,work=c?.investigation;
    if(!monitor||!c||digest(monitor.monitor.source)!==digest(goal.authority.caseContext?.source)||digest(c.subject)!==digest(goal.authority.caseContext?.subject))return fail("Situation evidence source is unavailable",404);
    if(mode==="act"&&(monitor.monitor.status!=="active"||monitor.monitor.coverage!=="complete"||!monitor.monitor.checkedAt
      ||now().getTime()-Date.parse(monitor.monitor.checkedAt)>Math.max(30000,2*(monitor.monitor.source.intervalMs??30000))
      ||Date.parse(monitor.monitor.checkedAt)>now().getTime()+1000||["stopping","stopped","dismissed","resolved"].includes(c.status)
      ||b.kind==="assessment"||b.kind==="verification"||work?.goalId!==ref.goalId||work.id!==b.investigationId||work.state!=="ended"||work.goalStatus!=="completed"
      ||work.mandate?.id!==b.mandateId||work.requestDigest!==b.requestDigest||c.lastEvidenceSeq!==ref.evidenceSeq||c.digest!==ref.evidenceDigest))return fail("Situation evidence is stale, stopped or incomplete",409);
    if(mode==="act"&&ref.responseId&&(c.response?.id!==ref.responseId||c.response.requestDigest!==ref.responseDigest
      ||!["planning","preparing","prepared"].includes(c.response.state)
      ||monitor.monitor.investigationBudget.maxDurationMs!==undefined&&now().getTime()-Date.parse(c.response.requestedAt)>monitor.monitor.investigationBudget.maxDurationMs))return fail("Situation response is stopped, superseded or expired",409);
    return {goal,monitor,c};
  }
  return {authorizeResponseIntent:async(ref,record)=>{
    if(!ref.responseId)return;
    const {c,goal}=await snapshot(ref,"act"),r=c.response,p=r?.prepared,q=p?.request,plan=goal.authority.responsePreparation;
    if(!r||!p||!q||!r.origin||digest(r.origin)!==digest(ref)||!plan||record.proposalId!==p.expectedProposalId
      ||record.actionTypeId!==plan.action.actionTypeId||record.actionTypeVersion!==plan.action.actionTypeVersion
      ||record.resourceId!==plan.action.resourceId||record.resourceType!==plan.action.resourceType
      ||record.operation!==plan.action.descriptor.operation)return fail("Situation Action differs from its sealed response intent",409);
    const proposal=record as WriteProposalRecord;
    if(proposal.mode==="write_proposed"&&(proposal.idempotency?.requestDigest!==q.idempotencyRequestDigest
      ||digest(proposal.parameters??{})!==digest(q.parameters??{})||proposal.question!==q.question||proposal.target!==q.target
      ||digest(proposal.executionTarget)!==digest(q.executionTarget)||digest(proposal.inlineEditBatch)!==digest(q.inlineEditBatch)
      ||digest(proposal.functionBatch)!==digest(q.functionBatch)||digest(proposal.branchContext)!==digest(q.branchContext)
      ||digest(proposal.simulationEvidence)!==digest(q.simulationEvidence)||proposal.logicEvidence))return fail("Situation proposal body differs from its sealed response intent",409);
  },authorize:async(reference,access,mode="act")=>{
    const parsed=actionEvidenceOriginReferenceSchema.safeParse(reference);if(!parsed.success)return fail("Invalid situation evidence reference",400);
    const ref=structuredClone(parsed.data),initial=await snapshot(ref,mode);
    if(mode==="read"&&!access)return fail("Current reader transport is required for situation Action evidence");
    const readerScope=access?.principal?.id?{...ref.scope,actor:access.principal.id}:ref.scope;
    if(access){
      if(platformModelAccessHasAdditionalAuthority(access)||!await currentSituationReadAuthority(readerScope,{objectAccess:access})
        ||!await situationSubjectReadable(readerScope,initial.c.subject,options,{objectAccess:access},initial.monitor.monitor.source))return fail("Current reader cannot read the situation evidence");
      if(initial.goal.authority.responsePreparation?.analysis)await assertImpactOptionCurrent(readerScope,initial.goal.authority.responsePreparation.analysis,options,{objectAccess:access},"read");
    }
    if(mode==="act"){
    const authority=await restoreGoalAuthority(initial.goal,options);
    if(initial.goal.authority.responsePreparation?.analysis)await assertImpactOptionCurrent(initial.goal.goal,initial.goal.authority.responsePreparation.analysis,options,authority);
    if(!await situationSubjectReadable(ref.scope,initial.c.subject,options,authority,initial.monitor.monitor.source))return fail("Original situation evidence authority was revoked");
    const root=await agents().get(ref.scope.agentId,{...goalFilters(initial.goal),actorGroups:authority.principal?.groups});
    const a=initial.goal.assignments.find(a=>a.id===ref.assignmentId)!,target=assignmentAgent(initial.goal,a);
    const child=await agents().get(target.filters.agentId,{...target.filters,actorGroups:authority.principal?.groups});
    if(!root||!child||[root,child].some(draft=>!(draft.status==="published"||draft.status==="draft"&&draft.publishedAt)))return fail("Situation evidence Agent resource is unavailable",404);
    // Repeat both the credential and source decision after external object/resource IO.
    const latest=await restoreGoalAuthority(initial.goal,options);
    if(initial.goal.authority.responsePreparation?.analysis)await assertImpactOptionCurrent(initial.goal.goal,initial.goal.authority.responsePreparation.analysis,options,latest);
    if(!await situationSubjectReadable(ref.scope,initial.c.subject,options,latest,initial.monitor.monitor.source))return fail("Situation evidence access changed during authorization");
    }
    if(access&&!await situationSubjectReadable(readerScope,initial.c.subject,options,{objectAccess:access},initial.monitor.monitor.source))return fail("Current reader access changed during authorization");
    const final=await snapshot(ref,mode);
    if(digest(final.goal.authority)!==digest(initial.goal.authority)||digest(final.c.subject)!==digest(initial.c.subject))return fail("Situation evidence authority changed during authorization",409);
  }};
}

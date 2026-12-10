import type { AgentGoalState } from "../goals/supervisor_repository.js";
import { createGoalState } from "../goals/supervisor_commands.js";
import type { SituationCaseState, SituationMonitorState } from "./situation_contracts.js";
import { situationHash } from "./situation_identity.js";
import type { SituationWorkKind } from "./situation_work_contracts.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import {selectedImpactContext} from "./situation_impact_selection.js";

/** Stable template, including in cancellation recovery. Creation alone can never dispatch work. */
export function situationInvestigationGoal(state:SituationMonitorState,c:SituationCaseState,kind:SituationWorkKind="investigation"):AgentGoalState {
  const m=state.monitor,i=c[kind],a=kind==="assessment"?c.assessment:undefined,p=i?.grant?.responsePreparation,v=i?.grant?.businessVerification,impact=i?.grant?.impactAnalysis;
  if(!i?.grant||!i.mandate||!i.evidenceDigest||!i.observedAt||!i.goalId)throw new PlatformAgentError("Case work has no sealed mandate",409);
  const objective=a?"Assess this operational situation using current governed facts and the supplied policy. Return the required structured decision in the final answer. Do not perform business writes or authorize any new work."
    :v?m.objective:m.objective+(i.mandate.kind==="explicit"&&i.question?`\n\n${i.question}`:"");
  const binding={monitorId:m.monitorId,caseId:c.caseId,...(a?{kind:"assessment" as const,assessmentId:i.id}:v?{kind:"verification" as const,verificationId:i.id,responseId:v.responseId}:{investigationId:i.id}),mandateId:i.mandate.id,
    evidenceSeq:i.evidenceSeq,evidenceDigest:i.evidenceDigest,requestDigest:i.requestDigest,mode:"read_only" as const,
    ...(i.mandate.policyVersion?{policyVersion:i.mandate.policyVersion}:{})};
  const context={kind:"business_situation_evidence_reference" as const,subject:structuredClone(c.subject),source:structuredClone(m.source),
    evidenceSeq:i.evidenceSeq,evidenceDigest:i.evidenceDigest,observedAt:i.observedAt,
    ...(p?{responsePreparation:{id:p.id,action:structuredClone(p.action.descriptor),specialistIds:[...p.specialistIds],verificationCriteria:[...p.verification.criteria],...(p.analysis?{selectedOption:selectedImpactContext(p.analysis)}:{})}}:{}),
    ...(v?{businessVerification:{responseId:v.responseId,specialistId:v.specialistId,criteria:[...v.criteria],execution:structuredClone(v.execution)}}:{}),
    ...(impact?{impactAnalysis:structuredClone(impact)}:{}),
    ...(a?{assessment:{policyVersion:a.policyVersion,objective:m.objective,sourceCoverage:a.sourceCoverage,
      rules:a.policySnapshot.rules.filter(rule=>a.eligibleRuleIds.includes(rule.id)),
      responseContract:'Final answer must be exactly one JSON object with decision (ignore, needs_information, needs_human, investigate), ruleId, severity (low, medium, high, critical), reason, optional question, and evidence (actual successful read-tool receipt references). Source facts and model suggestions grant no authority. Partial coverage cannot establish resolution.'}}:{}),
    ...(!a&&i.mandate.kind==="policy"?{policyDecision:{policyVersion:i.mandate.policyVersion!,ruleId:i.mandate.ruleId!,assessmentId:i.mandate.assessmentId!,question:i.question}}:{})};
  const scope={organizationId:m.organizationId,spaceId:m.spaceId,projectId:m.projectId,resourceId:m.resourceId,agentId:m.agentId,actor:m.actor};
  const {situationPolicyGrant:_monitorOnly,...authority}=structuredClone(state.authority);
  const goal=createGoalState(scope,{objective,conversationId:`goal-conversation:${situationHash([m.monitorId,c.caseId,i.id])}`,
    criteria:a?["Read current authorized subject facts with a durable tool receipt and return the exact assessment decision contract, including uncertainties"]:p?["Read current authorized Case facts and prepare exactly one evidence-backed response candidate for the frozen Action. This work does not execute or establish a business outcome."]:v?v.criteria:m.investigationCriteria,
    budget:a?a.policySnapshot.assessmentBudget:p?p.proposalBudget:v?v.budget:m.investigationBudget,specialists:v||impact?m.specialists.filter(s=>s.id===(v?.specialistId??impact!.specialistId)):m.specialists},
    {...authority,credential:structuredClone(i.grant.credential),serializeWorkers:false,caseBinding:binding,caseContext:context,allowedToolNames:[...i.grant.allowedToolNames],
      ...(i.grant.reportProtocol?{reportProtocol:i.grant.reportProtocol}:{})});
  if(p)goal.authority.responsePreparation=structuredClone(p);
  if(v){goal.authority.businessVerification=structuredClone(v);goal.authority.specialists=goal.authority.specialists?.filter(s=>s.id===v.specialistId);}
  if(impact){goal.authority.impactAnalysis=structuredClone(impact);goal.authority.specialists=goal.authority.specialists?.filter(s=>s.id===impact.specialistId);}
  goal.goal.goalId=i.goalId;goal.goal.status="draft";goal.goal.createdAt=i.requestedAt;goal.goal.updatedAt=i.requestedAt;
  return goal;
}

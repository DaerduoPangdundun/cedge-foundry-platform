import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { SituationUnit } from "./situation_contracts.js";
import { situationSeverityAtLeast, reserveSituationPolicyWork } from "./situation_policy.js";
import { situationWorkPolicyCurrent } from "./situation_assessment_model.js";
import { requestSituationInvestigation } from "./situation_model.js";
import { situationHash } from "./situation_identity.js";

import { situationAssessmentDecisionSchema } from "./situation_assessment_contract.js";

/** A model suggests an outcome. This deterministic transaction alone may admit the next work order. */
export function applySituationAssessmentDecision(unit:SituationUnit,caseId:string,assessmentId:string,goal:AgentGoalState,now:Date) {
  const c=unit.cases.get(caseId),a=c?.assessment,m=unit.state.monitor;
  if(!c||!a||a.id!==assessmentId||a.state!=="ended"||a.goalId!==goal.goal.goalId||goal.goal.status!=="completed"||a.disposition
    ||c.pendingFinalStatus||["stopping","stopped","dismissed"].includes(c.status))return;
  c.status="needs_human";
  if(!situationWorkPolicyCurrent(unit,c,"assessment")||a.evidenceDigest!==c.digest){
    a.stale=true;a.disposition="stale";
  }else{
    try{
      const decision=situationAssessmentDecisionSchema.parse(JSON.parse(goal.goal.result??"null"));
      const rule=m.policy!.rules.find(rule=>rule.id===decision.ruleId&&a.eligibleRuleIds.includes(rule.id));
      const receipts=new Set(goal.tickets.filter(ticket=>ticket.status==="ready").flatMap(ticket=>ticket.evidence));
      if(!rule||decision.evidence.some(ref=>!receipts.has(ref))||!decision.evidence.some(ref=>ref.startsWith("run:")&&ref.includes("/tool:")))throw new Error("Decision has no current governed read receipt");
      a.decision=decision;
      if(decision.decision==="ignore"||decision.decision==="investigate"&&!situationSeverityAtLeast(decision.severity,rule.minimumSeverity)){
        a.disposition="ignored";c.status="observed";
      }else if(decision.decision!=="investigate"||rule.effect!=="investigate_read_only")a.disposition="notify";
      else if(!reserveSituationPolicyWork(unit.state,"investigation",now))a.disposition="capacity";
      else{
        a.disposition="investigation_queued";
        requestSituationInvestigation(unit,caseId,{requestId:`policy:${situationHash([a.id,rule.id])}`,expectedRevision:c.revision,question:decision.question,
          grant:a.grant,basis:{policyVersion:a.policyVersion,ruleId:rule.id,assessmentId:a.id}},now);
        unit.controls.at(-1)!.assessment={assessmentId:a.id,goalId:a.goalId!,evidenceSeq:a.evidenceSeq,policyVersion:a.policyVersion,decision,disposition:a.disposition};
        return;
      }
    }catch{
      a.disposition="unavailable";a.attention="work_unavailable";
    }
  }
  c.revision++;
  unit.controls.push({id:`${caseId}:control:${c.revision}`,monitorId:m.monitorId,caseId,revision:c.revision,at:now.toISOString(),actor:m.actor,
    command:"assessed",origin:"policy",policyVersion:a.policyVersion,
    assessment:{assessmentId:a.id,goalId:a.goalId!,evidenceSeq:a.evidenceSeq,policyVersion:a.policyVersion,...(a.decision?{decision:a.decision}:{}),disposition:a.disposition}});
}

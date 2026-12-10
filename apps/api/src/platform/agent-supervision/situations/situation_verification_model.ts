import type {SituationUnit,SituationCaseState,SituationMonitorState} from "./situation_contracts.js";
import type {ActionResponseExecutionReceipt} from "../../../actions/proposals/action_response_preparation_contract.js";
import {remainingVerificationBudget} from "./situation_verification_budget.js";
import {situationVerificationId,situationVerificationGoalId,situationVerificationMandateId} from "./situation_identity.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

export const situationVerificationSourceFresh=(state:SituationMonitorState,receipt:ActionResponseExecutionReceipt,now:Date)=>state.monitor.status==="active"&&state.monitor.coverage==="complete"
  &&!!state.monitor.checkedAt&&Date.parse(state.monitor.checkedAt)>=Date.parse(receipt.completedAt)&&Date.parse(state.monitor.checkedAt)<=now.getTime()+1000
  &&now.getTime()-Date.parse(state.monitor.checkedAt)<=Math.max(30000,2*(state.monitor.source.intervalMs??30000));
export function verificationEvent(unit:SituationUnit,c:SituationCaseState,command:"verify"|"verified"|"verification_attention"|"verification_recheck",now:Date){
  const v=c.verification!;c.revision++;if(c.response)c.response.updatedAt=now.toISOString();
  unit.controls.push({id:`${c.caseId}:control:${c.revision}`,monitorId:c.monitorId,caseId:c.caseId,revision:c.revision,actor:c.actor,at:now.toISOString(),origin:"response_workflow",command,
    verification:{id:v.id,responseId:v.responseId,goalId:v.goalId!,cycle:v.cycle,...(v.disposition?{disposition:v.disposition}:{})}});
}
/** The existing explicit response mandate authorizes this separate, bounded, read-only work order. */
export function requestSituationVerification(unit:SituationUnit,caseId:string,execution:ActionResponseExecutionReceipt,now:Date):boolean{
  const c=unit.cases.get(caseId),r=c?.response,i=c?.investigation,p=i?.grant?.responsePreparation;
  if(!c||!r||!i?.grant||!p||p.id!==r.id||r.proposalId!==execution.proposalId||r.proposalStatus!=="executed"||!r.prepared||!r.origin
    ||!["prepared","verification_pending","needs_human"].includes(r.state)||r.settled||["stopping","stopped","dismissed"].includes(c.status))return false;
  if(r.state==="needs_human"&&r.attention!=="verification_pending")return false;
  if(r.executionReceipt&&digest(r.executionReceipt)!==digest(execution))throw new PlatformAgentError("Response physical execution receipt changed",409);
  if(execution.originDigest!==digest(r.origin)||execution.actionTypeId!==r.action.actionTypeId||execution.actionTypeVersion!==r.action.actionTypeVersion
    ||execution.resourceId!==r.action.resourceId||execution.resourceType!==r.action.resourceType)throw new PlatformAgentError("Verification receipt differs from the admitted response",409);
  if(!situationVerificationSourceFresh(unit.state,execution,now))return false;
  if(c.verification&&["pending","active","canceling"].includes(c.verification.state))return false;
  const history=r.verificationHistory??[],cycle=history.length+1,id=situationVerificationId(c.caseId,r.id,cycle),goalId=situationVerificationGoalId(c.monitorId,c.caseId,id);
  const remaining=remainingVerificationBudget(p.verification.budget,history,r.requestedAt,now),plan={responseId:r.id,responseRequestDigest:r.requestDigest,originalGoalId:r.goalId,
    specialistId:p.verification.specialistId,criteria:[...p.verification.criteria],cycle,execution:structuredClone(execution),reservedBudget:structuredClone(p.verification.budget),...remaining};
  c.verification={id,clientRequestId:`verification:${r.id}:${cycle}`,state:"pending",requestedAt:now.toISOString(),goalId,responseId:r.id,proposalId:execution.proposalId,outboxId:execution.outboxId,cycle,
    evidenceSeq:c.lastEvidenceSeq,evidenceDigest:c.digest,observedAt:c.lastObservedAt,question:"Independently verify the original business criteria using fresh authorized evidence after the governed Action executed.",
    requestDigest:digest(plan),attempts:0,grant:{credential:structuredClone(i.grant.credential),allowedToolNames:[...i.grant.allowedToolNames],reportProtocol:"business_work_report_v1",businessVerification:plan},
    mandate:{id:situationVerificationMandateId(r.id,id),kind:"explicit",mode:"read_only"}};
  r.executionReceipt??=structuredClone(execution);r.state="verifying";delete r.attention;c.status="assessing";
  verificationEvent(unit,c,"verify",now);return true;
}

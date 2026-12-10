import type {AgentSituationResponseRequest} from "#shared/agents";
import {z} from "zod";
import type {ActionResponsePin} from "../../../actions/proposals/action_response_preparation_contract.js";
import type {SituationInvestigationGrant} from "./situation_work_contracts.js";
import type {SituationUnit} from "./situation_contracts.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";
import {responseBudgetPartition} from "./situation_response_budget.js";
import {situationHash} from "./situation_identity.js";
import {requestSituationInvestigation} from "./situation_model.js";
import {responseBlocksNewWork} from "./situation_response_state.js";
import {impactSelectionSchema,assertPreparedImpactOption} from "./situation_impact_selection.js";
import type {SituationImpactOption} from "./situation_impact_contracts.js";

const identifier=z.string().trim().min(1).max(200);
export const situationResponseRequestSchema=z.strictObject({requestId:identifier,expectedRevision:z.number().int().positive(),question:z.string().trim().max(4000).optional(),specialistId:identifier.optional(),
  action:z.strictObject({actionTypeId:identifier,actionTypeVersion:identifier,resourceId:identifier,resourceType:identifier}),
  verification:z.strictObject({specialistId:identifier.optional(),criteria:z.array(z.string().trim().min(1).max(1000)).min(1).max(8).refine(rows=>new Set(rows).size===rows.length)}),analysis:impactSelectionSchema.optional()});

export const responseRequestDigest=(request:Omit<AgentSituationResponseRequest,"expectedRevision">)=>digest({requestId:request.requestId,question:request.question?.trim()??"",action:request.action,
  specialistId:request.specialistId,verification:{specialistId:request.verification.specialistId,criteria:request.verification.criteria.map(text=>text.trim())},analysis:request.analysis});
export function requestSituationResponse(unit:SituationUnit,caseId:string,input:AgentSituationResponseRequest,pin:ActionResponsePin,grant:SituationInvestigationGrant,now:Date,analysis?:SituationImpactOption){
  input=situationResponseRequestSchema.parse(input);
  const c=unit.cases.get(caseId),m=unit.state.monitor,requestDigest=responseRequestDigest(input),id=situationHash(["case-response",caseId,input.requestId]);
  if(c?.response?.id===id){if(c.response.requestDigest!==requestDigest)throw new PlatformAgentError("Response request identity has different input",409);return;}
  if(!c)throw new PlatformAgentError("Case not found",404);
  if(input.analysis){assertPreparedImpactOption(analysis);if(digest(input.analysis)!==digest({goalId:analysis!.goalId,assignmentId:analysis!.assignmentId,runId:analysis!.runId,optionId:analysis!.optionId})
    ||analysis!.evidence.evidenceSeq!==c.lastEvidenceSeq||analysis!.evidence.evidenceDigest!==c.digest)throw new PlatformAgentError("Selected impact option changed before response admission",409);}
  else if(analysis)throw new PlatformAgentError("Impact data needs the explicit selected report reference",422);
  if(c.responseRequestIds?.includes(id))throw new PlatformAgentError("Response request was superseded and cannot be revived",409);
  if(responseBlocksNewWork(c.response))throw new PlatformAgentError("The previous response must be settled before a new one",409);
  if((c.responseRequestIds?.length??0)>=256)throw new PlatformAgentError("Case response admission history reached its bound",413);
  const specialists=m.specialists.filter(s=>s.capabilities.includes("response_proposal")&&(!input.specialistId||s.id===input.specialistId));
  const verifier=m.specialists.filter(s=>s.capabilities.includes("business_verification")&&!specialists.some(p=>p.agentId===s.agentId)&&(!input.verification.specialistId||s.id===input.verification.specialistId));
  if(!specialists.length||verifier.length!==1)throw new PlatformAgentError("Response preparation needs published response specialists and one independently published business verifier",422);
  const budgets=responseBudgetPartition(m.investigationBudget);
  const plan={id,requestDigest,action:structuredClone(pin),specialistIds:specialists.map(s=>s.id),proposalBudget:budgets.proposal,
    verification:{specialistId:verifier[0]!.id,criteria:input.verification.criteria.map(text=>text.trim()),budget:budgets.verification},...(analysis?{analysis:structuredClone(analysis)}:{})};
  requestSituationInvestigation(unit,caseId,{requestId:`response:${id}`,expectedRevision:input.expectedRevision,question:input.question,
    grant:{...structuredClone(grant),reportProtocol:"business_work_report_v1",responsePreparation:plan}},now);
  const i=c.investigation!;
  c.response={id,clientRequestId:input.requestId,requestDigest,investigationId:i.id,goalId:i.goalId!,requestedAt:now.toISOString(),updatedAt:now.toISOString(),evidenceSeq:c.lastEvidenceSeq,
    action:structuredClone(input.action),state:"planning",attempts:0,settled:false};
  c.responseRequestIds??=[];c.responseRequestIds.push(id);
  const control=unit.controls.at(-1)!;control.command="respond";control.response={id,clientRequestId:input.requestId,requestDigest,goalId:i.goalId!,state:"planning",actionTypeId:input.action.actionTypeId};
}

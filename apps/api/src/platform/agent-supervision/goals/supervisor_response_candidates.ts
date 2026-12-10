import {z} from "zod";
import type {AgentGoalAssignment,AgentGoalTicket,AgentResponseCandidate} from "#shared/agents";
import type {AgentGoalState} from "./supervisor_repository.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

const text=z.string().trim().min(1).max(256);
export const responseCandidateSchema=z.strictObject({version:z.literal(1),actionTypeId:text,actionTypeVersion:text,definitionSha256:z.string().regex(/^[a-f0-9]{64}$/),
  savedObjectSetId:text.optional(),
  subject:z.strictObject({objectTypeId:text,objectId:text}),parameters:z.record(z.string().min(1).max(200),z.unknown()).refine(value=>Object.keys(value).length<=64&&!Object.keys(value).some(key=>["__proto__","prototype","constructor"].includes(key))),
  rationale:z.string().trim().min(1).max(2000),expectedEffect:z.string().trim().min(1).max(2000),evidence:z.array(z.string().trim().min(1).max(512)).min(1).max(16)});
const fail=(message:string):never=>{throw new PlatformAgentError(message,422);};
export function validateResponseCandidate(state:AgentGoalState,a:AgentGoalAssignment,candidate:AgentResponseCandidate){
  const plan=state.authority.responsePreparation,subject=state.authority.caseContext?.subject;
  if(!plan||a.role!=="worker"||!a.specialistId||!plan.specialistIds.includes(a.specialistId)
    ||!state.goal.specialists?.find(s=>s.id===a.specialistId)?.capabilities.includes("response_proposal"))return fail("Only a mandated published response specialist may return a response candidate");
  if(!responseCandidateSchema.safeParse(candidate).success||candidate.actionTypeId!==plan.action.actionTypeId||candidate.actionTypeVersion!==plan.action.actionTypeVersion
    ||candidate.definitionSha256!==plan.action.definitionSha256||candidate.subject.objectTypeId!==subject?.objectTypeId||candidate.subject.objectId!==subject.objectId)return fail("Response candidate differs from its frozen Action or Case");
}
export function selectedResponseCandidate(state:AgentGoalState){
  const tickets=state.tickets.filter(t=>t.revision===state.goal.revision&&t.status==="ready"&&t.report?.status==="ready"&&t.report.responseCandidate);
  if(tickets.length!==1)return fail("Response completion requires exactly one governed response candidate");
  const ticket=tickets[0]!,report=ticket.report!,assignment=state.assignments.find(a=>a.id===report.assignmentId);
  if(!assignment||assignment.status!=="completed"||assignment.restartRequested||assignment.runId!==report.runId||assignment.generation!==report.generation)return fail("Response candidate lacks its exact completed worker Run");
  validateResponseCandidate(state,assignment,report.responseCandidate!);return {ticket,report,assignment,candidate:report.responseCandidate!};
}
export function responsePreparationPrompt(state:AgentGoalState,role:"planner"|"router"|"worker"|"reviewer",ticket?:AgentGoalTicket):string{
  const plan=state.authority.responsePreparation;if(!plan)return "";
  const specialistId=ticket?.reassignments?.at(-1)?.specialistId??ticket?.specialistId;
  if(role==="worker"&&(!specialistId||!plan.specialistIds.includes(specialistId)))return "";
  const descriptorHint=plan.action.descriptor.descriptorVersion===2
    ? " Use the descriptor's declared objectType/interface, input mode and constraints. Default-value metadata names a host resolver, not a value to invent. Never supply secrets or infer live execution readiness from the execution mode or supported executor. Report unavailable required input through the established report fields."
    : "";
  const instructions={
    planner:`Exactly one task must use one of these registered response specialists: ${JSON.stringify(plan.specialistIds)}. Other tasks may gather facts.`,
    router:`Route follow-ups within the frozen response scope and registered response specialists ${JSON.stringify(plan.specialistIds)}; do not duplicate the candidate task.`,
    worker:"Prepare only the assigned response candidate. Do not return a task plan or execute the proposed Action.",
    reviewer:"Review the selected response candidate and its own durable read evidence against the frozen Action and subject. Keep the supervisor review JSON wrapper; do not plan tasks, draft a replacement candidate, approve or execute the Action."
  };
  return `\nThis Goal prepares one governed response draft. ${instructions[role]}${descriptorHint} The selected worker must return a ready business_work_report_v1 with responseCandidate={version:1,actionTypeId,actionTypeVersion,definitionSha256,subject:{objectTypeId,objectId},parameters:{},rationale,expectedEffect,evidence:[exact successful read tool names from its own turn]}. Use the exact Action pin from caseContext.responsePreparation and subject from caseContext.subject. A savedObjectSetId may name an existing backend ObjectSet only; the host resolves its current membership and permissions. Never invent a target or claim that Case correlation grants access to it. Parameters and predicted effects are untrusted draft intent, never permission or achieved results. The host validates and creates the concrete proposal separately; do not call write/approval/execution tools. Independent business acceptance criteria are fixed by the original requester, not by this candidate.`;
}

import type { AgentGoalAssignment } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { activeAssignment, currentTickets, goalEvent } from "./supervisor_model.js";
import { clearTicketReport, ticketSpecialist, usesWorkReports } from "./supervisor_reports.js";

/** A lateral handoff changes execution ownership, never the frozen task scope or registered capabilities. */
export function applySupervisorHandoff(state:AgentGoalState,assignment:AgentGoalAssignment,value:Record<string,unknown>):void {
  const fail=(message:string):never=>{throw new PlatformAgentError(message,422);};
  if(!usesWorkReports(state)||Object.keys(value).some(key=>!["decision","ticketId","specialistId","reason"].includes(key))
    ||typeof value.ticketId!=="string"||typeof value.specialistId!=="string"||typeof value.reason!=="string"||!value.reason.trim()||value.reason.length>4000)return fail("Invalid structured handoff routing decision");
  const ticket=currentTickets(state).find(ticket=>ticket.id===value.ticketId),ref=assignment.handoffRefs?.find(ref=>ref.ticketId===ticket?.id);
  const report=ticket?.report;
  if(!ticket||!ref||!report||report.status!=="hand_back"||report.assignmentId!==ref.assignmentId||report.runId!==ref.runId
    ||state.assignments.some(candidate=>candidate.ticketId===ticket.id&&activeAssignment(candidate)))return fail("Handoff report changed or still has an executing owner");
  if((ticket.reassignments?.length??0)>=3)return fail("Task handoff limit requires human review");
  const specialist=state.goal.specialists?.find(s=>s.id===value.specialistId);
  if(!specialist||!specialist.capabilities.includes(report.handoff!.capability))return fail("Handoff requires a registered specialist with the requested capability");
  const inputs=state.inputs.filter(input=>assignment.inputIds?.includes(input.id)&&input.seq<=assignment.inputSeq&&!input.contextOnly&&input.status!=="consumed"&&input.status!=="superseded"
    &&!(input.targetTicketIds?.length||input.ticketId));
  if(ticketSpecialist(ticket)===specialist.id&&!inputs.some(input=>input.source==="user"&&input.seq>report.inputSeq))return fail("Retrying the same specialist requires new human clarification");
  ticket.reassignments??=[];ticket.reassignments.push({seq:ticket.reassignments.length+1,fromAssignmentId:report.assignmentId,fromRunId:report.runId,
    routerAssignmentId:assignment.id,specialistId:specialist.id,reason:value.reason.trim()});
  clearTicketReport(ticket);ticket.status="pending";delete ticket.result;delete ticket.runId;ticket.evidence=[];
  for(const input of inputs)input.targetTicketIds=[ticket.id];
  state.goal.status="active";delete state.goal.attention;
  goalEvent(state,"handoff.routed",`${ticket.id}: ${specialist.id} after ${ref.runId}`);
}

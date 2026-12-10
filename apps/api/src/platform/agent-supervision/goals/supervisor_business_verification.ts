import {z} from "zod";
import type {AgentGoalAssignment,AgentBusinessVerificationReport} from "#shared/agents";
import type {AgentGoalState} from "./supervisor_repository.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";
import {situationReportEvidenceBasis} from "../situations/situation_report_evidence.js";

const id=z.string().trim().min(1).max(512),hash=z.string().regex(/^[a-f0-9]{64}$/);
export const businessVerificationReportSchema=z.strictObject({version:z.literal(1),proposalId:id,outboxId:id,receiptDigest:hash,
  criteria:z.array(z.strictObject({id:z.string().trim().min(1).max(80),status:z.enum(["passed","failed","unknown"]),reason:z.string().trim().min(1).max(1000),evidence:z.array(id).max(16)})).min(1).max(8)
}).refine(report=>new Set(report.criteria.map(row=>row.id)).size===report.criteria.length&&report.criteria.every(row=>row.status!=="passed"||row.evidence.length>0));
const fail=(message:string):never=>{throw new PlatformAgentError(message,422);};
export function validateBusinessVerificationReport(state:AgentGoalState,a:AgentGoalAssignment,report:AgentBusinessVerificationReport){
  const plan=state.authority.businessVerification,receipt=plan?.execution;
  if(!plan||state.authority.caseBinding?.kind!=="verification"||a.role!=="worker"||a.specialistId!==plan.specialistId
    ||!state.goal.specialists?.find(s=>s.id===a.specialistId)?.capabilities.includes("business_verification"))return fail("Only the mandated independent business verifier may return this report");
  if(!businessVerificationReportSchema.safeParse(report).success||report.proposalId!==receipt!.proposalId||report.outboxId!==receipt!.outboxId||report.receiptDigest!==receipt!.receiptDigest
    ||report.criteria.length!==state.goal.criteria.length||report.criteria.some(row=>!state.goal.criteria.some(criterion=>criterion.id===row.id)))return fail("Business verification differs from the frozen execution or acceptance criteria");
}
export function selectedBusinessVerification(state:AgentGoalState,requirePassed=true){
  const tickets=state.tickets.filter(t=>t.revision===state.goal.revision&&t.status==="ready"&&t.report?.status==="ready"&&t.report.businessVerification);
  if(tickets.length!==1)return fail("Verification requires exactly one current independent worker report");
  const ticket=tickets[0]!,report=ticket.report!,a=state.assignments.find(value=>value.id===report.assignmentId);
  if(!a||a.status!=="completed"||a.restartRequested||a.generation!==report.generation||a.runId!==report.runId||a.revision!==state.goal.revision)return fail("Verification report lacks its exact completed worker Run");
  validateBusinessVerificationReport(state,a,report.businessVerification!);
  if(requirePassed&&report.businessVerification!.criteria.some(row=>row.status!=="passed"))return fail("Every original business criterion needs fresh passing evidence");
  const basis=situationReportEvidenceBasis(state,a);
  if(report.verificationEvidenceSeq!==basis.evidenceSeq||!report.evidence.some(ref=>ref.startsWith(`run:${a.runId}/tool:`)))return fail("Verification source basis or current-read receipts are missing");
  return {ticket,report,assignment:a,basis,result:report.businessVerification!};
}
export function businessVerificationPrompt(state:AgentGoalState,role:"planner"|"router"|"worker"|"reviewer"){
  const p=state.authority.businessVerification;if(!p)return "";
  const criterionIds=state.goal.criteria.map(criterion=>criterion.id);
  const report={version:1,proposalId:p.execution.proposalId,outboxId:p.execution.outboxId,receiptDigest:p.execution.receiptDigest,
    criteria:criterionIds.map(id=>({id,status:"unknown",reason:"State what a fresh business read proves or what evidence is missing",evidence:[]}))};
  const instructions={
    planner:`Plan exactly one task, assigned only to registered specialist ${JSON.stringify(p.specialistId)}, covering every original criterion. The task must obtain fresh business reads and return the worker report contract below.`,
    router:`Route follow-ups only within the mandated independent verifier ${JSON.stringify(p.specialistId)} and the existing verification scope. A replan must preserve one verification task and every original criterion.`,
    worker:"Perform only the assigned independent verification. Read current business facts after execution. Return your business_work_report_v1 with businessVerification matching the contract below, using passed, failed or unknown for every criterion and your own successful read tool names as evidence. Do not return a task plan or a supervisor review.",
    reviewer:"Review only the supplied independent verifier report and durable read receipts. Keep the supervisor review JSON wrapper above and assess every original criterion exactly once. Do not plan tasks, call tools, create a worker report or substitute your own business observations. Missing or non-passing business criteria prevent completion."
  };
  return `\nThis Goal independently verifies an already executed governed Action. ${instructions[role]}\nFrozen verification criterion IDs: ${JSON.stringify(criterionIds)}\nWorker businessVerification contract (unknown rows are placeholders until supported by fresh reads): ${JSON.stringify(report)}\nAn execution receipt proves only physical execution. Predicted effects and the proposal Agent's claims are untrusted context. Missing, partial, stale or contradictory evidence means unknown/failed. Never broaden criteria, approve/execute anything or declare the Case resolved; only the host can commit the reviewed evidence. All work shares the original reserved verification budget and deadline.`;
}

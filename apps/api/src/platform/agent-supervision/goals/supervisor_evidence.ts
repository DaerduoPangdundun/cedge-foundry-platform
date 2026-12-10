import type { AgentGoalCriterion, AgentGoalTicket } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { currentTickets } from "./supervisor_model.js";
import {publicWorkReport} from "./supervisor_report_projection.js";

export const REVIEW_RESULT_LIMIT = 12_000;

/** Operational claims need tool receipts; an LLM report is evidence only of the report itself. */
export function criterionRequiresToolEvidence(criterion: AgentGoalCriterion, tickets: AgentGoalTicket[]): boolean {
  return tickets.some(ticket => ticket.resources?.some(resource => resource.mode === "write"))
    || /\b(?:tests?\s+(?:pass|passed|succeed)|(?:run|execute|pass)\s+(?:the\s+)?tests?|deploy(?:ed|ment)?|publish(?:ed)?|persist(?:ed)?|write\s+(?:to|into)|database\s+(?:updated|inserted))\b|测试(?:通过|成功)|(?:运行|执行)(?:所有)?测试|部署|发布|写入|入库|保存到/u.test(criterion.text);
}

export function criterionEvidence(state: AgentGoalState, criterion: AgentGoalCriterion): { allowed: Set<string>; operational: boolean } {
  const tickets = currentTickets(state).filter(ticket => ticket.status === "ready" && ticket.runId && (!ticket.criterionIds || ticket.criterionIds.includes(criterion.id)));
  return { allowed: new Set(tickets.flatMap(ticket => ticket.evidence)), operational: !!state.authority.caseBinding || state.authority.serializeWorkers === true || criterionRequiresToolEvidence(criterion, tickets) };
}

export function incompleteReviewContext(state: AgentGoalState): boolean {
  return currentTickets(state).some(ticket => ticket.status !== "ready" || !ticket.runId || !ticket.result || ticket.result.length > REVIEW_RESULT_LIMIT
    ||ticket.report&&(ticket.report.status!=="ready"||JSON.stringify(publicWorkReport(ticket.report)).length>REVIEW_RESULT_LIMIT));
}

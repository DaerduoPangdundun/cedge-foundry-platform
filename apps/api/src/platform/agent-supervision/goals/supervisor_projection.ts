import type { AgentGoalView } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import {publicWorkReport} from "./supervisor_report_projection.js";

/** Authority snapshots, credentials, executable prompts and effect leases remain server-only. */
export function goalView(state: AgentGoalState): AgentGoalView {
  const { businessSourceCheckpoints, businessMonitors: _monitors, ...goal } = state.goal;
  return structuredClone({
    goal: { ...goal, ...(businessSourceCheckpoints?.length ? { businessMonitors: businessSourceCheckpoints.map(
      ({ ruleId, status, checkedAt, lastSuccessfulAt, nextCheckAt, observedObjects, occurrence }) =>
        ({ ruleId, status, checkedAt, lastSuccessfulAt, nextCheckAt, observedObjects, occurrence })
    ) } : {}) },
    tickets: state.tickets.map(t=>({...t,...(t.report?{report:publicWorkReport(t.report)}:{}),...(t.reportHistory?{reportHistory:t.reportHistory.map(publicWorkReport)}:{})})),
    inputs: state.inputs,
    events: state.events.slice(-200),
    assignments: state.assignments.map(({ prompt: _prompt, leaseToken: _leaseToken, ...assignment }) => assignment),
  });
}

/** Ownership still permits seeing and stopping the work; revoked object access never exposes its retained reports. */
export function redactedGoalView(state:AgentGoalState):AgentGoalView {
  const g=state.goal;
  return {redacted:true,goal:{organizationId:g.organizationId,spaceId:g.spaceId,projectId:g.projectId,resourceId:g.resourceId,agentId:g.agentId,actor:g.actor,
    goalId:g.goalId,conversationId:g.conversationId,objective:"Business situation work",originalInput:"Business situation work",revision:g.revision,version:g.version,
    status:g.status,mode:g.mode,createdAt:g.createdAt,updatedAt:g.updatedAt,criteria:[],budget:structuredClone(g.budget),usage:structuredClone(g.usage),
    inputSeq:0,plannedThrough:0,proactiveMode:"off",proactiveRules:[],policyVersion:g.policyVersion,
    attention:"Current access is required to view business situation evidence and reports."},tickets:[],assignments:[],inputs:[],events:[]};
}

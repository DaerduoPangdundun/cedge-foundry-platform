import type { AgentGoalAssignment, PlatformAgentJobRecord } from "#shared/agents";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions, SupervisorJobControl } from "./supervisor_contracts.js";
import { agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { goalJobMatches, restoreGoalAuthority } from "./supervisor_authority.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import type { AssignmentResult } from "./supervisor_engine.js";
import { assignmentAgent, assignmentDisabledTools } from "./supervisor_specialists.js";
import {assignmentDuration} from "./supervisor_deadline.js";

export const assignmentEnqueueKey = (state: AgentGoalState, assignment: AgentGoalAssignment): string => `goal:${state.goal.goalId}:${assignment.id}`;

export async function readAssignmentJob(agents: PlatformAgentStudioService, state: AgentGoalState, assignment: AgentGoalAssignment,control?:SupervisorJobControl) {
  if(control)return control.read(state,assignment);
  const target = assignmentAgent(state, assignment);
  return assignment.jobId ? agents.getJob(target.filters.agentId, assignment.jobId, target.filters)
    : agents.getJobByEnqueueKey?.(target.filters.agentId, assignmentEnqueueKey(state, assignment), target.filters, agentPublicationPin(target.snapshot));
}

/** All execution enters the existing governed Job path; no model or tool is invoked here. */
export async function enqueueGoalAssignment(agents: PlatformAgentStudioService, state: AgentGoalState, assignment: AgentGoalAssignment, options: AgentSupervisionOptions): Promise<PlatformAgentJobRecord> {
  const context = await restoreGoalAuthority(state, options), goal = state.goal;
  const target = assignmentAgent(state, assignment);
  const ticket = state.tickets.find(value => value.id === assignment.ticketId);
  const result = await agents.enqueueRunJob(target.filters.agentId, {
    ...target.filters,
    input: assignment.prompt, expectedPublication: agentPublicationPin(target.snapshot), credentialActor: state.authority.credentialActor,
    idempotencyKey: assignmentEnqueueKey(state, assignment), maxAttempts: 1,
    conversationId: assignment.conversationId ?? ticket?.conversationId ?? `goal:${goal.goalId}:revision:${assignment.revision}:${assignment.role}:${assignment.id}`,
    // Session supplies authorized source-file tools only. Never use the foreground conversation history.
    sessionId: assignment.role === "worker" && !assignment.specialistId ? goal.sessionId : undefined,
    disabledRuntimeToolNames: assignmentDisabledTools(state, assignment),
    runtimeBudget: {
      maxProviderCalls: assignment.reservedCalls, maxTotalTokens: assignment.reservedTokens,
      // An explicit specialist allowance already bounds total input and output.
      // Preserve model per-request limits and the legacy4k slice for unconfigured work.
      maxOutputTokens: target.definition?.budget ? assignment.reservedTokens : Math.min(4_096, assignment.reservedTokens),
      maxModelTurns: assignment.reservedCalls,
      ...(assignmentDuration(goal,assignment)!==undefined?{maxWallClockMs:assignmentDuration(goal,assignment)}:{}),
      ...(assignment.reservedCostUsd ? { maxEstimatedCostUsd: assignment.reservedCostUsd } : {})
    },
  }, { ...context, supervisionRole: assignment.role, publishedSnapshot: target.snapshot,
    supervisionOwner: { scope: { organizationId: goal.organizationId, spaceId: goal.spaceId,
      projectId: goal.projectId, resourceId: goal.resourceId, agentId: goal.agentId, actor: goal.actor }, goalId: goal.goalId, assignmentId: assignment.id } });
  if (!goalJobMatches(state, result.job, assignment.role, assignment)) throw new PlatformAgentError("Supervisor Job escaped its admitted scope; enqueue outcome requires reconciliation", 502);
  return result.job;
}

/** A canceled marker is not proof that an executing model/tool has stopped. */
export async function goalJobResult(agents: PlatformAgentStudioService, state: AgentGoalState, assignment: AgentGoalAssignment, job: PlatformAgentJobRecord,control?:SupervisorJobControl): Promise<AssignmentResult | undefined> {
  if (!goalJobMatches(state, job, assignment.role, assignment)) throw new PlatformAgentError("Goal Job authority does not match assignment", 409);
  if (!["completed", "failed", "canceled"].includes(job.status)) return;
  const notStarted = job.executionSafety?.state === "not_started" && !job.startedAt;
  if (job.status === "canceled" && !notStarted && !job.cancellationCompletedAt) return;
  const target = assignmentAgent(state, assignment);
  const run = control?await control.run(state,assignment,job):job.result?.runId ? await agents.getRun?.(target.filters.agentId, job.result.runId, target.filters) : null;
  const publication = agentPublicationPin(target.snapshot);
  if (run && (run.agentId !== target.filters.agentId || run.projectId !== state.goal.projectId || run.resourceId !== target.filters.resourceId
    || run.resourceType !== "runtime-agent" || run.audit.actor !== state.goal.actor || run.runId !== job.result?.runId
    || run.conversationId !== job.request.conversationId || run.audit.publishedVersion !== publication.version
    || run.audit.publishedDigest !== publication.digest)) throw new PlatformAgentError("Goal Run scope or publication does not match Job", 409);
  let modelUsage:import("./supervisor_contracts.js").SupervisorModelUsage|undefined;
  if(control?.modelUsage&&!notStarted){try{modelUsage=await control.modelUsage(state,assignment,job);}catch{modelUsage={version:"supervised_model_usage_v1",providerCalls:0,totalTokens:0,complete:false};}}
  return {
    status: job.status as AssignmentResult["status"], runId: run?.runId, answer: run?.answer, error: job.error, llm: run?.llm,
    executionStarted: notStarted ? false : undefined,runStatus:run?.status,modelUsage,
    toolReceipts:run?.toolCalls.map(call=>({name:call.name,permission:call.permission,ok:call.ok,...(call.resultRef?{resultId:call.resultRef.resultId,resultSha256:call.resultRef.sha256}:{})})),
    evidence: run?.toolCalls?.filter(tool => tool.ok).map(tool => `run:${run.runId}/tool:${tool.name}`)
  };
}

import {parseActionAgentInput, type ActionTypeDefinition, type WriteProposalRecord} from "#shared/actions";
import type { PlatformAgentRunJobEnqueueRequest } from "#shared/agents";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";

export interface IntakeAgentWorkflow extends WriteOutboxScope {
  workflowId: string;
  actionTypeIds: string[];
  submitterPrincipalId: string;
  agentPrincipalId: string;
  agentId: string;
  resourceId: string;
  enabledAfter: string;
  recoveryAttemptLimit?: number;
}

export function intakeProposalMatchesWorkflow(workflow: IntakeAgentWorkflow, proposal: WriteProposalRecord): boolean {
  return !(proposal.status !== "executed" || proposal.requestedBy !== workflow.submitterPrincipalId
    || proposal.organizationId !== workflow.organizationId || proposal.spaceId !== workflow.spaceId
    || proposal.projectId !== workflow.projectId || !proposal.actionTypeId
    || !workflow.actionTypeIds.includes(proposal.actionTypeId)
    || !Number.isFinite(Date.parse(proposal.createdAt)) || Date.parse(proposal.createdAt) < Date.parse(workflow.enabledAfter));
}

/** Build new jobs from executed intake data and current published project configuration. */
export function intakeAgentJobRequest(workflow: IntakeAgentWorkflow, proposal: WriteProposalRecord,
  idempotencyKey: string, action: ActionTypeDefinition | null): PlatformAgentRunJobEnqueueRequest | null {
  if (!intakeProposalMatchesWorkflow(workflow, proposal)) return null;
  if (!action || action.id !== proposal.actionTypeId || action.projectId !== proposal.projectId
    || !action.version || !action.agentInput)
    throw new Error("Agent input requires the matching published Action version and project configuration");
  const definition = parseActionAgentInput(action.agentInput, action.parameters.map(parameter => parameter.id));
  const parameters = proposal.parameters ?? {};
  const data = Object.fromEntries(definition.parameterIds.flatMap(key => {
    const value = parameters[key];
    return typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) ? [[key, value]] : [];
  }));
  if (!Object.keys(data).length) throw new Error("Executed Action has no configured Agent input values");
  return {
    organizationId: workflow.organizationId, spaceId: workflow.spaceId, projectId: workflow.projectId,
    resourceId: workflow.resourceId, resourceType: "runtime-agent", actor: workflow.agentPrincipalId,
    projectBinding: { projectId: workflow.projectId, resourceId: workflow.resourceId, resourceType: "runtime-agent" },
    idempotencyKey, maxAttempts: 2,
    input: [
      ...definition.instructions,
      JSON.stringify({ workflowId: workflow.workflowId, proposalId: proposal.proposalId, [definition.dataProperty]: data }),
    ].join("\n\n"),
  };
}

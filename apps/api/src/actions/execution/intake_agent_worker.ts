import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type { UpdateCompletedIntakeProgress } from "./completed_intake_progress.js";
import { createCompletedIntakeWorker, requireIntakeWorkflowPrincipal } from "./completed_intake_worker.js";
import type { IntakeProposalReader } from "./intake_proposal_page.js";
import { intakeAgentJobRequest, intakeProposalMatchesWorkflow, type IntakeAgentWorkflow } from "./intake_agent_workflow.js";
import {requireExistingIntakeJob} from "./intake_agent_existing_job.js";
import type { WriteOutboxScope } from "./write_outbox_scheduler.js";
import {parseActionAgentLifecycle, type ActionAgentLifecycleDefinition, type ActionTypeDefinition, type WriteProposalRecord} from "#shared/actions";
import type { PlatformAgentJobRecord } from "#shared/agents";
import { monitorIntakeRevisions } from "./intake_revision_monitor.js";

export function createIntakeAgentWorker(options: {
  workflows: IntakeAgentWorkflow[];
  resolveAction: (workflow: IntakeAgentWorkflow, proposal: WriteProposalRecord) => Promise<ActionTypeDefinition | null>;
  proposals: IntakeProposalReader;
  updateProgress?: UpdateCompletedIntakeProgress;
  agents: Pick<PlatformAgentStudioService, "enqueueRunJob" | "recoverFailedRunJob" | "getJobByEnqueueKey">;
  resolvePrincipal: (id: string, scope: WriteOutboxScope) => Promise<PlatformObjectSetPrincipal | null>;
  onError: (error: unknown, proposalId: string) => void;
  recordJob?: (proposal: WriteProposalRecord, job: PlatformAgentJobRecord, lifecycle: ActionAgentLifecycleDefinition) => Promise<void>;
}) {
  const workers = options.workflows.map(workflow => ({ workflow, run: createCompletedIntakeWorker({
    proposals: options.proposals, actionTypeIds: workflow.actionTypeIds, workflowId: workflow.workflowId,
    workflowBinding: workflow,
    updateProgress: options.updateProgress,
    onError: options.onError,
    consume: async (proposal, key, signal) => {
      if (signal.aborted || !intakeProposalMatchesWorkflow(workflow, proposal)) return;
      const action = await options.resolveAction(workflow, proposal);
      if (!action || action.id !== proposal.actionTypeId || action.projectId !== proposal.projectId || !action.version || !action.agentInput)
        throw new Error("Agent input requires the matching published Action version and project configuration");
      const request = {
        organizationId: workflow.organizationId, spaceId: workflow.spaceId, projectId: workflow.projectId,
        resourceId: workflow.resourceId, resourceType: "runtime-agent" as const, actor: workflow.agentPrincipalId,
        projectBinding: {projectId: workflow.projectId, resourceId: workflow.resourceId, resourceType: "runtime-agent" as const}, idempotencyKey: key
      };
      const lifecycle = action.agentLifecycle ? parseActionAgentLifecycle(action.agentLifecycle, action.parameters.map(parameter => parameter.id)) : undefined;
      if (options.recordJob && !lifecycle) throw new Error("Agent event recording requires published project lifecycle configuration");
      const recordJob = options.recordJob && lifecycle
        ? (source: WriteProposalRecord, item: PlatformAgentJobRecord) => options.recordJob!(source, item, lifecycle) : undefined;
      const principal = await requireIntakeWorkflowPrincipal(
        () => options.resolvePrincipal(workflow.agentPrincipalId, workflow), workflow.agentPrincipalId,
        "Intake planning principal no longer has agent.run permission", "agent.run"
      );
      if (signal.aborted) return;
      // Native enqueue verifies the published Agent's project resource. The background
      // executor resolves this principal again before using any data or tools.
      const authorizedRequest = {
        ...request, actorGroups: principal.groups,
        credentialActor: { userId: principal.id, organizationId: workflow.organizationId, spaceId: workflow.spaceId },
      };
      const existing = await options.agents.getJobByEnqueueKey?.(workflow.agentId, key, authorizedRequest);
      let job: PlatformAgentJobRecord;
      if (existing) {
        job = requireExistingIntakeJob(existing, {...workflow, actorId: principal.id}, proposal, workflow.workflowId);
      } else {
        const inputRequest = intakeAgentJobRequest(workflow, proposal, key, action);
        if (!inputRequest || signal.aborted) return;
        job = (await options.agents.enqueueRunJob(workflow.agentId, {...inputRequest, ...authorizedRequest})).job;
      }
      if (signal.aborted) return;
      // Retain the observed failure before recovery changes the native job state.
      if (job?.status === "failed") await recordJob?.(proposal, job);
      const staleValidationCheckpoint = job?.error === "agent run validation failed"
        && job.progress?.plan?.nodes.some(node => node.nodeId === "agent-plan:validate"
          && node.status === "completed" && node.resumeCheckpoint?.status === "reused");
      if (workflow.recoveryAttemptLimit && job?.status === "failed" && !signal.aborted
        && job.attempts < workflow.recoveryAttemptLimit
        && Date.now() - Date.parse(job.updatedAt) >= 5 * 60_000
        && (staleValidationCheckpoint || /lease expired|tenant scope requires both organizationId and spaceId|timed out|timeout|temporarily unavailable/i.test(job.error ?? ""))
        && options.agents.recoverFailedRunJob) {
        job = (await options.agents.recoverFailedRunJob(workflow.agentId, job.jobId, {
          ...authorizedRequest, expectedUpdatedAt: job.updatedAt, totalAttemptLimit: workflow.recoveryAttemptLimit,
        })).job;
      }
      await recordJob?.(proposal, job);
      if (job && lifecycle?.revision) await monitorIntakeRevisions({ agents: options.agents, agentId: workflow.agentId,
        initial: job, proposal, authorizedRequest, attemptLimit: workflow.recoveryAttemptLimit,
        signal, recordJob, revision: lifecycle.revision });
    },
  }) }));
  return async (scope: WriteOutboxScope, signal: AbortSignal) => {
    for (const worker of workers) {
      if (signal.aborted) return;
      if (worker.workflow.projectId === scope.projectId && worker.workflow.organizationId === scope.organizationId
        && worker.workflow.spaceId === scope.spaceId) await worker.run(scope, signal);
    }
  };
}

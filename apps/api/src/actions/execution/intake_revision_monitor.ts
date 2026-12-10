import { createHash } from "node:crypto";
import type { PlatformAgentJobRecord, PlatformAgentRunJobEnqueueRequest } from "#shared/agents";
import type { ActionAgentLifecycleDefinition, WriteProposalRecord } from "#shared/actions";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import {requireAgentJobAssociation} from "./agent_job_association.js";

export async function monitorIntakeRevisions(options: {
  agents: Pick<PlatformAgentStudioService, "getJobByEnqueueKey" | "recoverFailedRunJob">;
  agentId: string; initial: PlatformAgentJobRecord; proposal: WriteProposalRecord;
  authorizedRequest: PlatformAgentRunJobEnqueueRequest; attemptLimit?: number; signal: AbortSignal;
  revision: NonNullable<ActionAgentLifecycleDefinition["revision"]>;
  recordJob?: (proposal: WriteProposalRecord, job: PlatformAgentJobRecord) => Promise<void>;
}) {
  let previous = options.initial;
  const request = options.authorizedRequest;
  const scope = [request.organizationId, request.spaceId, request.projectId];
  for (let index = 0; index < 10 && !options.signal.aborted; index++) {
    if (previous.status !== "completed" || !previous.result?.runId || !options.agents.getJobByEnqueueKey) return;
    const baseRunId = previous.result.runId;
    // Same deterministic receipt/version identity as the member revision endpoint.
    const key = `${options.revision.enqueueKeyPrefix}${createHash("sha256").update(JSON.stringify([scope, options.proposal.proposalId, baseRunId])).digest("hex")}`;
    let job = await options.agents.getJobByEnqueueKey(options.agentId, key, request);
    if (!job) return;
    const link = JSON.parse(job.request.input?.split("\n\n").at(-1) ?? "null");
    requireAgentJobAssociation(job, {
      organizationId: request.organizationId ?? "", spaceId: request.spaceId ?? "", projectId: request.projectId ?? "",
      resourceId: request.resourceId ?? "", agentId: options.agentId, actorId: request.actor ?? ""
    }, link, {workflowId: options.revision.workflowId, proposalId: options.proposal.proposalId, baseRunId});
    if (job.status === "failed") await options.recordJob?.(options.proposal, job);
    if (options.attemptLimit && job.status === "failed" && job.attempts < options.attemptLimit
      && Date.now() - Date.parse(job.updatedAt) >= 5 * 60_000 && !options.signal.aborted
      && /lease expired|timed out|timeout|temporarily unavailable/i.test(job.error ?? "") && options.agents.recoverFailedRunJob) {
      job = (await options.agents.recoverFailedRunJob(options.agentId, job.jobId, {
        ...request, expectedUpdatedAt: job.updatedAt, totalAttemptLimit: options.attemptLimit,
      })).job;
    }
    await options.recordJob?.(options.proposal, job);
    previous = job;
  }
}

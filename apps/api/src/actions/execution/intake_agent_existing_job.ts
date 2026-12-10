import {type WriteProposalRecord} from "#shared/actions";
import type {PlatformAgentJobRecord} from "#shared/agents";
import {requireAgentJobAssociation, type AgentJobAssociationScope} from "./agent_job_association.js";

/** The lookup key is resolved by the native job service; this validates the returned record. */
export function requireExistingIntakeJob(job: PlatformAgentJobRecord | null, scope: AgentJobAssociationScope,
  proposal: WriteProposalRecord, workflowId: string): PlatformAgentJobRecord {
  if (!job) throw new Error("Existing Agent job is missing");
  if (job.jobType !== "agent_run" || typeof job.request?.input !== "string" || !job.request.input.trim())
    throw new Error("Existing Agent job requires the original run input");
  let association: unknown;
  try { association = JSON.parse(job.request.input.split("\n\n").at(-1) ?? "null"); }
  catch { throw new Error("Existing Agent job association is invalid"); }
  requireAgentJobAssociation(job, scope, association, {workflowId, proposalId: proposal.proposalId});
  if (Object.hasOwn(association as object, "baseRunId")) throw new Error("An initial job cannot be replaced with a revision");
  return job;
}

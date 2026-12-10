import type { PlatformAgentJobsResponse } from "#shared/agents";
import type { AgentStudioOperatorDiagnosticCard } from "./agentRuntimeDiagnostics";

/** Use current native job state; historical failures must not flag recovered jobs. */
export function agentAttentionDiagnosticCard(response: PlatformAgentJobsResponse, filtered = false): AgentStudioOperatorDiagnosticCard {
  const failed = response.jobs.filter(job => job.status === "failed")
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  return {
    id: "attention-required", title: "Needs attention", status: failed.length ? "warning" : "ok",
    headline: filtered ? `${failed.length} failed task(s)` : `${failed.length} failed task(s) in ${response.jobs.length} loaded jobs`,
    reasons: filtered
      ? (response.jobs.length >= 100 ? ["Showing up to 100 failed tasks; additional failures may exist"] : [])
      : ["Recent jobs only; older tasks may not be included"],
    metrics: [{ label: "failed", value: String(failed.length) }],
    details: failed.map(job => ({
      id: job.jobId, selectionType: "agentJob", title: job.jobId,
      status: job.status,
      meta: `${job.error || "No failure reason provided"} / Updated ${job.updatedAt} / Attempts ${job.attempts}`,
      payload: job,
    })),
  };
}

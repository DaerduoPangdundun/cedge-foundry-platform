import type { WorkflowRunSummary } from "#shared/workflow-orchestration";

export const workflowRunFilters = ["all", "active", "waiting", "completed", "rejected", "canceled", "attention"] as const;
export type WorkflowRunFilter = typeof workflowRunFilters[number];

export function filterWorkflowRuns(items: readonly WorkflowRunSummary[], search: string, filter: WorkflowRunFilter): WorkflowRunSummary[] {
  const query = search.trim().toLocaleLowerCase();
  return items.filter(item => {
    const status = filter === "all" || filter === "active" && ["ready", "invoking", "waiting_native", "retry_wait", "cancel_requested"].includes(item.status)
      || filter === "waiting" && item.status === "waiting_approval" || filter === "completed" && item.status === "completed"
      || filter === "rejected" && item.status === "rejected" || filter === "canceled" && item.status === "canceled" || filter === "attention" && ["failed", "interrupted"].includes(item.status);
    return status && (!query || [item.workflowTitle, item.workflowId, item.nodeLabel, item.nodeId, item.runId].filter(Boolean).join(" ").toLocaleLowerCase().includes(query));
  });
}

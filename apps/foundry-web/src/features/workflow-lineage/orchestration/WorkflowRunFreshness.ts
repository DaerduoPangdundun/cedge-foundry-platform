import type { WorkflowRunSummary } from "#shared/workflow-orchestration";

/** Late progress reads must not move the UI backwards or retain actionable stale authority. */
export function workflowRunFreshness(current: WorkflowRunSummary | null | undefined, incoming: WorkflowRunSummary): WorkflowRunSummary {
  if (!current || current.runId !== incoming.runId || current.projectId !== incoming.projectId || current.workflowId !== incoming.workflowId || current.workflowVersion !== incoming.workflowVersion || current.revision <= incoming.revision) return incoming;
  return { ...current, canDecide: false, canCancel: false, canRetry: false };
}

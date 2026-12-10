import type { WorkflowDefinition, WorkflowProgressEntry, WorkflowProgressKind } from "#shared/workflow-orchestration";
import type { WorkflowRunCheckpoint } from "./workflow_run_model.js";

const kinds = new Set<WorkflowProgressKind>(["native_admitted","native_waiting","native_completed","native_canceled","condition_checked", "approval_requested", "approval_decided", "invocation_started", "invocation_completed", "invocation_failed", "retry_scheduled", "retry_requested", "cancel_requested", "canceled", "ended", "interrupted", "failed"]);
const outcomes: Record<string, readonly string[]> = { condition_checked: ["true", "false"], approval_decided: ["approved", "rejected"], ended: ["completed", "rejected"] };

/** Called only after run access and the exact publication/digest have been verified. */
export function workflowRunProgress(checkpoint: WorkflowRunCheckpoint, definition: WorkflowDefinition): NonNullable<import("#shared/workflow-orchestration").WorkflowRunSummary["progress"]> {
  const nodes = new Map(definition.nodes.map(node => [node.id, node]));
  const projected = checkpoint.events.flatMap((event, index): WorkflowProgressEntry[] => {
    const node = nodes.get(event.nodeId);
    if (!node || !kinds.has(event.type as WorkflowProgressKind) || typeof event.at !== "string" || !Number.isFinite(Date.parse(event.at))) return [];
    const entry: WorkflowProgressEntry = { sequence: index + 1, at: new Date(event.at).toISOString(), nodeId: node.id, nodeLabel: node.label, kind: event.type as WorkflowProgressKind };
    if (Number.isInteger(event.attempt) && event.attempt! >= 1 && event.attempt! <= 100) entry.attempt = event.attempt;
    if (event.outcome && outcomes[event.type]?.includes(event.outcome)) entry.outcome = event.outcome as WorkflowProgressEntry["outcome"];
    // Deliberately exclude actors, roles, error text, payloads and native execution references.
    return [entry];
  });
  return { entries: projected.slice(-200), truncated: projected.length > 200 };
}

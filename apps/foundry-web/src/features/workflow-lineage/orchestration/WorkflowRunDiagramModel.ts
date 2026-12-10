import type { WorkflowDefinition, WorkflowRunSummary } from "#shared/workflow-orchestration";

export function workflowRunDiagramEvidence(definition: WorkflowDefinition, run: WorkflowRunSummary) {
  const recordedNodes = new Set(run.progress?.entries.map(entry => entry.nodeId) ?? []);
  const recordedEdges = new Set<number>();
  const entries = run.progress?.entries ?? [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const outcome = entry.kind === "condition_checked" || entry.kind === "approval_decided" ? entry.outcome : ["invocation_completed", "native_completed"].includes(entry.kind) ? "success" : undefined;
    const next = entries[index + 1]?.nodeId ?? run.nodeId;
    definition.edges.forEach((edge, edgeIndex) => {
      if (edge.from !== entry.nodeId) return;
      if (outcome && edge.outcome === outcome) recordedEdges.add(edgeIndex);
      // A failed attempt alone may retry. Only an immediate move to its failure target confirms that edge.
      if (entry.kind === "invocation_failed" && next !== entry.nodeId && edge.outcome === "failure" && edge.to === next) recordedEdges.add(edgeIndex);
    });
  }
  return { recordedNodes, recordedEdges };
}

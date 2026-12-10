import type { WorkflowLineageNode, WorkflowLineageRunHistoryRecord } from "#shared/workflow-lineage";

export function workflowLineageFunctionId(node: WorkflowLineageNode | undefined): string | undefined {
  if (node?.kind !== "aip" || !node.payload || typeof node.payload !== "object" || Array.isArray(node.payload)) return undefined;
  const logic = (node.payload as Record<string, unknown>).workflowLineageLogic;
  if (!logic || typeof logic !== "object" || Array.isArray(logic)) return undefined;
  const id = (logic as Record<string, unknown>).functionId;
  return typeof id === "string" && id.trim() ? id.trim() : undefined;
}

export function workflowLineageFunctionCatalog(nodes: readonly WorkflowLineageNode[], runs: readonly WorkflowLineageRunHistoryRecord[] = []): Map<string, string> {
  const catalog = new Map<string, string>();
  for (const node of nodes) {
    const id = workflowLineageFunctionId(node);
    if (id) catalog.set(id, node.label || id);
  }
  for (const run of runs) if (!catalog.has(run.functionId)) catalog.set(run.functionId, run.functionId);
  return catalog;
}

export function workflowLineageRunMatchesSearch(run: WorkflowLineageRunHistoryRecord, label: string, search: string): boolean {
  const text = [label, run.runId, run.functionId, run.user, run.failureType, run.functionVersion].join(" ").toLocaleLowerCase();
  return search.trim().toLocaleLowerCase().split(/\s+/).every(term => text.includes(term));
}

export function workflowLineageRunRangeValid(from: string, to: string, min: string, max: string): boolean {
  if ((from && !Number.isFinite(Date.parse(`${from}T00:00:00`))) || (to && !Number.isFinite(Date.parse(`${to}T00:00:00`)))) return false;
  if (from && to && from > to) return false;
  if ([min, max].some(value => value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0))) return false;
  return min === "" || max === "" || Number(min) <= Number(max);
}

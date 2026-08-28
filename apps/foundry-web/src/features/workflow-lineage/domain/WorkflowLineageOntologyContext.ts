import type { WorkflowLineageNode } from "#shared/workflow-lineage";

export type WorkflowLineageOntologyContext = {
  id: string;
  name: string;
};

export function workflowLineageNodeOntologyContext(
  node: WorkflowLineageNode
): WorkflowLineageOntologyContext | null {
  const payload = recordValue(node.payload);
  if (!payload) return null;
  const explicit = recordValue(payload.workflowLineageOntology) ?? recordValue(payload.ontology);
  const id = stringValue(explicit?.id) ?? stringValue(payload.ontologyId);
  if (!id) return null;
  return {
    id,
    name: stringValue(explicit?.name) ?? stringValue(payload.ontologyName) ?? id
  };
}

export function workflowLineageOntologyContexts(
  nodes: readonly WorkflowLineageNode[]
): WorkflowLineageOntologyContext[] {
  const contexts = new Map<string, WorkflowLineageOntologyContext>();
  for (const node of nodes) {
    const context = workflowLineageNodeOntologyContext(node);
    if (!context || contexts.has(context.id)) continue;
    contexts.set(context.id, context);
  }
  return [...contexts.values()];
}

export function workflowLineageNodeIsCrossOntology(
  node: WorkflowLineageNode,
  selectedOntologyId: string | null
): boolean {
  const context = workflowLineageNodeOntologyContext(node);
  return Boolean(context && selectedOntologyId && context.id !== selectedOntologyId);
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

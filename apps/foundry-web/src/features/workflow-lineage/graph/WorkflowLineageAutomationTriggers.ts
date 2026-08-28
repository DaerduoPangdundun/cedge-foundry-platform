import type {
  WorkflowLineageEdge,
  WorkflowLineageNode
} from "#shared/workflow-lineage";

const automationContractPattern = /automat/i;
const triggerRelationPattern = /automat|trigger/i;

export function workflowLineageIsAutomationNode(node: WorkflowLineageNode | null | undefined): boolean {
  return Boolean(node && automationContractPattern.test(node.provenance.sourceContract));
}

export function workflowLineageAutomationTriggerNodeIds(
  automationNode: WorkflowLineageNode | null | undefined,
  nodes: readonly WorkflowLineageNode[],
  edges: readonly WorkflowLineageEdge[]
): Set<string> {
  if (!workflowLineageIsAutomationNode(automationNode)) return new Set();
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  return new Set(edges.flatMap((edge) => {
    if (edge.to !== automationNode?.id) return [];
    if (!triggerRelationPattern.test(`${edge.relationType} ${edge.provenance.sourceContract}`)) return [];
    const trigger = nodeById.get(edge.from);
    return trigger && (trigger.kind === "action" || trigger.kind === "aip") ? [trigger.id] : [];
  }));
}

export function workflowLineageGraphWithAutomationTriggers({
  edges,
  nodes,
  triggerNodeIds,
  triggersVisible
}: {
  edges: readonly WorkflowLineageEdge[];
  nodes: readonly WorkflowLineageNode[];
  triggerNodeIds: ReadonlySet<string>;
  triggersVisible: boolean;
}): { nodes: WorkflowLineageNode[]; edges: WorkflowLineageEdge[] } {
  if (triggersVisible || triggerNodeIds.size === 0) return {
    edges: [...edges],
    nodes: [...nodes]
  };
  const visibleNodes = nodes.filter((node) => !triggerNodeIds.has(node.id));
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));
  return {
    edges: edges.filter((edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to)),
    nodes: visibleNodes
  };
}

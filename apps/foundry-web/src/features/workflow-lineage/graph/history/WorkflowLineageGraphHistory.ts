import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type {
  CanvasViewport,
  NodePosition,
  WorkflowLineageLayoutMode
} from "../../domain/WorkflowLineageModel";

export const WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT = 100;

export type WorkflowLineageGraphEditSnapshot = {
  colorMode: WorkflowLineageGraphColorMode;
  customColorGroups?: WorkflowLineageCustomColorGroup[];
  hiddenNodeIds: string[];
  layoutMode: WorkflowLineageLayoutMode;
  nodePositions: Record<string, NodePosition>;
  selectedNodeIds: string[];
  textNodes: WorkflowLineageTextNode[];
  viewport: CanvasViewport;
};

export function workflowLineageGraphEditSnapshot(
  source: WorkflowLineageGraphEditSnapshot
): WorkflowLineageGraphEditSnapshot {
  return {
    colorMode: source.colorMode,
    customColorGroups: (source.customColorGroups ?? []).map((group) => ({
      ...group,
      nodeIds: [...group.nodeIds]
    })),
    hiddenNodeIds: [...source.hiddenNodeIds],
    layoutMode: source.layoutMode,
    nodePositions: Object.fromEntries(
      Object.entries(source.nodePositions).map(([nodeId, position]) => [nodeId, { ...position }])
    ),
    selectedNodeIds: [...source.selectedNodeIds],
    textNodes: source.textNodes.map((node) => ({ ...node })),
    viewport: { ...source.viewport }
  };
}

export function restoredWorkflowLineageGraphEditSnapshot(
  snapshot: WorkflowLineageGraphEditSnapshot,
  validNodeIds: ReadonlySet<string>
): WorkflowLineageGraphEditSnapshot {
  const hiddenNodeIds = snapshot.hiddenNodeIds.filter((nodeId) => validNodeIds.has(nodeId));
  const hiddenNodeIdSet = new Set(hiddenNodeIds);
  const validColorableIds = new Set([
    ...validNodeIds,
    ...snapshot.textNodes.map((node) => node.id)
  ]);
  return {
    ...workflowLineageGraphEditSnapshot(snapshot),
    customColorGroups: (snapshot.customColorGroups ?? []).map((group) => ({
      ...group,
      nodeIds: group.nodeIds.filter((nodeId) => validColorableIds.has(nodeId))
    })).filter((group) => group.nodeIds.length),
    hiddenNodeIds,
    nodePositions: Object.fromEntries(
      Object.entries(snapshot.nodePositions)
        .filter(([nodeId]) => validNodeIds.has(nodeId))
        .map(([nodeId, position]) => [nodeId, { ...position }])
    ),
    selectedNodeIds: snapshot.selectedNodeIds.filter(
      (nodeId) => validNodeIds.has(nodeId) && !hiddenNodeIdSet.has(nodeId)
    )
  };
}

export function pushWorkflowLineageGraphHistorySnapshot(
  stack: WorkflowLineageGraphEditSnapshot[],
  snapshot: WorkflowLineageGraphEditSnapshot
): void {
  stack.push(workflowLineageGraphEditSnapshot(snapshot));
  if (stack.length > WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT) stack.shift();
}

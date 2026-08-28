import type { PipelineEdge, PipelineNode } from "../core/pipelineTypes";

export type PipelineTransformBoardSelectionDirection = "down" | "up";

export interface PipelineTransformBoardSelection {
  focusNodeId: string;
  nodeIds: string[];
}

export function extendPipelineTransformBoardSelection({
  direction,
  edges,
  focusNodeId,
  nodes,
  selectedNodeIds
}: {
  direction: PipelineTransformBoardSelectionDirection;
  edges: PipelineEdge[];
  focusNodeId: string;
  nodes: PipelineNode[];
  selectedNodeIds: string[];
}): PipelineTransformBoardSelection | null {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const focusNode = nodeById.get(focusNodeId);
  if (!focusNode?.localTransform) return null;

  const currentSelection = selectedNodeIds.length
    ? selectedNodeIds.filter((nodeId) => Boolean(nodeById.get(nodeId)?.localTransform))
    : [focusNodeId];
  const boundaryNodeId = direction === "down"
    ? currentSelection.at(-1) ?? focusNodeId
    : currentSelection[0] ?? focusNodeId;
  const adjacentNodeIds = edges
    .filter((edge) => direction === "down"
      ? edge.from === boundaryNodeId
      : edge.to === boundaryNodeId)
    .map((edge) => direction === "down" ? edge.to : edge.from)
    .filter((nodeId) => Boolean(nodeById.get(nodeId)?.localTransform));

  if (adjacentNodeIds.length !== 1) {
    return {
      focusNodeId,
      nodeIds: currentSelection
    };
  }

  const adjacentNodeId = adjacentNodeIds[0]!;
  if (currentSelection.includes(adjacentNodeId)) {
    return {
      focusNodeId: adjacentNodeId,
      nodeIds: currentSelection
    };
  }
  return {
    focusNodeId: adjacentNodeId,
    nodeIds: direction === "down"
      ? [...currentSelection, adjacentNodeId]
      : [adjacentNodeId, ...currentSelection]
  };
}

export function pipelineSelectedTransformRecords<T extends { id: string }>(
  selectedNodeIds: string[],
  records: T[]
): T[] {
  const recordById = new Map(records.map((record) => [record.id, record]));
  return selectedNodeIds.flatMap((nodeId) => {
    const record = recordById.get(nodeId);
    return record ? [record] : [];
  });
}

import type { PipelineNode } from "../core/pipelineTypes";

export type PipelinePreviewDataSelectionGroup = {
  sourceNode: PipelineNode | null;
  sourceId: string;
  sourceLabel: string;
  syncNodes: PipelineNode[];
};

export function pipelinePreviewDataSelectionGroups(graphNodes: PipelineNode[]): PipelinePreviewDataSelectionGroup[] {
  const sourceNodes = graphNodes.filter((node) => node.kind === "source");
  const syncNodes = graphNodes.filter((node) => node.kind === "sync");
  const sourceGroups = sourceNodes.map((sourceNode) => {
    const sourceId = pipelinePreviewNodeSourceId(sourceNode) ?? sourceNode.id;
    return {
      sourceId,
      sourceLabel: sourceNode.label,
      sourceNode,
      syncNodes: syncNodes.filter((syncNode) => pipelinePreviewNodeSourceId(syncNode) === sourceId)
    };
  });
  const groupedSyncIds = new Set(sourceGroups.flatMap((group) => group.syncNodes.map((node) => node.id)));
  const orphanSyncGroups = syncNodes
    .filter((syncNode) => !groupedSyncIds.has(syncNode.id))
    .map((syncNode) => ({
      sourceId: pipelinePreviewNodeSourceId(syncNode) ?? syncNode.id,
      sourceLabel: syncNode.subtitle || syncNode.label,
      sourceNode: null,
      syncNodes: [syncNode]
    }));

  return [...sourceGroups, ...orphanSyncGroups];
}

function pipelinePreviewNodeSourceId(node: PipelineNode): string | null {
  if (typeof node.sourceId === "string" && node.sourceId) return node.sourceId;
  const payload = node.payload;
  if (payload && typeof payload === "object" && "sourceId" in payload && typeof payload.sourceId === "string") {
    return payload.sourceId;
  }
  return null;
}

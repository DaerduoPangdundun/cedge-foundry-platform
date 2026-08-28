import { buildLocalJoinPreviewFile } from "./pipelineLocalJoinPreview";
import type {
  JoinTransform,
  PipelineEdge,
  PipelineNode
} from "../core/pipelineTypes";

export function localJoinNodesFromTransforms(joinTransforms: JoinTransform[], baseNodes: PipelineNode[]): PipelineNode[] {
  const nodeById = new Map(baseNodes.map((node) => [node.id, node]));
  const joinNodes: PipelineNode[] = [];
  for (const join of joinTransforms) {
    const leftNode = nodeById.get(join.leftNodeId);
    const rightNode = nodeById.get(join.rightNodeId);
    if (!leftNode || !rightNode) continue;
    const preview = buildLocalJoinPreviewFile(join.label, join, leftNode, rightNode);
    if (!preview) continue;
    const node: PipelineNode = {
      id: join.id,
      kind: "join",
      label: join.label,
      subtitle: join.joinType === "knn" ? "nearest neighbor join" : "joined dataset",
      status: "ready",
      x: join.x,
      y: join.y,
      payload: { join },
      localPreview: preview,
      localUploadedAt: new Date().toISOString(),
      provenance: {
        sourceContract: "local_pipeline_join",
        confidence: "derived"
      }
    };
    joinNodes.push(node);
    nodeById.set(node.id, node);
  }
  return joinNodes;
}

export function localJoinEdgesFromTransforms(joinTransforms: JoinTransform[], nodes: PipelineNode[]): PipelineEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return joinTransforms.flatMap((join) => [
    { side: "left", from: join.leftNodeId },
    { side: "right", from: join.rightNodeId }
  ].flatMap(({ side, from }) => nodeIds.has(from) && nodeIds.has(join.id)
    ? [{
        id: `edge:${join.id}:${side}`,
        from,
        to: join.id,
        status: "ready" as const,
        relationType: "transform_reads_input" as const,
        provenance: {
          sourceContract: "local_pipeline_join.input",
          confidence: "derived" as const
        }
      }]
    : []));
}

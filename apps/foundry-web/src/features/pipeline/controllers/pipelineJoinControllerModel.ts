import type {
  JoinConfig,
  JoinTransform,
  PipelineNode
} from "../core/pipelineTypes";
import { suggestedEmbeddingJoinKeys } from "../domain/pipelineJoinModel";

export function pipelineJoinDefaultLabel(joinCount: number, fallbackLabel: string): string {
  return joinCount ? `Join (${joinCount})` : fallbackLabel;
}

export function pipelineCanConfigureJoinNode(node: PipelineNode | null | undefined): boolean {
  if (node?.localPreview) {
    return node.localPreview.kind === "tabular" && node.localPreview.columns.length > 0;
  }
  return Boolean(node?.previewRequest);
}

export function pipelineCanConfigureJoinNodes(
  leftNode: PipelineNode | null | undefined,
  rightNode: PipelineNode | null | undefined
): boolean {
  return pipelineCanConfigureJoinNode(leftNode) && pipelineCanConfigureJoinNode(rightNode);
}

export function pipelineJoinConfigFromNodes(input: {
  label: string;
  leftNode: PipelineNode;
  rightNode: PipelineNode;
}): JoinConfig {
  const embeddingKeys = suggestedEmbeddingJoinKeys(
    input.leftNode.localPreview?.columns ?? [],
    input.rightNode.localPreview?.columns ?? []
  );
  return {
    label: input.label,
    leftNodeId: input.leftNode.id,
    rightNodeId: input.rightNode.id,
    joinType: embeddingKeys ? "knn" : "left",
    leftKey: embeddingKeys?.leftKey ?? "auto",
    rightKey: embeddingKeys?.rightKey ?? "auto",
    rightPrefix: "right_",
    ...(embeddingKeys ? { neighborCount: 1, distanceOutputColumnKey: "similarity_score" } : {})
  };
}

export function pipelineJoinConfigFromTransform(join: JoinTransform): JoinConfig {
  return {
    transformId: join.id,
    label: join.label,
    leftNodeId: join.leftNodeId,
    rightNodeId: join.rightNodeId,
    joinType: join.joinType,
    leftKey: join.leftKey,
    rightKey: join.rightKey,
    rightPrefix: join.rightPrefix,
    rightSelectedColumnKeys: join.rightSelectedColumnKeys,
    neighborCount: join.neighborCount,
    distanceOutputColumnKey: join.distanceOutputColumnKey
  };
}

export function pipelineJoinTransformsWithAppliedTransform(
  current: JoinTransform[],
  config: JoinConfig,
  nextTransform: JoinTransform
): JoinTransform[] {
  if (current.some((join) => join.id === nextTransform.id)) {
    return current.map((join) => join.id === nextTransform.id ? nextTransform : join);
  }
  return [
    ...current.filter((join) => join.id !== config.transformId),
    nextTransform
  ];
}

export function swappedPipelineJoinConfig(current: JoinConfig | null): JoinConfig | null {
  return current
    ? {
        ...current,
        leftNodeId: current.rightNodeId,
        rightNodeId: current.leftNodeId,
        leftKey: current.rightKey,
        rightKey: current.leftKey
      }
    : current;
}

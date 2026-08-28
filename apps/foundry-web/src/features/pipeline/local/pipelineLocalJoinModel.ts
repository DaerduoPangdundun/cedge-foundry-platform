import type {
  PipelineGraphJoinDraft,
  PipelinePreviewColumn
} from "#shared/pipeline";
import {
  nodeMaxYPct,
  nodeMinYPct,
  nodeWidthPct
} from "../core/pipelineConstants";
import { selectedRightColumnKeys } from "../domain/pipelineJoinModel";
import type {
  JoinConfig,
  JoinTransform,
  PipelineNode
} from "../core/pipelineTypes";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function localJoinId(config: JoinConfig, leftNode: PipelineNode, rightNode: PipelineNode): string {
  if (config.transformId) return config.transformId;
  const parts = [
    leftNode.id,
    rightNode.id,
    config.joinType,
    config.leftKey,
    config.rightKey,
    config.rightPrefix ?? ""
  ];
  if (config.joinType === "knn" || config.neighborCount || config.distanceOutputColumnKey) {
    parts.push(String(config.neighborCount ?? 1), config.distanceOutputColumnKey ?? "similarity_score");
  }
  return `local-join:${parts.join(":")}`;
}

function fallbackJoinPosition(leftNode: PipelineNode, rightNode: PipelineNode): Pick<JoinTransform, "x" | "y"> {
  return {
    x: clamp(Math.max(leftNode.x, rightNode.x) + nodeWidthPct + 6, 4, 100 - nodeWidthPct),
    y: clamp((leftNode.y + rightNode.y) / 2, nodeMinYPct, nodeMaxYPct)
  };
}

export function localJoinTransformFromConfig(input: {
  config: JoinConfig;
  label: string;
  leftNode: PipelineNode;
  rightNode: PipelineNode;
  leftColumns: PipelinePreviewColumn[];
  rightColumns: PipelinePreviewColumn[];
  existingTransform?: JoinTransform;
}): JoinTransform {
  const position = fallbackJoinPosition(input.leftNode, input.rightNode);
  const selectedKeys = selectedRightColumnKeys(input.leftColumns, input.rightColumns, input.config);
  return {
    id: localJoinId(input.config, input.leftNode, input.rightNode),
    label: input.label,
    leftNodeId: input.config.leftNodeId,
    rightNodeId: input.config.rightNodeId,
    joinType: input.config.joinType,
    leftKey: input.config.leftKey,
    rightKey: input.config.rightKey,
    ...(input.config.rightPrefix ? { rightPrefix: input.config.rightPrefix } : {}),
    ...(selectedKeys.length ? { rightSelectedColumnKeys: selectedKeys } : {}),
    ...(input.config.neighborCount ? { neighborCount: input.config.neighborCount } : {}),
    ...(input.config.distanceOutputColumnKey ? { distanceOutputColumnKey: input.config.distanceOutputColumnKey } : {}),
    x: input.existingTransform?.x ?? position.x,
    y: input.existingTransform?.y ?? position.y
  };
}

export function graphJoinDraftFromConfig(input: {
  config: JoinConfig;
  leftNode: PipelineNode;
  rightNode: PipelineNode;
  existingTransform?: JoinTransform;
  existingJoinNode?: PipelineNode;
  forcedId?: string;
}): PipelineGraphJoinDraft {
  const position = fallbackJoinPosition(input.leftNode, input.rightNode);
  return {
    id: input.forcedId ?? input.config.transformId,
    label: input.config.label?.trim() || input.existingTransform?.label,
    leftNodeId: input.config.leftNodeId,
    rightNodeId: input.config.rightNodeId,
    joinType: input.config.joinType,
    leftKey: input.config.leftKey,
    rightKey: input.config.rightKey,
    ...(input.config.rightPrefix ? { rightPrefix: input.config.rightPrefix } : {}),
    ...(input.config.rightSelectedColumnKeys?.length ? { rightSelectedColumnKeys: input.config.rightSelectedColumnKeys } : {}),
    ...(input.config.neighborCount ? { neighborCount: input.config.neighborCount } : {}),
    ...(input.config.distanceOutputColumnKey ? { distanceOutputColumnKey: input.config.distanceOutputColumnKey } : {}),
    x: input.existingJoinNode?.x ?? input.existingTransform?.x ?? position.x,
    y: input.existingJoinNode?.y ?? input.existingTransform?.y ?? position.y
  };
}

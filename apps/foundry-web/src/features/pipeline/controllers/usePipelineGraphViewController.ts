import { useMemo } from "react";
import type {
  PipelineGraphResponse,
  PipelinePreviewResponse
} from "#shared/pipeline";
import {
  buildPipelineGraphModel,
  type PipelineGraphModel
} from "../graph/pipelineGraphModel";
import {
  pipelinePreviewFromLocalNode,
  type PipelineLocalPreviewDiagnostics,
  type PipelineLocalUploadGraphLabels
} from "../local/pipelineLocalUploads";
import { modelBatchInferenceStep } from "../local/pipelineLocalTransforms";
import type {
  JoinConfig,
  JoinDraft,
  JoinTransform,
  UnionTransform,
  NodePosition,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNode,
  PipelineNodeContextMenuState,
  PipelineTransformStep,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";

export interface UsePipelineGraphViewControllerInput {
  activeNodeId: string | null;
  deploymentRunningStage: "initializing" | "building";
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  joinTransforms: JoinTransform[];
  unionTransforms?: UnionTransform[];
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localUploads: PipelineLocalUploadRecord[];
  localUploadLabels?: PipelineLocalUploadGraphLabels;
  nodeContextMenu: PipelineNodeContextMenuState;
  nodePositions: Record<string, NodePosition>;
  pipelineGraph: PipelineGraphResponse | null;
  pipelinePathPrefix: string;
  pipelineStarted: boolean;
  pipelineStartMode: PipelineWelcomeActionId | null;
  resourceWorkspaceActive?: boolean;
  transformEditorNodeId: string | null;
}

export interface PipelineGraphViewControllerModelInput {
  activeNodeId: string | null;
  graphModel: PipelineGraphModel;
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  localOutputs: PipelineLocalOutputRecord[];
  nodeContextMenu: PipelineNodeContextMenuState;
  transformEditorNodeId: string | null;
}

export interface PipelineGraphViewController extends PipelineGraphModel {
  activeNode: PipelineNode | null;
  activeNodeIsBatchInference: boolean;
  activeNodePreviewUnavailable: boolean;
  activeOutputNode: PipelineNode | null;
  activeSyncId: string | null;
  contextMenuNode: PipelineNode | null;
  joinConfigLeftNode: PipelineNode | null;
  joinConfigRightNode: PipelineNode | null;
  joinLeftNode: PipelineNode | null;
  joinRightNode: PipelineNode | null;
  transformEditorBatchInferenceStep: PipelineTransformStep | null;
  transformEditorNode: PipelineNode | null;
  transformEditorSourceNode: PipelineNode | null;
}

export function pipelineGraphViewControllerModel({
  activeNodeId,
  graphModel,
  joinConfig,
  joinDraft,
  localOutputs,
  nodeContextMenu,
  transformEditorNodeId
}: PipelineGraphViewControllerModelInput): PipelineGraphViewController {
  const {
    nodeById,
    outputNodes
  } = graphModel;
  const activeNode = activeNodeId ? nodeById.get(activeNodeId) ?? null : null;
  const transformEditorNode = transformEditorNodeId ? nodeById.get(transformEditorNodeId) ?? null : null;
  const contextMenuNode = nodeContextMenu ? nodeById.get(nodeContextMenu.nodeId) ?? null : null;
  const activeSyncId = activeNode?.kind === "sync" ? activeNode.syncId ?? null : null;
  const activeOutputNode = activeNode?.kind === "output"
    ? activeNode
    : outputNodes.find((node) => node.id === localOutputs[localOutputs.length - 1]?.id) ?? outputNodes[0] ?? null;
  const activeNodeIsBatchInference = Boolean(modelBatchInferenceStep(activeNode?.localTransform?.steps));
  const joinLeftNode = joinDraft ? nodeById.get(joinDraft.leftNodeId) ?? null : null;
  const joinRightNode = joinDraft?.rightNodeId ? nodeById.get(joinDraft.rightNodeId) ?? null : null;
  const joinConfigLeftNode = joinConfig ? nodeById.get(joinConfig.leftNodeId) ?? null : null;
  const joinConfigRightNode = joinConfig ? nodeById.get(joinConfig.rightNodeId) ?? null : null;
  const transformEditorBatchInferenceStep = modelBatchInferenceStep(transformEditorNode?.localTransform?.steps);
  const transformEditorSourceNode = transformEditorNode?.localTransform?.sourceNodeId
    ? nodeById.get(transformEditorNode.localTransform.sourceNodeId) ?? null
    : null;

  return {
    ...graphModel,
    activeNode,
    activeNodeIsBatchInference,
    activeNodePreviewUnavailable: activeNodeIsBatchInference || Boolean(activeNode?.trainedModelOutput),
    activeOutputNode,
    activeSyncId,
    contextMenuNode,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinLeftNode,
    joinRightNode,
    transformEditorBatchInferenceStep,
    transformEditorNode,
    transformEditorSourceNode
  };
}

export function pipelineTransformEditorPreview({
  activeNode,
  pipelinePreview,
  transformEditorNode,
  localPreviewDiagnostics
}: {
  activeNode: PipelineNode | null;
  localPreviewDiagnostics?: PipelineLocalPreviewDiagnostics;
  pipelinePreview: PipelinePreviewResponse | null;
  transformEditorNode: PipelineNode | null;
}): PipelinePreviewResponse | null {
  if (transformEditorNode?.id === activeNode?.id && pipelinePreview) return pipelinePreview;
  return pipelinePreviewFromLocalNode(transformEditorNode, localPreviewDiagnostics)
    ?? null;
}

export function usePipelineGraphViewController(input: UsePipelineGraphViewControllerInput): PipelineGraphViewController {
  const graphModel = useMemo(() => buildPipelineGraphModel({
    remoteNodes: input.pipelineGraph?.nodes ?? [],
    remoteEdges: input.pipelineGraph?.edges ?? [],
    localUploads: input.localUploads,
    localTransforms: input.localTransforms,
    localOutputs: input.localOutputs,
    joinTransforms: input.joinTransforms,
    unionTransforms: input.unionTransforms ?? [],
    nodePositions: input.nodePositions,
    pipelinePathPrefix: input.pipelinePathPrefix,
    pipelineStarted: input.pipelineStarted,
    pipelineStartMode: input.pipelineStartMode,
    resourceWorkspaceActive: input.resourceWorkspaceActive,
    localDeploymentStatus: input.localDeploymentStatus,
    deploymentRunningStage: input.deploymentRunningStage,
    localUploadLabels: input.localUploadLabels
  }), [
    input.deploymentRunningStage,
    input.joinTransforms,
    input.unionTransforms,
    input.localDeploymentStatus,
    input.localOutputs,
    input.localTransforms,
    input.localUploadLabels,
    input.localUploads,
    input.nodePositions,
    input.pipelineGraph,
    input.pipelinePathPrefix,
    input.pipelineStartMode,
    input.pipelineStarted,
    input.resourceWorkspaceActive
  ]);

  return useMemo(() => pipelineGraphViewControllerModel({
    activeNodeId: input.activeNodeId,
    graphModel,
    joinConfig: input.joinConfig,
    joinDraft: input.joinDraft,
    localOutputs: input.localOutputs,
    nodeContextMenu: input.nodeContextMenu,
    transformEditorNodeId: input.transformEditorNodeId
  }), [
    graphModel,
    input.activeNodeId,
    input.joinConfig,
    input.joinDraft,
    input.localOutputs,
    input.nodeContextMenu,
    input.transformEditorNodeId
  ]);
}

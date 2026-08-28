import type { Dispatch, SetStateAction } from "react";
import {
  pipelineNodesWithDragPreview
} from "../canvas/pipelineCanvasController";
import { usePipelineCanvasController } from "../canvas/usePipelineCanvasController";
import { activeNodeOverlayStyles } from "../graph/pipelineGraphUtils";
import type {
  CanvasViewport,
  JoinConfig,
  NodePosition,
  PipelineNode,
  PipelineOutputsPanelMode,
  PipelineTab
} from "../core/pipelineTypes";

export function usePipelineBuilderCanvasRuntime({
  activeNode,
  clearActiveNodeSelection,
  displayNodes,
  handleNodeSelect,
  joinConfig,
  layoutRequest,
  markWorkspaceEdited,
  nodePositions,
  outputsPanelMode,
  pendingRevealNodeId,
  setNodePositions,
  setPendingRevealNodeId,
  setViewport,
  tab,
  transformEditorNode,
  viewport
}: {
  activeNode: PipelineNode | null;
  clearActiveNodeSelection: () => void;
  displayNodes: PipelineNode[];
  handleNodeSelect: (node: PipelineNode) => void;
  joinConfig: JoinConfig | null;
  layoutRequest: number;
  markWorkspaceEdited: () => void;
  nodePositions: Record<string, NodePosition>;
  outputsPanelMode: PipelineOutputsPanelMode;
  pendingRevealNodeId: string | null;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  tab: PipelineTab;
  transformEditorNode: PipelineNode | null;
  viewport: CanvasViewport;
}) {
  const canvas = usePipelineCanvasController({
    displayNodes,
    isGraphTab: tab === "graph",
    layoutBlocked: Boolean(transformEditorNode || joinConfig),
    layoutRequest,
    pendingRevealNodeId,
    viewport,
    setViewport,
    setNodePositions,
    setPendingRevealNodeId,
    onNodeDragSelect: handleNodeSelect,
    onNodePositionCommit: markWorkspaceEdited,
    onCanvasBackgroundPointerDown: clearActiveNodeSelection
  });
  const canvasDisplayNodes = pipelineNodesWithDragPreview(
    displayNodes,
    canvas.dragPreview
  );
  const activeOverlayStyles = activeNode ? activeNodeOverlayStyles(activeNode, canvas.nodeBounds[activeNode.id], canvas.getGraphWorldSize().width) : null;
  const showActiveNodeOverlay = Boolean(activeNode && activeOverlayStyles && !(outputsPanelMode === "outputConfig" && activeNode.kind === "output"));

  return {
    ...canvas,
    canvasDisplayNodes,
    activeOverlayStyles,
    showActiveNodeOverlay
  };
}

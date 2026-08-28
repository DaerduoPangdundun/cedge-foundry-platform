import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { Selection } from "../../../shared/types";
import { pipelineOutputSyncIds } from "../graph/pipelineGraphUtils";
import type { PipelineNode, PipelineOutputsPanelMode } from "../core/pipelineTypes";
import { pipelineSelectionFromNode } from "./usePipelineNodeInteractionController";
import {
  nextPipelineJobGroupActiveNodeId,
  nextPipelineJobGroupSelectedSyncIds
} from "./usePipelineGraphSelectionLifecycle";

export function shouldSyncPipelineActiveNodeSelection(selection: Selection, activeSelection: NonNullable<Selection>): boolean {
  if (selection?.type === "pipelineDatasetHandoff" || selection?.type === "pipelineContourHandoff") return false;
  return !(selection?.type === activeSelection.type && selection.id === activeSelection.id);
}

export function usePipelineJobGroupSelectionSync({
  activeNode,
  activeNodeId,
  activeOutputNode,
  onSelect,
  outputsPanelMode,
  selection,
  setActiveNodeId,
  setSelectedSyncIds
}: {
  activeNode: PipelineNode | null | undefined;
  activeNodeId: string | null;
  activeOutputNode: PipelineNode | null | undefined;
  onSelect: (selection: Selection) => void;
  outputsPanelMode: PipelineOutputsPanelMode;
  selection: Selection;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedSyncIds: Dispatch<SetStateAction<string[]>>;
}) {
  useEffect(() => {
    const nextActiveNodeId = nextPipelineJobGroupActiveNodeId({
      activeNodeId,
      activeNodeKind: activeNode?.kind ?? null,
      activeOutputNodeId: activeOutputNode?.id ?? null,
      outputsPanelMode
    });
    if (nextActiveNodeId !== activeNodeId) setActiveNodeId(nextActiveNodeId);
  }, [activeNode?.kind, activeNodeId, activeOutputNode?.id, outputsPanelMode, setActiveNodeId]);

  useEffect(() => {
    setSelectedSyncIds((current) => nextPipelineJobGroupSelectedSyncIds({
      activeOutputSyncIds: activeOutputNode ? pipelineOutputSyncIds(activeOutputNode) : [],
      outputsPanelMode,
      selectedSyncIds: current
    }));
  }, [activeOutputNode, outputsPanelMode, setSelectedSyncIds]);

  useEffect(() => {
    if (!activeNode) return;
    const activeSelection = pipelineSelectionFromNode(activeNode);
    if (!shouldSyncPipelineActiveNodeSelection(selection, activeSelection)) return;
    onSelect(activeSelection);
  }, [activeNode, onSelect, selection?.id, selection?.type]);
}

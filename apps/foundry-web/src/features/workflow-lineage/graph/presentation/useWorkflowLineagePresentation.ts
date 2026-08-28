import { useState, type Dispatch, type SetStateAction } from "react";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageGraphState,
  WorkflowLineagePresentationFrame,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";
import {
  clamp,
  type CanvasViewport,
  type NodePosition
} from "../../domain/WorkflowLineageModel";
import {
  structuredCloneRecord,
  workflowLineageLocalId
} from "../../controllers/WorkflowLineageControllerUtils";

export function useWorkflowLineagePresentation({
  customColorGroups,
  currentGraphState,
  graphColorMode,
  graphSaved,
  i18n,
  nodePositions,
  persistGraphState,
  setEditingTextNodeId,
  setCustomColorGroups,
  setGraphColorMode,
  setNodePositions,
  setNotice,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedTextNodeId,
  setTextNodeContextMenu,
  setTextNodes,
  setViewport,
  textNodes,
  viewport
}: {
  customColorGroups: WorkflowLineageCustomColorGroup[];
  currentGraphState: () => WorkflowLineageGraphState;
  graphColorMode: WorkflowLineageGraphColorMode;
  graphSaved: boolean;
  i18n: I18nApi;
  nodePositions: Record<string, NodePosition>;
  persistGraphState: (graph: WorkflowLineageGraphState, successNotice: MessageKey) => Promise<boolean>;
  setEditingTextNodeId: Dispatch<SetStateAction<string | null>>;
  setCustomColorGroups: Dispatch<SetStateAction<WorkflowLineageCustomColorGroup[]>>;
  setGraphColorMode: Dispatch<SetStateAction<WorkflowLineageGraphColorMode>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedTextNodeId: Dispatch<SetStateAction<string | null>>;
  setTextNodeContextMenu: Dispatch<SetStateAction<{ nodeId: string; left: number; top: number } | null>>;
  setTextNodes: Dispatch<SetStateAction<WorkflowLineageTextNode[]>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  textNodes: WorkflowLineageTextNode[];
  viewport: CanvasViewport;
}) {
  const [presentationFrames, setPresentationFrames] = useState<WorkflowLineagePresentationFrame[]>([]);
  const [activePresentationFrameId, setActivePresentationFrameId] = useState<string | null>(null);
  const [presentationMode, setPresentationMode] = useState(false);
  const [presentationSaving, setPresentationSaving] = useState(false);
  const [renamingFrameId, setRenamingFrameId] = useState<string | null>(null);
  const [frameNameDraft, setFrameNameDraft] = useState("");
  const activePresentationFrameIndex = presentationFrames.findIndex((frame) => frame.id === activePresentationFrameId);
  const activePresentationFrame = activePresentationFrameIndex >= 0
    ? presentationFrames[activePresentationFrameIndex]
    : null;

  function presentationFrameSnapshot(index: number): WorkflowLineagePresentationFrame {
    return {
      id: workflowLineageLocalId("frame"),
      name: i18n.t("workflowLineage.presentation.defaultFrameName", { index: i18n.number(index + 1) }),
      colorMode: graphColorMode,
      customColorGroups: customColorGroups.map((group) => ({ ...group, nodeIds: [...group.nodeIds] })),
      nodePositions: structuredCloneRecord(nodePositions),
      textNodes: textNodes.map((node) => ({ ...node })),
      viewport: { ...viewport }
    };
  }

  function presentationGraphState(
    frames: WorkflowLineagePresentationFrame[],
    activeFrameId: string | null
  ): WorkflowLineageGraphState {
    return {
      ...currentGraphState(),
      presentationFrames: frames,
      activePresentationFrameId: activeFrameId ?? undefined
    };
  }

  async function createPresentationFrame() {
    if (!graphSaved) {
      setNotice(i18n.t("workflowLineage.presentation.saveGraphFirst"));
      return;
    }
    let frameIndex = presentationFrames.length;
    while (
      presentationFrames.some((frame) =>
        frame.name === i18n.t("workflowLineage.presentation.defaultFrameName", {
          index: i18n.number(frameIndex + 1)
        })
      )
    ) {
      frameIndex += 1;
    }
    const frame = presentationFrameSnapshot(frameIndex);
    const nextFrames = [...presentationFrames, frame];
    setPresentationSaving(true);
    try {
      const saved = await persistGraphState(
        presentationGraphState(nextFrames, frame.id),
        "workflowLineage.notice.presentationFrameSaved"
      );
      if (!saved) return;
      setPresentationFrames(nextFrames);
      setActivePresentationFrameId(frame.id);
    } finally {
      setPresentationSaving(false);
    }
  }

  function applyPresentationFrame(frame: WorkflowLineagePresentationFrame) {
    setPresentationMode(true);
    setActivePresentationFrameId(frame.id);
    setNodePositions(structuredCloneRecord(frame.nodePositions));
    setTextNodes(frame.textNodes.map((node) => ({ ...node })));
    setCustomColorGroups((frame.customColorGroups ?? []).map((group) => ({
      ...group,
      nodeIds: [...group.nodeIds]
    })));
    setGraphColorMode(frame.colorMode);
    setViewport({ ...frame.viewport });
    setSelectedNodeIds([]);
    setSelectedNodeId("");
    setSelectedTextNodeId(null);
    setEditingTextNodeId(null);
    setTextNodeContextMenu(null);
  }

  function exitPresentationMode() {
    setPresentationMode(false);
  }

  function navigatePresentationFrame(delta: -1 | 1) {
    if (!presentationFrames.length) return;
    const currentIndex = activePresentationFrameIndex >= 0 ? activePresentationFrameIndex : 0;
    const nextIndex = clamp(currentIndex + delta, 0, presentationFrames.length - 1);
    const frame = presentationFrames[nextIndex];
    if (frame) applyPresentationFrame(frame);
  }

  function startRenamingPresentationFrame(frame: WorkflowLineagePresentationFrame) {
    setRenamingFrameId(frame.id);
    setFrameNameDraft(frame.name);
  }

  async function savePresentationFrameName() {
    const name = frameNameDraft.trim();
    if (!renamingFrameId || !name) return;
    const nextFrames = presentationFrames.map((frame) => frame.id === renamingFrameId ? { ...frame, name } : frame);
    setPresentationSaving(true);
    try {
      const saved = await persistGraphState(
        presentationGraphState(nextFrames, activePresentationFrameId),
        "workflowLineage.notice.presentationFrameRenamed"
      );
      if (!saved) return;
      setPresentationFrames(nextFrames);
      setRenamingFrameId(null);
    } finally {
      setPresentationSaving(false);
    }
  }

  async function removePresentationFrame(frameId: string) {
    const removedFrameIndex = presentationFrames.findIndex((frame) => frame.id === frameId);
    const nextFrames = presentationFrames.filter((frame) => frame.id !== frameId);
    const nextActiveFrame = activePresentationFrameId === frameId
      ? nextFrames[Math.min(Math.max(removedFrameIndex, 0), nextFrames.length - 1)] ?? null
      : nextFrames.find((frame) => frame.id === activePresentationFrameId) ?? null;
    const nextActiveFrameId = nextActiveFrame?.id ?? null;
    const graph = presentationGraphState(nextFrames, nextActiveFrameId);
    setPresentationSaving(true);
    try {
      const saved = await persistGraphState(graph, "workflowLineage.notice.presentationFrameDeleted");
      if (!saved) return;
      setPresentationFrames(nextFrames);
      setActivePresentationFrameId(nextActiveFrameId);
      if (nextActiveFrame) {
        applyPresentationFrame(nextActiveFrame);
      } else {
        exitPresentationMode();
      }
    } finally {
      setPresentationSaving(false);
    }
  }

  return {
    activePresentationFrame,
    activePresentationFrameId,
    activePresentationFrameIndex,
    applyPresentationFrame,
    createPresentationFrame,
    exitPresentationMode,
    frameNameDraft,
    navigatePresentationFrame,
    presentationFrames,
    presentationMode,
    presentationSaving,
    removePresentationFrame,
    renamingFrameId,
    savePresentationFrameName,
    setActivePresentationFrameId,
    setFrameNameDraft,
    setPresentationFrames,
    setRenamingFrameId,
    startRenamingPresentationFrame
  };
}

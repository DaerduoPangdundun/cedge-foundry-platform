import { useCallback, type Dispatch, type SetStateAction } from "react";
import type {
  NodePosition,
  PipelineActionId,
  PipelineNode,
  PipelineOutputsPanelMode,
  PreviewTab
} from "../core/pipelineTypes";
import type { PipelineToolActionEffect } from "../domain/pipelineToolActions";
import { isRemovableLocalPipelineNode } from "../canvas/pipelineNodeCapabilities";

export function usePipelineToolActionEffectHandler({
  actionLabel,
  activeNode,
  beginJoinDraftFromNode,
  beginUnionDraftFromNode,
  clearJoinState,
  createLocalOutputForNode,
  currentSelectionLabel,
  fitGraphToView,
  graphNodes,
  layoutAppliedNotice,
  onLayoutChanged,
  onAssistQuestion,
  onNotice,
  addDataReadyNotice,
  assistExplainQuestion,
  activeNodeRequiredNotice,
  openOutputTypeMenuForNode,
  openPipelineDataPicker,
  openPipelineUploadDialog,
  openTransformEditorForNode,
  removeLocalPipelineNode,
  removeUnavailableNotice,
  parametersNotice,
  selectBatchInferenceNodeFor,
  setActionMenuOpen,
  setActiveNodeId,
  setModelPickerOpen,
  setNodePositions,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setOutputTypeMenuOpen,
  setPreviewCollapsed,
  setPreviewTab,
  setTransformEditorNodeId,
  stageNotice,
  startPipelineFromWelcome,
  toolUnavailableNotice
}: {
  actionLabel: (actionId: PipelineActionId) => string;
  activeNode: PipelineNode | null;
  beginJoinDraftFromNode: (node: PipelineNode | null) => boolean;
  beginUnionDraftFromNode?: (node: PipelineNode | null) => boolean;
  clearJoinState: () => void;
  createLocalOutputForNode: (node: PipelineNode | null, options?: { resetName?: boolean }) => boolean;
  currentSelectionLabel: string;
  fitGraphToView: (nodes: PipelineNode[]) => void;
  graphNodes: PipelineNode[];
  layoutAppliedNotice: string;
  onLayoutChanged: () => void;
  onAssistQuestion: (question: string) => void;
  onNotice: (notice: string | null) => void;
  addDataReadyNotice: string;
  assistExplainQuestion: string;
  activeNodeRequiredNotice: (actionLabel: string) => string;
  openOutputTypeMenuForNode: (node: PipelineNode | null) => boolean;
  openPipelineDataPicker: () => void;
  openPipelineUploadDialog: (options?: { resetPendingFiles?: boolean }) => void;
  openTransformEditorForNode: (node: PipelineNode | null, options?: { initialKind?: "splitString" }) => boolean;
  removeLocalPipelineNode: (nodeId: string) => boolean;
  removeUnavailableNotice: string;
  parametersNotice: string;
  selectBatchInferenceNodeFor: (node: PipelineNode | null) => boolean;
  setActionMenuOpen: (open: boolean) => void;
  setActiveNodeId: (nodeId: string | null) => void;
  setModelPickerOpen: (open: boolean) => void;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setOutputsCollapsed: (collapsed: boolean) => void;
  setOutputsPanelMode: (mode: PipelineOutputsPanelMode) => void;
  setOutputTypeMenuOpen: (open: boolean) => void;
  setPreviewCollapsed: (collapsed: boolean) => void;
  setPreviewTab: (tab: PreviewTab) => void;
  setTransformEditorNodeId: (nodeId: string | null) => void;
  stageNotice: (actionLabel: string, targetLabel: string) => string;
  startPipelineFromWelcome: (actionId: "foundryData") => void;
  toolUnavailableNotice: (actionLabel: string) => string;
}) {
  return useCallback((effect: PipelineToolActionEffect, targetLabel?: string): boolean => {
    if (effect.kind === "closeActionMenu") {
      setActionMenuOpen(false);
      return false;
    }
    if (effect.kind === "closeModelPicker") {
      setModelPickerOpen(false);
      return false;
    }
    if (effect.kind === "closeOutputTypeMenu") {
      setOutputTypeMenuOpen(false);
      return false;
    }
    if (effect.kind === "clearJoinState") {
      clearJoinState();
      return false;
    }
    if (effect.kind === "clearTransformEditor") {
      setTransformEditorNodeId(null);
      return false;
    }
    if (effect.kind === "startWelcomeFoundryData") {
      startPipelineFromWelcome("foundryData");
      return true;
    }
    if (effect.kind === "noop") {
      onNotice(null);
      return true;
    }
    if (effect.kind === "activeNodeRequiredNotice") {
      onNotice(activeNodeRequiredNotice(actionLabel(effect.actionId)));
      return true;
    }
    if (effect.kind === "createLocalOutputFromActiveNode") {
      return createLocalOutputForNode(activeNode, { resetName: effect.resetName });
    }
    if (effect.kind === "openOutputTypeMenu") {
      return openOutputTypeMenuForNode(activeNode);
    }
    if (effect.kind === "startJoinDraft") {
      return beginJoinDraftFromNode(activeNode);
    }
    if (effect.kind === "startUnionDraft") {
      return beginUnionDraftFromNode?.(activeNode) ?? false;
    }
    if (effect.kind === "layout") {
      setNodePositions({});
      onNotice(layoutAppliedNotice);
      fitGraphToView(graphNodes);
      onLayoutChanged();
      return true;
    }
    if (effect.kind === "selectBatchInferenceFromActiveNode") {
      return selectBatchInferenceNodeFor(activeNode);
    }
    if (effect.kind === "openModelPicker") {
      setModelPickerOpen(true);
      onNotice(null);
      return true;
    }
    if (effect.kind === "openDataSelection") {
      openPipelineDataPicker();
      onNotice(addDataReadyNotice);
      return true;
    }
    if (effect.kind === "openTransformEditor") {
      return openTransformEditorForNode(activeNode, effect.initialKind ? { initialKind: effect.initialKind } : undefined);
    }
    if (effect.kind === "removeActiveNode") {
      if (!activeNode || !isRemovableLocalPipelineNode(activeNode)) {
        onNotice(removeUnavailableNotice);
        return true;
      }
      if (removeLocalPipelineNode(activeNode.id)) return true;
      onNotice(removeUnavailableNotice);
      return true;
    }
    if (effect.kind === "openUploadDialog") {
      openPipelineUploadDialog({ resetPendingFiles: true });
      return true;
    }
    if (effect.kind === "openParametersPanel") {
      setOutputsCollapsed(false);
      setOutputsPanelMode("parameters");
      onNotice(parametersNotice);
      return true;
    }
    if (effect.kind === "openCustomFunctionsPanel") {
      setOutputsCollapsed(false);
      setOutputsPanelMode("customFunctions");
      onNotice(null);
      return true;
    }
    if (effect.kind === "openAssistExplain") {
      onAssistQuestion(assistExplainQuestion);
      onNotice(null);
      return true;
    }
    if (effect.kind === "stageNotice") {
      const target = targetLabel ?? activeNode?.label ?? currentSelectionLabel;
      onNotice(stageNotice(actionLabel(effect.actionId), target));
      return true;
    }
    if (effect.kind === "toolUnavailableNotice") {
      onNotice(toolUnavailableNotice(actionLabel(effect.actionId)));
      return true;
    }
    return true;
  }, [
    actionLabel,
    activeNode,
    activeNodeRequiredNotice,
    addDataReadyNotice,
    beginJoinDraftFromNode,
    beginUnionDraftFromNode,
    clearJoinState,
    createLocalOutputForNode,
    currentSelectionLabel,
    fitGraphToView,
    graphNodes,
    layoutAppliedNotice,
    onLayoutChanged,
    onAssistQuestion,
    onNotice,
    openOutputTypeMenuForNode,
    openPipelineDataPicker,
    openPipelineUploadDialog,
    openTransformEditorForNode,
    removeLocalPipelineNode,
    removeUnavailableNotice,
    parametersNotice,
    selectBatchInferenceNodeFor,
    setActionMenuOpen,
    setActiveNodeId,
    setModelPickerOpen,
    setNodePositions,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setOutputTypeMenuOpen,
    setPreviewCollapsed,
    setPreviewTab,
    setTransformEditorNodeId,
    stageNotice,
    startPipelineFromWelcome,
    assistExplainQuestion,
    toolUnavailableNotice
  ]);
}

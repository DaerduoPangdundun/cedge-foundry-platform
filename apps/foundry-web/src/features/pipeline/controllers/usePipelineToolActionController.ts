import { useCallback, type Dispatch, type SetStateAction } from "react";
import { modelBatchInferenceStep } from "../local/pipelineLocalTransforms";
import {
  pipelineToolActionPlan,
  type PipelineToolActionOrigin,
} from "../domain/pipelineToolActions";
import { isPipelineMaterializedOutputNode } from "../graph/pipelineGraphUtils";
import type { DataConnectionSyncRunExecutionScope } from "../../../shared/types";
import type { PipelineDeploymentScope } from "#shared/pipeline";
import type {
  JoinTransform,
  NodePosition,
  PipelineActionId,
  PipelineDeployPanelEntryTab,
  PipelineEdge,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNode,
  PipelineNodeContextMenuState,
  PipelineOutputsPanelMode,
  PipelineWelcomeActionId,
  PreviewTab
} from "../core/pipelineTypes";
import type { PipelineTransformEditorInitialKind } from "./usePipelineTransformController";
import { pipelineObjectTypeOutputs } from "../outputs/pipelineLinkTypeOutputModel";
import { usePipelineToolActionEffectHandler } from "./usePipelineToolActionEffectHandler";

export function pipelineCanOpenOutputTypeMenu(node: PipelineNode | null): boolean {
  return Boolean(node?.localPreview?.kind === "tabular");
}

export function pipelineCanOpenModelPickerForNode(node: PipelineNode | null): boolean {
  return Boolean(node?.localPreview?.kind === "tabular" && node.localPreview.columns.length > 0);
}

export function pipelineOutputTypeMenuTargetNode(
  node: PipelineNode | null,
  localOutputs: PipelineLocalOutputRecord[],
  nodeById: Map<string, PipelineNode>
): PipelineNode | null {
  if (node && isPipelineMaterializedOutputNode(node)) {
    const outputNode = node;
    const outputRecord = localOutputs.find((output) => output.id === outputNode.id);
    const sourceNode = outputRecord ? nodeById.get(outputRecord.sourceNodeId) ?? null : null;
    return pipelineCanOpenOutputTypeMenu(sourceNode) ? sourceNode : null;
  }
  if (node?.kind === "output") return null;
  return pipelineCanOpenOutputTypeMenu(node) ? node : null;
}

export function pipelineDownstreamBatchInferenceNode(
  nodeId: string,
  graphEdges: PipelineEdge[],
  nodeById: Map<string, PipelineNode>
): PipelineNode | null {
  const directTargets = graphEdges
    .filter((edge) => edge.from === nodeId)
    .map((edge) => nodeById.get(edge.to))
    .filter((node): node is PipelineNode => Boolean(node));
  return directTargets.find((node) => Boolean(modelBatchInferenceStep(node.localTransform?.steps))) ?? null;
}

export function pipelineBatchInferenceTargetNode(
  node: PipelineNode | null,
  graphEdges: PipelineEdge[],
  nodeById: Map<string, PipelineNode>
): PipelineNode | null {
  if (!node) return null;
  return modelBatchInferenceStep(node.localTransform?.steps)
    ? node
    : pipelineDownstreamBatchInferenceNode(node.id, graphEdges, nodeById);
}

export function pipelineShouldStartWorkspaceDeployment(
  graphNodes: PipelineNode[],
  scope?: PipelineDeploymentScope
): boolean {
  return Boolean(scope) || graphNodes.some((node) => node.kind === "output");
}

function blurActiveElement() {
  if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

export interface UsePipelineToolActionControllerInput {
  activeNode: PipelineNode | null;
  activeSyncId: string | null;
  actionLabel: (actionId: PipelineActionId) => string;
  activeNodeRequiredNotice: (actionLabel: string) => string;
  assistExplainQuestion: string;
  addOutputUnavailableNotice: string;
  beginJoinDraftFromNode: (node: PipelineNode | null) => boolean;
  beginUnionDraftFromNode: (node: PipelineNode | null) => boolean;
  clearJoinState: () => void;
  createLocalOutputForNode: (node: PipelineNode | null, options?: { resetName?: boolean; outputType?: "dataset" | "objectType" | "mediaSet" | "virtualTable" }) => boolean;
  currentSelectionLabel: string;
  fitGraphToView: (nodes: PipelineNode[]) => void;
  graphEdges: PipelineEdge[];
  graphNodes: PipelineNode[];
  layoutAppliedNotice: string;
  localOutputs: PipelineLocalOutputRecord[];
  nodeById: Map<string, PipelineNode>;
  onLayoutChanged: () => void;
  onAssistQuestion: (question: string) => void;
  onNotice: (notice: string | null) => void;
  addDataReadyNotice: string;
  openPipelineDataPicker: () => void;
  openPipelineUploadDialog: (options?: { resetPendingFiles?: boolean }) => void;
  openTransformEditorForNode: (node: PipelineNode | null, options?: { initialKind?: PipelineTransformEditorInitialKind }) => boolean;
  pipelineStarted: boolean;
  removeLocalPipelineNode: (nodeId: string) => boolean;
  resetDeployPanelTab: (initialTab?: PipelineDeployPanelEntryTab) => void;
  removeUnavailableNotice: string;
  parametersNotice: string;
  runSelectedSyncs: (syncId: string | null, executionScope?: DataConnectionSyncRunExecutionScope) => Promise<void>;
  stageNotice: (actionLabel: string, targetLabel: string) => string;
  startDeployPanelLoading: () => void;
  startLocalOutputDeployment: (scope?: PipelineDeploymentScope) => void;
  toolUnavailableNotice: (actionLabel: string) => string;
  trainedModelUnavailableNotice: string;
  welcomeNotice: (actionId: PipelineWelcomeActionId) => string;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setJoinTransforms: Dispatch<SetStateAction<JoinTransform[]>>;
  setLocalDeploymentStatus: Dispatch<SetStateAction<PipelineLocalDeploymentStatus>>;
  setLocalOutputs: Dispatch<SetStateAction<PipelineLocalOutputRecord[]>>;
  setLocalTransforms: Dispatch<SetStateAction<PipelineLocalTransformRecord[]>>;
  setLocalUploads: Dispatch<SetStateAction<PipelineLocalUploadRecord[]>>;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  setNodeContextMenu: Dispatch<SetStateAction<PipelineNodeContextMenuState>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setOutputFolderSelected: Dispatch<SetStateAction<boolean>>;
  setOutputTypeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setPipelineCoachVisible: Dispatch<SetStateAction<boolean>>;
  setPipelineStarted: Dispatch<SetStateAction<boolean>>;
  setPipelineStartMode: Dispatch<SetStateAction<PipelineWelcomeActionId | null>>;
  setPreviewCollapsed: Dispatch<SetStateAction<boolean>>;
  setPreviewTab: Dispatch<SetStateAction<PreviewTab>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
}

export interface PipelineToolActionController {
  closeModelPicker: () => void;
  createDatasetOutputFromMenu: () => void;
  createMediaSetOutputFromMenu: () => void;
  createVirtualTableOutputFromMenu: () => void;
  createObjectTypeOutputFromMenu: () => void;
  createLinkTypeOutputFromMenu: () => void;
  createTimeSeriesSyncOutputFromMenu: () => void;
  createGeotemporalSeriesSyncOutputFromMenu: () => void;
  deployPipeline: (scope?: PipelineDeploymentScope) => void;
  handleToolAction: (actionId: PipelineActionId, targetLabel?: string, origin?: PipelineToolActionOrigin) => void;
  openDeployPanel: (initialTab?: PipelineDeployPanelEntryTab) => void;
  openOutputTypeMenuForNode: (node: PipelineNode | null) => boolean;
  selectBatchInferenceNodeFor: (node: PipelineNode | null) => boolean;
  startPipelineFromWelcome: (actionId: PipelineWelcomeActionId) => void;
  startSelectedModelFromPicker: () => void;
}

export function usePipelineToolActionController({
  activeNode,
  activeSyncId,
  actionLabel,
  activeNodeRequiredNotice,
  assistExplainQuestion,
  addOutputUnavailableNotice,
  beginJoinDraftFromNode,
  beginUnionDraftFromNode,
  clearJoinState,
  createLocalOutputForNode,
  currentSelectionLabel,
  fitGraphToView,
  graphEdges,
  graphNodes,
  layoutAppliedNotice,
  localOutputs,
  nodeById,
  onLayoutChanged,
  onAssistQuestion,
  onNotice,
  addDataReadyNotice,
  openPipelineDataPicker,
  openPipelineUploadDialog,
  openTransformEditorForNode,
  pipelineStarted,
  removeLocalPipelineNode,
  resetDeployPanelTab,
  removeUnavailableNotice,
  parametersNotice,
  runSelectedSyncs,
  stageNotice,
  startDeployPanelLoading,
  startLocalOutputDeployment,
  toolUnavailableNotice,
  trainedModelUnavailableNotice,
  welcomeNotice,
  setActionMenuOpen,
  setActiveNodeId,
  setJoinTransforms,
  setLocalDeploymentStatus,
  setLocalOutputs,
  setLocalTransforms,
  setLocalUploads,
  setModelPickerOpen,
  setNodeContextMenu,
  setNodePositions,
  setOutputFolderSelected,
  setOutputTypeMenuOpen,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setPendingRevealNodeId,
  setPipelineCoachVisible,
  setPipelineStarted,
  setPipelineStartMode,
  setPreviewCollapsed,
  setPreviewTab,
  setTransformEditorNodeId
}: UsePipelineToolActionControllerInput): PipelineToolActionController {
  const startPipelineFromWelcome = useCallback((actionId: PipelineWelcomeActionId) => {
    if (actionId === "uploadLocal" || actionId === "imageTable") {
      setPipelineStartMode(actionId);
      openPipelineUploadDialog({ resetPendingFiles: true });
      onNotice(welcomeNotice(actionId));
      return;
    }
    if (actionId === "foundryData") {
      setPipelineStartMode(actionId);
      setPipelineStarted(true);
      setActiveNodeId(null);
      openPipelineDataPicker();
      onNotice(welcomeNotice(actionId));
      onLayoutChanged();
      return;
    }
    setPipelineStartMode(actionId);
    setPipelineStarted(true);
    setPreviewCollapsed(false);
    onNotice(welcomeNotice(actionId));
    onLayoutChanged();
  }, [
    onLayoutChanged,
    onNotice,
    openPipelineDataPicker,
    openPipelineUploadDialog,
    setActiveNodeId,
    setPipelineStarted,
    setPipelineStartMode,
    setPreviewCollapsed,
    setPreviewTab,
    welcomeNotice
  ]);

  const openOutputTypeMenuForNode = useCallback((node: PipelineNode | null): boolean => {
    const targetNode = pipelineOutputTypeMenuTargetNode(node, localOutputs, nodeById);
    if (!targetNode) {
      onNotice(addOutputUnavailableNotice);
      return true;
    }
    blurActiveElement();
    setActiveNodeId(targetNode.id);
    setOutputTypeMenuOpen(true);
    setActionMenuOpen(false);
    setModelPickerOpen(false);
    clearJoinState();
    setNodeContextMenu(null);
    setPreviewCollapsed(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("outputs");
    onNotice(null);
    return true;
  }, [
    addOutputUnavailableNotice,
    clearJoinState,
    localOutputs,
    nodeById,
    onNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setModelPickerOpen,
    setNodeContextMenu,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPreviewCollapsed
  ]);

  const createDatasetOutputFromMenu = useCallback(() => {
    if (createLocalOutputForNode(activeNode, { resetName: true, outputType: "dataset" })) return;
    setOutputTypeMenuOpen(false);
  }, [activeNode, createLocalOutputForNode, setOutputTypeMenuOpen]);

  const createMediaSetOutputFromMenu = useCallback(() => {
    if (createLocalOutputForNode(activeNode, { resetName: true, outputType: "mediaSet" })) return;
    setOutputTypeMenuOpen(false);
  }, [activeNode, createLocalOutputForNode, setOutputTypeMenuOpen]);

  const createVirtualTableOutputFromMenu = useCallback(() => {
    if (createLocalOutputForNode(activeNode, { resetName: true, outputType: "virtualTable" })) return;
    setOutputTypeMenuOpen(false);
  }, [activeNode, createLocalOutputForNode, setOutputTypeMenuOpen]);

  const createObjectTypeOutputFromMenu = useCallback(() => {
    if (createLocalOutputForNode(activeNode, { resetName: true, outputType: "objectType" })) return;
    setOutputTypeMenuOpen(false);
  }, [activeNode, createLocalOutputForNode, setOutputTypeMenuOpen]);

  const createLinkTypeOutputFromMenu = useCallback(() => {
    if (pipelineObjectTypeOutputs(localOutputs).length < 2) {
      onNotice(addOutputUnavailableNotice);
      return;
    }
    setOutputTypeMenuOpen(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("linkType");
    onNotice(null);
  }, [
    addOutputUnavailableNotice,
    localOutputs,
    onNotice,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode
  ]);

  const createTimeSeriesSyncOutputFromMenu = useCallback(() => {
    const hasSourceOutput = Boolean(activeNode && localOutputs.some((output) =>
      output.id === activeNode.id || output.sourceNodeId === activeNode.id));
    if (!hasSourceOutput && !createLocalOutputForNode(activeNode, { resetName: true, outputType: "dataset" })) {
      onNotice(addOutputUnavailableNotice);
      return;
    }
    setOutputTypeMenuOpen(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("timeSeriesSync");
    onNotice(null);
  }, [activeNode, addOutputUnavailableNotice, createLocalOutputForNode, localOutputs, onNotice, setOutputTypeMenuOpen, setOutputsCollapsed, setOutputsPanelMode]);

  const createGeotemporalSeriesSyncOutputFromMenu = useCallback(() => {
    const hasSourceOutput = Boolean(activeNode && localOutputs.some((output) =>
      output.id === activeNode.id || output.sourceNodeId === activeNode.id));
    if (!hasSourceOutput && !createLocalOutputForNode(activeNode, { resetName: true, outputType: "dataset" })) {
      onNotice(addOutputUnavailableNotice);
      return;
    }
    setOutputTypeMenuOpen(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("geotemporalSeriesSync");
    onNotice(null);
  }, [activeNode, addOutputUnavailableNotice, createLocalOutputForNode, localOutputs, onNotice, setOutputTypeMenuOpen, setOutputsCollapsed, setOutputsPanelMode]);

  const closeModelPicker = useCallback(() => {
    setModelPickerOpen(false);
    if (activeNode) setActionMenuOpen(true);
  }, [activeNode, setActionMenuOpen, setModelPickerOpen]);

  const selectBatchInferenceNodeFor = useCallback((node: PipelineNode | null): boolean => {
    const targetNode = pipelineBatchInferenceTargetNode(node, graphEdges, nodeById);
    if (!targetNode) {
      if (!pipelineCanOpenModelPickerForNode(node)) {
        setModelPickerOpen(false);
        onNotice(trainedModelUnavailableNotice);
        return true;
      }
      return false;
    }
    blurActiveElement();
    setModelPickerOpen(false);
    setActiveNodeId(targetNode.id);
    setPreviewTab("selection");
    setPreviewCollapsed(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("outputs");
    setActionMenuOpen(true);
    setPendingRevealNodeId(null);
    setNodeContextMenu(null);
    onNotice(null);
    return true;
  }, [
    graphEdges,
    nodeById,
    onNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setModelPickerOpen,
    setNodeContextMenu,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId,
    setPreviewCollapsed,
    setPreviewTab,
    trainedModelUnavailableNotice
  ]);

  const startSelectedModelFromPicker = useCallback(() => {
    if (selectBatchInferenceNodeFor(activeNode)) return;
    closeModelPicker();
  }, [activeNode, closeModelPicker, selectBatchInferenceNodeFor]);

  const openDeployPanel = useCallback((initialTab?: PipelineDeployPanelEntryTab) => {
    setOutputsCollapsed(false);
    resetDeployPanelTab(initialTab);
    setOutputsPanelMode("deploy");
    startDeployPanelLoading();
    setActionMenuOpen(false);
  }, [resetDeployPanelTab, setActionMenuOpen, setOutputsCollapsed, setOutputsPanelMode, startDeployPanelLoading]);

  const deployPipeline = useCallback((scope?: PipelineDeploymentScope) => {
    if (pipelineShouldStartWorkspaceDeployment(graphNodes, scope)) {
      setOutputsCollapsed(false);
      setOutputsPanelMode("deploy");
      startLocalOutputDeployment(scope);
      setActionMenuOpen(false);
      return;
    }
    void runSelectedSyncs(activeSyncId);
  }, [
    activeSyncId,
    graphNodes,
    runSelectedSyncs,
    setActionMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    startLocalOutputDeployment
  ]);

  const applyToolActionEffect = usePipelineToolActionEffectHandler({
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
  });

  const handleToolAction = useCallback((
    actionId: PipelineActionId,
    targetLabel?: string,
    origin: PipelineToolActionOrigin = "toolbar"
  ) => {
    for (const effect of pipelineToolActionPlan({
      actionId,
      hasActiveNode: Boolean(activeNode),
      origin,
      pipelineStarted
    })) {
      if (applyToolActionEffect(effect, targetLabel)) return;
    }
  }, [activeNode, applyToolActionEffect, pipelineStarted]);

  return {
    closeModelPicker,
    createDatasetOutputFromMenu,
    createMediaSetOutputFromMenu,
    createVirtualTableOutputFromMenu,
    createObjectTypeOutputFromMenu,
    createLinkTypeOutputFromMenu,
    createTimeSeriesSyncOutputFromMenu,
    createGeotemporalSeriesSyncOutputFromMenu,
    deployPipeline,
    handleToolAction,
    openDeployPanel,
    openOutputTypeMenuForNode,
    selectBatchInferenceNodeFor,
    startPipelineFromWelcome,
    startSelectedModelFromPicker
  };
}

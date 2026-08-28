import { useCallback, type Dispatch, type SetStateAction } from "react";
import { localOutputNodeId } from "../local/pipelineLocalOutputs";
import {
  isLocalTransformNodeId,
  localTransformNodeId,
  localTransformRecordFromCommit,
  renamedLocalTransformRecord,
  siblingOutputPositionAfterLocalTransformCommit,
  type PipelineLocalTransformCommitInput
} from "../local/pipelineLocalTransforms";
import type {
  NodePosition,
  PipelineLocalTransformRecord,
  PipelineNode,
  PipelineNodeContextMenuState,
  PipelineNodeRenameState,
  PipelineOutputsPanelMode,
  PreviewTab
} from "../core/pipelineTypes";
import type { TransformDefinition } from "../transform/pipelineTransformCatalog";

export type PipelineTransformEditorInitialKind = TransformDefinition["id"];

export interface PipelineTransformCommitPlan {
  transformId: string;
  transforms: PipelineLocalTransformRecord[];
}

export function pipelineTransformNextPathName(transformCount: number, fallbackName: string): string {
  return transformCount ? `${fallbackName} (${transformCount})` : fallbackName;
}

export function pipelineOutputsPanelModeAfterTransformEditorOpen(): PipelineOutputsPanelMode {
  return "outputs";
}

export function pipelineCanOpenTransformEditor(node: PipelineNode | null): boolean {
  if (node?.localPreview) return node.localPreview.kind === "tabular";
  return Boolean(node?.previewRequest);
}

export function pipelineTransformsWithCommittedRecord(
  current: PipelineLocalTransformRecord[],
  input: {
    commit: PipelineLocalTransformCommitInput;
    sourceNode: PipelineNode | null;
    defaultTransformPathName: string;
  }
): PipelineTransformCommitPlan | null {
  if (!input.sourceNode) return null;
  const transformId = localTransformNodeId(input.commit.sourceNodeId);
  const candidateRecord = localTransformRecordFromCommit({
    commit: input.commit,
    sourceNode: input.sourceNode,
    defaultTransformPathName: input.defaultTransformPathName
  });
  if (!candidateRecord) return null;
  const existing = current.find((record) => record.id === transformId);
  const record = existing
    ? localTransformRecordFromCommit({
        commit: input.commit,
        sourceNode: input.sourceNode,
        existingRecord: existing,
        defaultTransformPathName: input.defaultTransformPathName
      }) ?? candidateRecord
    : candidateRecord;
  return {
    transformId,
    transforms: existing
      ? current.map((item) => item.id === transformId ? record : item)
      : [...current, record]
  };
}

export function pipelineTransformsWithConfiguredBatchInference(
  current: PipelineLocalTransformRecord[],
  nodeId: string
): PipelineLocalTransformRecord[] {
  return current.map((record) => {
    if (record.id !== nodeId) return record;
    return {
      ...record,
      steps: record.steps.map((step) => {
        if (step.kind !== "batchInference") return step;
        const configuredStep = { ...step };
        delete configuredStep.missingParameterIds;
        return configuredStep;
      })
    };
  });
}

export interface UsePipelineTransformControllerInput {
  defaultTransformPathName: string;
  localTransforms: PipelineLocalTransformRecord[];
  localUploadNodes: PipelineNode[];
  markDeploymentDirtyIfBuilt: () => void;
  nodeById: Map<string, PipelineNode>;
  onLayoutChanged: () => void;
  onNotice: (notice: string | null) => void;
  removedNotice: string;
  transformUnavailableNotice: string;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setLocalTransforms: Dispatch<SetStateAction<PipelineLocalTransformRecord[]>>;
  setNodeContextMenu: Dispatch<SetStateAction<PipelineNodeContextMenuState>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNodeRename: Dispatch<SetStateAction<PipelineNodeRenameState>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  setPipelineCoachVisible: Dispatch<SetStateAction<boolean>>;
  setPreviewCollapsed: Dispatch<SetStateAction<boolean>>;
  setPreviewTab: Dispatch<SetStateAction<PreviewTab>>;
  setTransformEditorInitialKind: Dispatch<SetStateAction<PipelineTransformEditorInitialKind | null>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
  setTransformPathName: Dispatch<SetStateAction<string>>;
}

export interface PipelineTransformController {
  applyModelBatchInferenceEditor: (nodeId: string) => void;
  commitLocalTransform: (commit: PipelineLocalTransformCommitInput) => void;
  nextTransformPathName: () => string;
  openTransformEditorForNode: (node: PipelineNode | null, options?: { initialKind?: PipelineTransformEditorInitialKind }) => boolean;
  removeLocalTransformNode: (nodeId: string) => boolean;
  updateLocalTransformNodeName: (nodeId: string, name: string) => boolean;
}

export function usePipelineTransformController({
  defaultTransformPathName,
  localTransforms,
  localUploadNodes,
  markDeploymentDirtyIfBuilt,
  nodeById,
  onLayoutChanged,
  onNotice,
  removedNotice,
  transformUnavailableNotice,
  setActionMenuOpen,
  setActiveNodeId,
  setLocalTransforms,
  setNodeContextMenu,
  setNodePositions,
  setNodeRename,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setPendingRevealNodeId,
  setPipelineCoachVisible,
  setPreviewCollapsed,
  setPreviewTab,
  setTransformEditorInitialKind,
  setTransformEditorNodeId,
  setTransformPathName
}: UsePipelineTransformControllerInput): PipelineTransformController {
  const nextTransformPathName = useCallback(() =>
    pipelineTransformNextPathName(localTransforms.length, defaultTransformPathName),
  [defaultTransformPathName, localTransforms.length]);

  const commitLocalTransform = useCallback((commit: PipelineLocalTransformCommitInput) => {
    const sourceNode = nodeById.get(commit.sourceNodeId)
      ?? localUploadNodes.find((node) => node.id === commit.sourceNodeId)
      ?? null;
    const transformId = localTransformNodeId(commit.sourceNodeId);
    const plan = pipelineTransformsWithCommittedRecord(localTransforms, {
      commit,
      sourceNode,
      defaultTransformPathName
    });
    if (!plan || !sourceNode) return;
    setLocalTransforms((current) =>
      pipelineTransformsWithCommittedRecord(current, {
        commit,
        sourceNode,
        defaultTransformPathName
      })?.transforms ?? current
    );
    setActiveNodeId(transformId);
    setPendingRevealNodeId(transformId);
    setNodePositions((current) => {
      const siblingOutputId = localOutputNodeId(commit.sourceNodeId);
      const nextPosition = siblingOutputPositionAfterLocalTransformCommit(sourceNode, current[siblingOutputId]);
      if (!nextPosition) return current;
      return {
        ...current,
        [siblingOutputId]: nextPosition
      };
    });
    setActionMenuOpen(true);
    setPreviewTab("selection");
    markDeploymentDirtyIfBuilt();
    onLayoutChanged();
  }, [
    defaultTransformPathName,
    localTransforms,
    localUploadNodes,
    markDeploymentDirtyIfBuilt,
    nodeById,
    onLayoutChanged,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalTransforms,
    setNodePositions,
    setPendingRevealNodeId,
    setPreviewTab
  ]);

  const applyModelBatchInferenceEditor = useCallback((nodeId: string) => {
    setLocalTransforms((current) => pipelineTransformsWithConfiguredBatchInference(current, nodeId));
    setTransformEditorNodeId(null);
    setActiveNodeId(nodeId);
    setPreviewTab("selection");
    setPreviewCollapsed(false);
    setOutputsCollapsed(false);
    setOutputsPanelMode("outputs");
    setActionMenuOpen(true);
    setPendingRevealNodeId(nodeId);
    onLayoutChanged();
  }, [
    onLayoutChanged,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalTransforms,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId,
    setPreviewCollapsed,
    setPreviewTab,
    setTransformEditorNodeId
  ]);

  const openTransformEditorForNode = useCallback((node: PipelineNode | null, options?: { initialKind?: PipelineTransformEditorInitialKind }): boolean => {
    if (!node) return false;
    if (!pipelineCanOpenTransformEditor(node)) {
      setActiveNodeId(node.id);
      setTransformEditorNodeId(null);
      setTransformEditorInitialKind(null);
      setNodeContextMenu(null);
      onNotice(transformUnavailableNotice);
      return true;
    }
    setActiveNodeId(node.id);
    setTransformEditorInitialKind(options?.initialKind ?? null);
    setTransformEditorNodeId(node.id);
    setTransformPathName(nextTransformPathName());
    setOutputsPanelMode(pipelineOutputsPanelModeAfterTransformEditorOpen());
    setPipelineCoachVisible(false);
    setNodeContextMenu(null);
    onNotice(null);
    return true;
  }, [
    nextTransformPathName,
    onNotice,
    setActiveNodeId,
    setNodeContextMenu,
    setOutputsPanelMode,
    setPipelineCoachVisible,
    setTransformEditorInitialKind,
    setTransformEditorNodeId,
    setTransformPathName,
    transformUnavailableNotice
  ]);

  const updateLocalTransformNodeName = useCallback((nodeId: string, name: string): boolean => {
    if (!isLocalTransformNodeId(nodeId)) return false;
    setLocalTransforms((current) => current.map((record) => record.id === nodeId
      ? renamedLocalTransformRecord(record, name)
      : record));
    return true;
  }, [setLocalTransforms]);

  const removeLocalTransformNode = useCallback((nodeId: string): boolean => {
    if (!isLocalTransformNodeId(nodeId)) return false;
    setLocalTransforms((current) => current.filter((record) => record.id !== nodeId));
    setNodeContextMenu(null);
    setNodeRename(null);
    setActionMenuOpen(false);
    setTransformEditorNodeId((current) => current === nodeId ? null : current);
    setActiveNodeId((current) => current === nodeId ? null : current);
    onNotice(removedNotice);
    return true;
  }, [
    onNotice,
    removedNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalTransforms,
    setNodeContextMenu,
    setNodeRename,
    setTransformEditorNodeId
  ]);

  return {
    applyModelBatchInferenceEditor,
    commitLocalTransform,
    nextTransformPathName,
    openTransformEditorForNode,
    removeLocalTransformNode,
    updateLocalTransformNodeName
  };
}

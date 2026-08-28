import {
  useCallback,
  useEffect,
  type Dispatch,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type SetStateAction,
  useState
} from "react";
import type { Selection } from "../../../shared/types";
import { localUploadNodeParts } from "../local/pipelineLocalUploads";
import {
  isPipelineMaterializedOutputNode,
  pipelineOutputSyncIds
} from "../graph/pipelineGraphUtils";
import type {
  JoinDraft,
  NodePosition,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNode,
  PipelineNodeContextMenuState,
  PipelineNodeRenameState,
  PipelineOutputsPanelMode,
  PreviewTab
} from "../core/pipelineTypes";

export function pipelineSelectionFromNode(node: PipelineNode): NonNullable<Selection> {
  if (node.kind === "source") {
    return { type: "pipelineSource", id: node.sourceId ?? node.id, payload: node.payload };
  }
  if (node.kind === "sync") {
    return { type: "pipelineSync", id: node.syncId ?? node.id, payload: node.payload };
  }
  if (node.kind === "join") {
    return { type: "pipelineJoin", id: node.id, payload: node.payload };
  }
  if (node.kind === "union") {
    return { type: "pipelineUnion", id: node.id, payload: node.payload };
  }
  if (node.kind === "trainedModel") {
    return { type: "pipelineTrainedModel", id: node.id, payload: node.payload };
  }
  return { type: "pipelineOutput", id: node.target ?? node.id, payload: node.payload };
}

export function pipelineNodeRid(node: PipelineNode): string {
  return node.localResourceId ?? node.sourceId ?? node.syncId ?? node.target ?? node.id;
}

export function pipelineOutputsPanelModeAfterNodeSelect(
  node: PipelineNode,
  currentMode: PipelineOutputsPanelMode
): PipelineOutputsPanelMode {
  if (node.kind === "output" && currentMode === "jobGroup") return "jobGroup";
  if (isPipelineMaterializedOutputNode(node)
    && node.provenance?.sourceContract === "local_pipeline_output") {
    return currentMode === "deploy" ? "deploy" : "outputConfig";
  }
  if (currentMode === "jobGroup") return "outputs";
  return currentMode === "outputConfig" ? "outputs" : currentMode;
}

export function pipelineOutputsPanelModeAfterNodeOpen(
  node: PipelineNode,
  currentMode: PipelineOutputsPanelMode
): PipelineOutputsPanelMode {
  if (node.kind === "output") return currentMode === "deploy" ? "deploy" : "outputConfig";
  return pipelineOutputsPanelModeAfterNodeSelect(node, currentMode);
}

export function pipelineShouldExpandOutputsPanelAfterNodeSelect(
  node: PipelineNode,
  nextMode: PipelineOutputsPanelMode
): boolean {
  return nextMode === "outputConfig"
    || nextMode === "deploy"
    || node.kind === "output"
    || node.kind === "sync";
}

export function pipelineSelectedSyncIdsForNode(node: PipelineNode): string[] {
  if (node.kind === "sync" && node.syncId) return [node.syncId];
  return pipelineOutputSyncIds(node);
}

export function pipelineSelectedSyncIdsAfterNodeSelect(
  node: PipelineNode,
  current: string[]
): string[] {
  const next = pipelineSelectedSyncIdsForNode(node);
  if (current.length === next.length && current.every((syncId, index) => syncId === next[index])) {
    return current;
  }
  return next;
}

export function pipelineLocalUploadsWithRenamedNode(
  current: PipelineLocalUploadRecord[],
  nodeId: string,
  name: string
): PipelineLocalUploadRecord[] | null {
  const parts = localUploadNodeParts(nodeId);
  if (!parts) return null;
  return current.map((record) => {
    if (record.resourceId !== parts.resourceId) return record;
    const files = record.files.map((file, index) => {
      if (index !== parts.fileIndex) return file;
      return { ...file, datasetName: name };
    });
    return { ...record, files };
  });
}

export function pipelineLocalUploadsWithoutNode(
  current: PipelineLocalUploadRecord[],
  nodeId: string
): PipelineLocalUploadRecord[] | null {
  const parts = localUploadNodeParts(nodeId);
  if (!parts) return null;
  return current.flatMap((record) => {
    if (record.resourceId !== parts.resourceId) return [record];
    const files = record.files.filter((_, index) => index !== parts.fileIndex);
    return files.length ? [{ ...record, files }] : [];
  });
}

export type PipelineGraphClipboard =
  | {
      kind: "localUploadFile";
      file: PipelineLocalUploadRecord["files"][number];
      originPosition: NodePosition;
      resourceName: string;
      sourceDataset?: PipelineLocalUploadRecord["sourceDataset"];
    };

function copiedFileName(fileName: string): string {
  const extensionIndex = fileName.lastIndexOf(".");
  if (extensionIndex <= 0) return `${fileName} copy`;
  return `${fileName.slice(0, extensionIndex)} copy${fileName.slice(extensionIndex)}`;
}

function copiedDatasetName(name: string): string {
  return name.trim() ? `${name} copy` : "Dataset copy";
}

function clipboardResourceId(current: PipelineLocalUploadRecord[], createdAt: string): string {
  const seed = Number.isFinite(Date.parse(createdAt)) ? Date.parse(createdAt) : Date.now();
  const existingIds = new Set(current.map((record) => record.resourceId));
  let suffix = 1;
  let candidate = `clipboard-${seed}`;
  while (existingIds.has(candidate)) {
    suffix += 1;
    candidate = `clipboard-${seed}-${suffix}`;
  }
  return candidate;
}

export function pipelineGraphClipboardFromLocalUploadNode(
  current: PipelineLocalUploadRecord[],
  node: PipelineNode
): PipelineGraphClipboard | null {
  const parts = localUploadNodeParts(node.id);
  if (!parts) return null;
  const record = current.find((candidate) => candidate.resourceId === parts.resourceId);
  const file = record?.files[parts.fileIndex];
  if (!record || !file) return null;
  return {
    kind: "localUploadFile",
    file,
    originPosition: { x: node.x, y: node.y },
    resourceName: record.resourceName,
    sourceDataset: record.sourceDataset
  };
}

export function pipelineLocalUploadsWithPastedClipboard(
  current: PipelineLocalUploadRecord[],
  clipboard: PipelineGraphClipboard,
  createdAt = new Date().toISOString()
): { nodeId: string; nodePosition: NodePosition; uploads: PipelineLocalUploadRecord[] } {
  const datasetName = copiedDatasetName(clipboard.file.datasetName);
  const resourceId = clipboardResourceId(current, createdAt);
  const record: PipelineLocalUploadRecord = {
    resourceId,
    resourceName: copiedDatasetName(clipboard.resourceName),
    uploadedAt: createdAt,
    sourceDataset: clipboard.sourceDataset,
    files: [{
      ...clipboard.file,
      datasetName,
      fileName: copiedFileName(clipboard.file.fileName)
    }]
  };
  return {
    nodeId: `local-upload:${resourceId}:0`,
    nodePosition: {
      x: Math.min(96, clipboard.originPosition.x + 4),
      y: Math.min(96, clipboard.originPosition.y + 4)
    },
    uploads: [...current, record]
  };
}

export interface UsePipelineNodeInteractionControllerInput {
  clearJoinState: () => void;
  copiedNodeNotice: (name: string) => string;
  copiedRidNotice: string;
  duplicatedNodeNotice: (name: string) => string;
  joinDraft: JoinDraft | null;
  localUploads: PipelineLocalUploadRecord[];
  nodeRename: PipelineNodeRenameState;
  onNotice: (notice: string | null) => void;
  onSelect: (selection: Selection) => void;
  openLocalOutputDataset: (node: PipelineNode | null) => boolean;
  outputsPanelMode: PipelineOutputsPanelMode;
  removeLocalTransformNode: (nodeId: string) => boolean;
  renamedNotice: (name: string) => string;
  removedNotice: string;
  selectJoinRightNode: (node: PipelineNode) => boolean;
  selectUnionInputNode: (node: PipelineNode) => boolean;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setLocalTransforms: Dispatch<SetStateAction<PipelineLocalTransformRecord[]>>;
  setLocalUploads: Dispatch<SetStateAction<PipelineLocalUploadRecord[]>>;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  setNodeContextMenu: Dispatch<SetStateAction<PipelineNodeContextMenuState>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNodeRename: Dispatch<SetStateAction<PipelineNodeRenameState>>;
  setOutputTypeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPipelineCoachVisible: Dispatch<SetStateAction<boolean>>;
  setPreviewTab: Dispatch<SetStateAction<PreviewTab>>;
  setSelectedSyncIds: Dispatch<SetStateAction<string[]>>;
  setSelectedTransformNodeIds: Dispatch<SetStateAction<string[]>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
  pastedNodeNotice: (name: string) => string;
  updateLocalTransformNodeName: (nodeId: string, name: string) => boolean;
}

export interface PipelineNodeInteractionController {
  cancelNodeRename: () => void;
  clearActiveNodeSelection: () => void;
  closeCanvasFloatingUi: () => void;
  closeNodeContextMenu: () => void;
  copyGraphNode: (node: PipelineNode) => void;
  copyNodeRid: (node: PipelineNode) => void;
  duplicateGraphNode: (node: PipelineNode) => void;
  handleNodeClick: (node: PipelineNode, consumeSuppressedNodeClick: (nodeId: string) => boolean) => void;
  handleNodeRenameSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleNodeSelect: (node: PipelineNode) => void;
  openContextMenuNode: (node: PipelineNode) => void;
  openNodeContextMenuFromButton: (event: ReactMouseEvent<HTMLButtonElement>, node: PipelineNode) => void;
  openNodeContextMenuFromNode: (event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => void;
  openNodeRename: (node: PipelineNode) => void;
  pasteGraphNode: () => void;
  removeLocalPipelineNode: (nodeId: string) => boolean;
  canCopyGraphNode: (node: PipelineNode | null) => boolean;
  canDuplicateGraphNode: (node: PipelineNode | null) => boolean;
  canPasteGraphNode: () => boolean;
  setNodeRenameValue: (value: string) => void;
}

export function usePipelineNodeInteractionController({
  clearJoinState,
  copiedNodeNotice,
  copiedRidNotice,
  duplicatedNodeNotice,
  joinDraft,
  localUploads,
  nodeRename,
  onNotice,
  onSelect,
  openLocalOutputDataset,
  outputsPanelMode,
  removeLocalTransformNode,
  renamedNotice,
  removedNotice,
  selectJoinRightNode,
  selectUnionInputNode,
  setActionMenuOpen,
  setActiveNodeId,
  setLocalTransforms,
  setLocalUploads,
  setModelPickerOpen,
  setNodeContextMenu,
  setNodePositions,
  setNodeRename,
  setOutputTypeMenuOpen,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setPipelineCoachVisible,
  setPreviewTab,
  setSelectedSyncIds,
  setSelectedTransformNodeIds,
  setTransformEditorNodeId,
  pastedNodeNotice,
  updateLocalTransformNodeName
}: UsePipelineNodeInteractionControllerInput): PipelineNodeInteractionController {
  const [graphClipboard, setGraphClipboard] = useState<PipelineGraphClipboard | null>(null);
  const closeCanvasFloatingUi = useCallback(() => {
    setActionMenuOpen(false);
    setModelPickerOpen(false);
    setOutputTypeMenuOpen(false);
    setNodeContextMenu(null);
  }, [setActionMenuOpen, setModelPickerOpen, setNodeContextMenu, setOutputTypeMenuOpen]);

  const clearActiveNodeSelection = useCallback(() => {
    closeCanvasFloatingUi();
    clearJoinState();
    setActiveNodeId(null);
    setSelectedSyncIds([]);
    setSelectedTransformNodeIds([]);
    setPreviewTab("selection");
    onSelect(null);
  }, [
    clearJoinState,
    closeCanvasFloatingUi,
    onSelect,
    setActiveNodeId,
    setPreviewTab,
    setSelectedSyncIds,
    setSelectedTransformNodeIds
  ]);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      clearActiveNodeSelection();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [
    clearActiveNodeSelection
  ]);

  const handleNodeSelect = useCallback((node: PipelineNode) => {
    setSelectedTransformNodeIds([]);
    setActiveNodeId(node.id);
    setActionMenuOpen(true);
    setOutputTypeMenuOpen(false);
    clearJoinState();
    setPreviewTab(node.kind === "join" ? "join" : "selection");
    setSelectedSyncIds((current) => pipelineSelectedSyncIdsAfterNodeSelect(node, current));
    const nextOutputsPanelMode = pipelineOutputsPanelModeAfterNodeSelect(node, outputsPanelMode);
    if (pipelineShouldExpandOutputsPanelAfterNodeSelect(node, nextOutputsPanelMode)) {
      setOutputsCollapsed(false);
    }
    if (nextOutputsPanelMode !== outputsPanelMode) {
      setOutputsPanelMode(nextOutputsPanelMode);
    }
    onSelect(pipelineSelectionFromNode(node));
  }, [
    clearJoinState,
    onSelect,
    outputsPanelMode,
    setActionMenuOpen,
    setActiveNodeId,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPreviewTab,
    setSelectedSyncIds,
    setSelectedTransformNodeIds
  ]);

  const handleNodeClick = useCallback((node: PipelineNode, consumeSuppressedNodeClick: (nodeId: string) => boolean) => {
    if (consumeSuppressedNodeClick(node.id)) return;
    setNodeContextMenu(null);
    if (joinDraft) {
      if (node.id !== joinDraft.leftNodeId) {
        if (joinDraft.mode === "union") selectUnionInputNode(node);
        else selectJoinRightNode(node);
      }
      return;
    }
    handleNodeSelect(node);
  }, [handleNodeSelect, joinDraft, selectJoinRightNode, selectUnionInputNode, setNodeContextMenu]);

  const openNodeContextMenuFromButton = useCallback((event: ReactMouseEvent<HTMLButtonElement>, node: PipelineNode) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    handleNodeSelect(node);
    setActionMenuOpen(false);
    setNodeContextMenu({ nodeId: node.id, x: rect.right + 4, y: rect.top });
    setPipelineCoachVisible(false);
  }, [handleNodeSelect, setActionMenuOpen, setNodeContextMenu, setPipelineCoachVisible]);

  const openNodeContextMenuFromNode = useCallback((event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => {
    event.preventDefault();
    event.stopPropagation();
    handleNodeSelect(node);
    setActionMenuOpen(false);
    setNodeContextMenu({ nodeId: node.id, x: event.clientX, y: event.clientY });
    setPipelineCoachVisible(false);
  }, [handleNodeSelect, setActionMenuOpen, setNodeContextMenu, setPipelineCoachVisible]);

  const closeNodeContextMenu = useCallback(() => {
    setNodeContextMenu(null);
  }, [setNodeContextMenu]);

  const openNodeRename = useCallback((node: PipelineNode) => {
    setNodeContextMenu(null);
    setNodeRename({ nodeId: node.id, originalName: node.label, value: node.label });
  }, [setNodeContextMenu, setNodeRename]);

  const updateLocalUploadNodeName = useCallback((nodeId: string, name: string): boolean => {
    if (!pipelineLocalUploadsWithRenamedNode([], nodeId, name)) return false;
    setLocalUploads((current) => pipelineLocalUploadsWithRenamedNode(current, nodeId, name) ?? current);
    return true;
  }, [setLocalUploads]);

  const removeLocalUploadNode = useCallback((nodeId: string): boolean => {
    if (!pipelineLocalUploadsWithoutNode([], nodeId)) return false;
    setLocalUploads((current) => pipelineLocalUploadsWithoutNode(current, nodeId) ?? current);
    setLocalTransforms((current) => current.filter((record) => record.sourceNodeId !== nodeId));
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
    setLocalUploads,
    setNodeContextMenu,
    setNodeRename,
    setTransformEditorNodeId
  ]);

  const removeLocalPipelineNode = useCallback((nodeId: string): boolean => {
    if (removeLocalTransformNode(nodeId)) return true;
    return removeLocalUploadNode(nodeId);
  }, [removeLocalTransformNode, removeLocalUploadNode]);

  const handleNodeRenameSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!nodeRename) return;
    const name = nodeRename.value.trim();
    if (!name) return;
    if (updateLocalTransformNodeName(nodeRename.nodeId, name) || updateLocalUploadNodeName(nodeRename.nodeId, name)) {
      setActiveNodeId(nodeRename.nodeId);
      onNotice(renamedNotice(name));
    }
    setNodeRename(null);
  }, [
    nodeRename,
    onNotice,
    renamedNotice,
    setActiveNodeId,
    setNodeRename,
    updateLocalTransformNodeName,
    updateLocalUploadNodeName
  ]);

  const setNodeRenameValue = useCallback((value: string) => {
    setNodeRename((current) => current ? { ...current, value } : current);
  }, [setNodeRename]);

  const cancelNodeRename = useCallback(() => {
    setNodeRename(null);
  }, [setNodeRename]);

  const copyNodeRid = useCallback((node: PipelineNode) => {
    if (typeof navigator !== "undefined") {
      void navigator.clipboard?.writeText(pipelineNodeRid(node));
    }
    setNodeContextMenu(null);
    onNotice(copiedRidNotice);
  }, [copiedRidNotice, onNotice, setNodeContextMenu]);

  const canCopyGraphNode = useCallback((node: PipelineNode | null): boolean => {
    if (!node?.localPreview) return false;
    return Boolean(pipelineGraphClipboardFromLocalUploadNode(localUploads, node));
  }, [localUploads]);

  const canDuplicateGraphNode = useCallback((node: PipelineNode | null): boolean => canCopyGraphNode(node), [canCopyGraphNode]);

  const canPasteGraphNode = useCallback((): boolean => Boolean(graphClipboard), [graphClipboard]);

  const pasteClipboard = useCallback((clipboard: PipelineGraphClipboard, notice: (name: string) => string) => {
    const plan = pipelineLocalUploadsWithPastedClipboard(localUploads, clipboard);
    const pastedName = plan.uploads[plan.uploads.length - 1]?.files[0]?.datasetName ?? "";
    setLocalUploads(plan.uploads);
    setNodePositions((positions) => ({
      ...positions,
      [plan.nodeId]: plan.nodePosition
    }));
    setNodeContextMenu(null);
    setActiveNodeId(plan.nodeId);
    if (pastedName) onNotice(notice(pastedName));
  }, [localUploads, onNotice, setActiveNodeId, setLocalUploads, setNodeContextMenu, setNodePositions]);

  const copyGraphNode = useCallback((node: PipelineNode) => {
    const clipboard = pipelineGraphClipboardFromLocalUploadNode(localUploads, node);
    if (!clipboard) return;
    setGraphClipboard(clipboard);
    setNodeContextMenu(null);
    onNotice(copiedNodeNotice(node.label));
  }, [copiedNodeNotice, localUploads, onNotice, setNodeContextMenu]);

  const pasteGraphNode = useCallback(() => {
    if (!graphClipboard) return;
    pasteClipboard(graphClipboard, pastedNodeNotice);
  }, [graphClipboard, pasteClipboard, pastedNodeNotice]);

  const duplicateGraphNode = useCallback((node: PipelineNode) => {
    const clipboard = pipelineGraphClipboardFromLocalUploadNode(localUploads, node);
    if (!clipboard) return;
    setGraphClipboard(clipboard);
    pasteClipboard(clipboard, duplicatedNodeNotice);
  }, [duplicatedNodeNotice, localUploads, pasteClipboard]);

  const openContextMenuNode = useCallback((node: PipelineNode) => {
    closeNodeContextMenu();
    if (openLocalOutputDataset(node)) return;
    if (node.kind === "output") {
      setActiveNodeId(node.id);
      setSelectedSyncIds(pipelineOutputSyncIds(node));
      setActionMenuOpen(false);
      setOutputTypeMenuOpen(false);
      clearJoinState();
      setPreviewTab("selection");
      setOutputsCollapsed(false);
      setOutputsPanelMode(pipelineOutputsPanelModeAfterNodeOpen(node, outputsPanelMode));
      onSelect(pipelineSelectionFromNode(node));
      return;
    }
    handleNodeSelect(node);
  }, [
    clearJoinState,
    closeNodeContextMenu,
    handleNodeSelect,
    onSelect,
    openLocalOutputDataset,
    outputsPanelMode,
    setActionMenuOpen,
    setActiveNodeId,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPreviewTab,
    setSelectedSyncIds
  ]);

  return {
    cancelNodeRename,
    clearActiveNodeSelection,
    closeCanvasFloatingUi,
    closeNodeContextMenu,
    canCopyGraphNode,
    canDuplicateGraphNode,
    canPasteGraphNode,
    copyGraphNode,
    copyNodeRid,
    duplicateGraphNode,
    handleNodeClick,
    handleNodeRenameSubmit,
    handleNodeSelect,
    openContextMenuNode,
    openNodeContextMenuFromButton,
    openNodeContextMenuFromNode,
    openNodeRename,
    pasteGraphNode,
    removeLocalPipelineNode,
    setNodeRenameValue
  };
}

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import type {
  CanvasViewport,
  NodePosition,
  WorkflowLineageLayoutMode
} from "../../domain/WorkflowLineageModel";
import {
  pushWorkflowLineageGraphHistorySnapshot,
  restoredWorkflowLineageGraphEditSnapshot,
  workflowLineageGraphEditSnapshot,
  type WorkflowLineageGraphEditSnapshot
} from "./WorkflowLineageGraphHistory";

type GraphHistoryOptions = {
  graphColorMode: WorkflowLineageGraphColorMode;
  customColorGroups: WorkflowLineageCustomColorGroup[];
  graphLayoutMode: WorkflowLineageLayoutMode;
  hiddenNodeIds: string[];
  nodePositions: Record<string, NodePosition>;
  nodes: readonly WorkflowLineageNode[];
  selectedNodeIds: string[];
  scopeKey: string;
  setEditingTextNodeId: Dispatch<SetStateAction<string | null>>;
  setGraphColorMode: Dispatch<SetStateAction<WorkflowLineageGraphColorMode>>;
  setCustomColorGroups: Dispatch<SetStateAction<WorkflowLineageCustomColorGroup[]>>;
  setGraphLayoutMode: Dispatch<SetStateAction<WorkflowLineageLayoutMode>>;
  setHiddenNodeIds: Dispatch<SetStateAction<string[]>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedTextNodeId: Dispatch<SetStateAction<string | null>>;
  setTextNodes: Dispatch<SetStateAction<WorkflowLineageTextNode[]>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  textNodes: WorkflowLineageTextNode[];
  viewport: CanvasViewport;
  i18n: I18nApi;
};

export function useWorkflowLineageGraphHistory({
  customColorGroups,
  graphColorMode,
  graphLayoutMode,
  hiddenNodeIds,
  i18n,
  nodePositions,
  nodes,
  selectedNodeIds,
  scopeKey,
  setEditingTextNodeId,
  setGraphColorMode,
  setCustomColorGroups,
  setGraphLayoutMode,
  setHiddenNodeIds,
  setNodePositions,
  setNotice,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedTextNodeId,
  setTextNodes,
  setViewport,
  textNodes,
  viewport
}: GraphHistoryOptions) {
  const undoStackRef = useRef<WorkflowLineageGraphEditSnapshot[]>([]);
  const redoStackRef = useRef<WorkflowLineageGraphEditSnapshot[]>([]);
  const [historyRevision, setHistoryRevision] = useState(0);

  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryRevision((current) => current + 1);
  }, [scopeKey]);

  const captureGraphEditSnapshot = useCallback((): WorkflowLineageGraphEditSnapshot => (
    workflowLineageGraphEditSnapshot({
      colorMode: graphColorMode,
      customColorGroups,
      hiddenNodeIds,
      layoutMode: graphLayoutMode,
      nodePositions,
      selectedNodeIds,
      textNodes,
      viewport
    })
  ), [
    graphColorMode,
    customColorGroups,
    graphLayoutMode,
    hiddenNodeIds,
    nodePositions,
    selectedNodeIds,
    textNodes,
    viewport
  ]);

  const restoreGraphEditSnapshot = useCallback((snapshot: WorkflowLineageGraphEditSnapshot) => {
    const restored = restoredWorkflowLineageGraphEditSnapshot(snapshot, new Set(nodes.map((node) => node.id)));
    setGraphColorMode(restored.colorMode);
    setCustomColorGroups(restored.customColorGroups ?? []);
    setGraphLayoutMode(restored.layoutMode);
    setHiddenNodeIds(restored.hiddenNodeIds);
    setNodePositions(restored.nodePositions);
    setSelectedNodeIds(restored.selectedNodeIds);
    setSelectedNodeId(restored.selectedNodeIds.at(-1) ?? "");
    setSelectedTextNodeId(null);
    setEditingTextNodeId(null);
    setTextNodes(restored.textNodes);
    setViewport(restored.viewport);
  }, [
    nodes,
    setEditingTextNodeId,
    setGraphColorMode,
    setCustomColorGroups,
    setGraphLayoutMode,
    setHiddenNodeIds,
    setNodePositions,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedTextNodeId,
    setTextNodes,
    setViewport
  ]);

  const recordGraphChange = useCallback((snapshot?: WorkflowLineageGraphEditSnapshot) => {
    pushWorkflowLineageGraphHistorySnapshot(undoStackRef.current, snapshot ?? captureGraphEditSnapshot());
    redoStackRef.current = [];
    setHistoryRevision((current) => current + 1);
  }, [captureGraphEditSnapshot]);

  const clearGraphHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryRevision((current) => current + 1);
  }, []);

  const undoGraphChange = useCallback(() => {
    const snapshot = undoStackRef.current.pop();
    if (!snapshot) return;
    pushWorkflowLineageGraphHistorySnapshot(redoStackRef.current, captureGraphEditSnapshot());
    restoreGraphEditSnapshot(snapshot);
    setHistoryRevision((current) => current + 1);
    setNotice(i18n.t("workflowLineage.notice.undo"));
  }, [captureGraphEditSnapshot, i18n, restoreGraphEditSnapshot, setNotice]);

  const redoGraphChange = useCallback(() => {
    const snapshot = redoStackRef.current.pop();
    if (!snapshot) return;
    pushWorkflowLineageGraphHistorySnapshot(undoStackRef.current, captureGraphEditSnapshot());
    restoreGraphEditSnapshot(snapshot);
    setHistoryRevision((current) => current + 1);
    setNotice(i18n.t("workflowLineage.notice.redo"));
  }, [captureGraphEditSnapshot, i18n, restoreGraphEditSnapshot, setNotice]);

  return {
    canRedoGraphChange: historyRevision >= 0 && redoStackRef.current.length > 0,
    canUndoGraphChange: historyRevision >= 0 && undoStackRef.current.length > 0,
    captureGraphEditSnapshot,
    clearGraphHistory,
    recordGraphChange,
    redoGraphChange,
    undoGraphChange
  };
}

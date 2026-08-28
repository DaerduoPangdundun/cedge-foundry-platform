import { useEffect, useRef } from "react";
import type { WorkflowLineageNode, WorkflowLineageTextNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n/core";
import type { WorkflowLineageLayoutMode, WorkflowTab } from "../../domain/WorkflowLineageModel";
import {
  copyWorkflowLineageText,
  keyboardEventTargetsEditableControl
} from "../../controllers/WorkflowLineageControllerUtils";

export function useWorkflowLineageKeyboardShortcuts({
  activeTab,
  applyGraphLayout,
  copySelectedGraphNodes,
  deleteTextNode,
  enabled,
  exitPresentationMode,
  fitGraphToView,
  graphNodes,
  homeVisible,
  i18n,
  layoutSelectedGraphNodes,
  navigatePresentationFrame,
  onNotice,
  presentationFrameCount,
  presentationMode,
  redoGraphChange,
  removeNodesFromGraph,
  saveGraph,
  selectDirectionalNodes,
  selectedNodeIds,
  selectedNodes,
  selectedTextNodeId,
  setPreviewCollapsed,
  setSelectedTextNodeId,
  setTextNodeContextMenu,
  textNodes,
  undoGraphChange,
  updateGraphSelection,
  workshopAvailable
}: {
  activeTab: WorkflowTab;
  applyGraphLayout: (mode: WorkflowLineageLayoutMode) => void;
  copySelectedGraphNodes: () => Promise<void>;
  deleteTextNode: (id: string) => void;
  enabled: boolean;
  exitPresentationMode: () => void;
  fitGraphToView: () => void;
  graphNodes: readonly WorkflowLineageNode[];
  homeVisible: boolean;
  i18n: I18nApi;
  layoutSelectedGraphNodes: () => void;
  navigatePresentationFrame: (offset: -1 | 1) => void;
  onNotice: (notice: string) => void;
  presentationFrameCount: number;
  presentationMode: boolean;
  redoGraphChange: () => void;
  removeNodesFromGraph: (nodeIds: readonly string[]) => void;
  saveGraph: () => void;
  selectDirectionalNodes: (direction: "upstream" | "downstream", recursive: boolean) => void;
  selectedNodeIds: readonly string[];
  selectedNodes: readonly WorkflowLineageNode[];
  selectedTextNodeId: string | null;
  setPreviewCollapsed: (updater: (current: boolean) => boolean) => void;
  setSelectedTextNodeId: (id: string | null) => void;
  setTextNodeContextMenu: (menu: null) => void;
  textNodes: readonly WorkflowLineageTextNode[];
  undoGraphChange: () => void;
  updateGraphSelection: (nodeIds: readonly string[]) => void;
  workshopAvailable: boolean;
}) {
  const handlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  handlerRef.current = (event) => {
    if (homeVisible || activeTab !== "graph" || keyboardEventTargetsEditableControl(event)) return;
    const key = event.key.toLowerCase();
    const primaryModifier = event.ctrlKey || event.metaKey;
    if (primaryModifier && ((event.shiftKey && key === "z") || key === "y")) {
      event.preventDefault();
      redoGraphChange();
      return;
    }
    if (primaryModifier && key === "z") {
      event.preventDefault();
      undoGraphChange();
      return;
    }
    if (primaryModifier && key === "s") {
      event.preventDefault();
      saveGraph();
      return;
    }
    if (primaryModifier && event.shiftKey && key === "a") {
      event.preventDefault();
      applyGraphLayout("hierarchy");
      return;
    }
    if (primaryModifier && !event.shiftKey && key === "a") {
      event.preventDefault();
      updateGraphSelection(graphNodes.map((node) => node.id));
      return;
    }
    if (primaryModifier && key === "i") {
      event.preventDefault();
      const selectedSet = new Set(selectedNodeIds);
      updateGraphSelection(graphNodes.filter((node) => !selectedSet.has(node.id)).map((node) => node.id));
      return;
    }
    if (primaryModifier && key === "c") {
      event.preventDefault();
      const textNode = textNodes.find((node) => node.id === selectedTextNodeId);
      if (textNode) {
        void copyWorkflowLineageText(textNode.markdown).then((copied) => {
          onNotice(i18n.t(copied
            ? "workflowLineage.notice.textNodeCopied"
            : "workflowLineage.notice.selectedNodesCopyFailed"));
        });
      } else {
        void copySelectedGraphNodes();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (presentationMode) exitPresentationMode();
      updateGraphSelection([]);
      setSelectedTextNodeId(null);
      setTextNodeContextMenu(null);
      return;
    }
    if (!primaryModifier && !event.altKey && (event.key === "Delete" || event.key === "Backspace") && selectedTextNodeId) {
      event.preventDefault();
      deleteTextNode(selectedTextNodeId);
      return;
    }
    if (!primaryModifier && !event.altKey && (event.key === "Delete" || event.key === "Backspace") && selectedNodeIds.length) {
      event.preventDefault();
      removeNodesFromGraph(selectedNodeIds);
      return;
    }
    if (!primaryModifier && !event.altKey && (event.key === "," || event.key === ".") && presentationFrameCount) {
      event.preventDefault();
      navigatePresentationFrame(event.key === "," ? -1 : 1);
      return;
    }
    if (!primaryModifier && !event.altKey && (event.key === "Home" || event.key === "ArrowUp")) {
      event.preventDefault();
      fitGraphToView();
      return;
    }
    if (!primaryModifier && !event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      selectDirectionalNodes(event.key === "ArrowLeft" ? "upstream" : "downstream", event.shiftKey);
      return;
    }
    if (key === "l" && event.altKey) {
      event.preventDefault();
      applyGraphLayout("clusteredHierarchy");
      return;
    }
    if (key === "l" && event.shiftKey && !primaryModifier) {
      event.preventDefault();
      applyGraphLayout("hierarchy");
      return;
    }
    if (key === "l" && !event.shiftKey && !primaryModifier) {
      event.preventDefault();
      layoutSelectedGraphNodes();
      return;
    }
    if (!primaryModifier && !event.altKey && key === "g") {
      event.preventDefault();
      applyGraphLayout("grid");
      return;
    }
    if (!primaryModifier && !event.altKey && key === "v") {
      event.preventDefault();
      applyGraphLayout("vertical");
      return;
    }
    if (!primaryModifier && !event.altKey && key === "h") {
      event.preventDefault();
      applyGraphLayout("horizontal");
      return;
    }
    if (!primaryModifier && !event.altKey && key === "i" && workshopAvailable) {
      event.preventDefault();
      setPreviewCollapsed((current) => !current);
    }
  };

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    const handleKeyDown = (event: KeyboardEvent) => handlerRef.current(event);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [enabled]);
}

import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  defaultViewport,
  readWorkflowLineageLayout,
  writeWorkflowLineageLayout,
  type CanvasViewport,
  type DataConnectionMirrorLineageGraph,
  type NodePosition,
  type ResourceFilter,
  type WorkflowLineageLayoutStorage,
  type WorkflowTab
} from "../domain/WorkflowLineageModel";

export function useWorkflowLineageControllerLifecycle({
  appliedDraftSessionRef,
  appliedFocusResourceRef,
  codeLineageReset,
  closeTextNodeContextMenu,
  currentProjectId,
  dataConnectionLineageGraph,
  layoutStorageKey,
  leftCollapsed,
  nodePositions,
  nodes,
  previewCollapsed,
  rightCollapsed,
  selectedNodeId,
  setActiveTab,
  setFilter,
  setHiddenNodeIds,
  setHomeVisible,
  setLeftCollapsed,
  setLocalQuery,
  setNodePositions,
  setPreviewCollapsed,
  setRightCollapsed,
  setSelectedNodeId,
  setSelectedNodeIds,
  setStoredLayout,
  setToolbarSearchOpen,
  setViewport,
  skipNextLayoutWriteRef,
  textNodeContextMenuOpen,
  viewport
}: {
  appliedDraftSessionRef: MutableRefObject<string>;
  appliedFocusResourceRef: MutableRefObject<string>;
  codeLineageReset: () => void;
  closeTextNodeContextMenu: () => void;
  currentProjectId: string | null;
  dataConnectionLineageGraph: DataConnectionMirrorLineageGraph | null;
  layoutStorageKey: string;
  leftCollapsed: boolean;
  nodePositions: Record<string, NodePosition>;
  nodes: readonly WorkflowLineageNode[];
  previewCollapsed: boolean;
  rightCollapsed: boolean;
  selectedNodeId: string;
  setActiveTab: Dispatch<SetStateAction<WorkflowTab>>;
  setFilter: Dispatch<SetStateAction<ResourceFilter>>;
  setHiddenNodeIds: Dispatch<SetStateAction<string[]>>;
  setHomeVisible: Dispatch<SetStateAction<boolean>>;
  setLeftCollapsed: Dispatch<SetStateAction<boolean>>;
  setLocalQuery: Dispatch<SetStateAction<string>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setPreviewCollapsed: Dispatch<SetStateAction<boolean>>;
  setRightCollapsed: Dispatch<SetStateAction<boolean>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setStoredLayout: Dispatch<SetStateAction<WorkflowLineageLayoutStorage>>;
  setToolbarSearchOpen: Dispatch<SetStateAction<boolean>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  skipNextLayoutWriteRef: MutableRefObject<boolean>;
  textNodeContextMenuOpen: boolean;
  viewport: CanvasViewport;
}) {
  useEffect(() => {
    setSelectedNodeId("");
    setSelectedNodeIds([]);
    setHiddenNodeIds([]);
    appliedFocusResourceRef.current = "";
    appliedDraftSessionRef.current = "";
  }, [currentProjectId]);

  useEffect(() => {
    if (!dataConnectionLineageGraph) return;
    setHomeVisible(false);
    setActiveTab("graph");
    setFilter("all");
    setLocalQuery("");
    setToolbarSearchOpen(false);
    setLeftCollapsed(true);
    setRightCollapsed(true);
    setPreviewCollapsed(false);
    setSelectedNodeId(dataConnectionLineageGraph.seed.datasetNodeId);
    setSelectedNodeIds([dataConnectionLineageGraph.seed.datasetNodeId]);
    codeLineageReset();
    setViewport(defaultViewport);
  }, [dataConnectionLineageGraph?.seed.tableId]);

  useEffect(() => {
    const nextLayout = readWorkflowLineageLayout(layoutStorageKey);
    skipNextLayoutWriteRef.current = true;
    setStoredLayout(nextLayout);
    setNodePositions(nextLayout.nodePositions ?? {});
    setViewport(nextLayout.viewport ?? defaultViewport);
    setLeftCollapsed(nextLayout.leftCollapsed ?? true);
    setRightCollapsed(nextLayout.rightCollapsed ?? true);
    setPreviewCollapsed(nextLayout.previewCollapsed ?? true);
  }, [layoutStorageKey]);

  useEffect(() => {
    if (skipNextLayoutWriteRef.current) {
      skipNextLayoutWriteRef.current = false;
      return;
    }
    writeWorkflowLineageLayout({
      version: 2,
      nodePositions,
      viewport,
      leftCollapsed,
      rightCollapsed,
      previewCollapsed
    }, layoutStorageKey);
  }, [layoutStorageKey, leftCollapsed, nodePositions, previewCollapsed, rightCollapsed, viewport]);

  useEffect(() => {
    if (!textNodeContextMenuOpen || typeof window === "undefined") return undefined;
    const closeContextMenu = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".workflow-lineage-text-node-context-menu")) return;
      closeTextNodeContextMenu();
    };
    window.addEventListener("pointerdown", closeContextMenu);
    return () => window.removeEventListener("pointerdown", closeContextMenu);
  }, [closeTextNodeContextMenu, textNodeContextMenuOpen]);

  useEffect(() => {
    setSelectedNodeIds((current) => {
      if (!selectedNodeId) return current.length ? [] : current;
      return current.includes(selectedNodeId) ? current : [selectedNodeId];
    });
  }, [selectedNodeId]);

  useEffect(() => {
    const visibleNodeIds = new Set(nodes.map((node) => node.id));
    setNodePositions((current) => {
      const entries = Object.entries(current);
      const retainedEntries = entries.filter(([nodeId]) => visibleNodeIds.has(nodeId));
      return retainedEntries.length === entries.length ? current : Object.fromEntries(retainedEntries);
    });
  }, [nodes]);
}

import type { Dispatch, SetStateAction } from "react";
import type {
  WorkflowLineageEdge,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import {
  layoutPositionsForNodes,
  workflowLineageDirectionalSelectionNodeIds,
  type CanvasInteractionMode,
  type NodePosition,
  type WorkflowLineageLayoutMode
} from "../../domain/WorkflowLineageModel";
import { copyWorkflowLineageText } from "../../controllers/WorkflowLineageControllerUtils";
import type { WorkflowLineageGraphEditSnapshot } from "../history/WorkflowLineageGraphHistory";

export function createWorkflowLineageGraphSelectionActions({
  applyGraphLayout,
  catalogEdges,
  displayNodes,
  fitGraphToView,
  graphEdges,
  graphLayoutMode,
  graphNodes,
  hiddenNodeIdSet,
  i18n,
  nodeById,
  nodeCount,
  recordGraphChange,
  selectedNodeIds,
  selectedNodes,
  setCanvasInteractionMode,
  setHiddenNodeIds,
  setLeftCollapsed,
  setLocalQuery,
  setNodePositions,
  setNotice,
  setSelectedNodeId,
  setSelectedNodeIds,
  setToolbarSearchOpen
}: {
  applyGraphLayout: (mode: WorkflowLineageLayoutMode) => void;
  catalogEdges: WorkflowLineageEdge[];
  displayNodes: WorkflowLineageNode[];
  fitGraphToView: (nodesOverride?: WorkflowLineageNode[]) => void;
  graphEdges: WorkflowLineageEdge[];
  graphLayoutMode: WorkflowLineageLayoutMode;
  graphNodes: WorkflowLineageNode[];
  hiddenNodeIdSet: Set<string>;
  i18n: I18nApi;
  nodeById: Map<string, WorkflowLineageNode>;
  nodeCount: number;
  recordGraphChange: (snapshot?: WorkflowLineageGraphEditSnapshot) => void;
  selectedNodeIds: string[];
  selectedNodes: WorkflowLineageNode[];
  setCanvasInteractionMode: Dispatch<SetStateAction<CanvasInteractionMode>>;
  setHiddenNodeIds: Dispatch<SetStateAction<string[]>>;
  setLeftCollapsed: Dispatch<SetStateAction<boolean>>;
  setLocalQuery: Dispatch<SetStateAction<string>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setToolbarSearchOpen: Dispatch<SetStateAction<boolean>>;
}) {
  function updateGraphSelection(nextNodeIds: readonly string[]) {
    const visibleNodeIdSet = new Set(graphNodes.map((node) => node.id));
    const next = Array.from(new Set(nextNodeIds.filter((nodeId) => visibleNodeIdSet.has(nodeId))));
    setSelectedNodeIds(next);
    setSelectedNodeId(next.at(-1) ?? "");
    if (next.length) setCanvasInteractionMode("select");
  }

  function removeNodesFromGraph(nodeIds: readonly string[]) {
    const nextNodeIds = Array.from(new Set(nodeIds.filter((nodeId) => nodeById.has(nodeId) && !hiddenNodeIdSet.has(nodeId))));
    if (!nextNodeIds.length) return;
    recordGraphChange();
    setHiddenNodeIds((current) => Array.from(new Set([...current, ...nextNodeIds])));
    updateGraphSelection([]);
    setToolbarSearchOpen(true);
    setNotice(i18n.t("workflowLineage.notice.nodesRemovedFromGraph", { count: i18n.number(nextNodeIds.length) }));
  }

  function restoreNodesToGraph(nodeIds: readonly string[]) {
    const requestedNodeIds = new Set(nodeIds.filter((nodeId) => nodeById.has(nodeId)));
    for (const nodeId of [...requestedNodeIds]) {
      if (nodeById.get(nodeId)?.kind !== "workshop") continue;
      workflowLineageDirectionalSelectionNodeIds(
        displayNodes,
        catalogEdges,
        [nodeId],
        "upstream",
        true
      ).forEach((dependencyNodeId) => requestedNodeIds.add(dependencyNodeId));
    }
    const restoreNodeIdSet = new Set([...requestedNodeIds].filter((nodeId) => hiddenNodeIdSet.has(nodeId)));
    if (!restoreNodeIdSet.size) return;
    recordGraphChange();
    setHiddenNodeIds((current) => current.filter((nodeId) => !restoreNodeIdSet.has(nodeId)));
    const restoredNodeIds = displayNodes.filter((node) => restoreNodeIdSet.has(node.id)).map((node) => node.id);
    setSelectedNodeIds(restoredNodeIds);
    setSelectedNodeId(restoredNodeIds.at(-1) ?? "");
    setLeftCollapsed(false);
    setToolbarSearchOpen(false);
    setLocalQuery("");
    setNotice(i18n.t("workflowLineage.notice.nodesRestoredToGraph", { count: i18n.number(restoredNodeIds.length) }));
    requestAnimationFrame(() => fitGraphToView(
      displayNodes.filter((node) => !hiddenNodeIdSet.has(node.id) || restoreNodeIdSet.has(node.id))
    ));
  }

  function selectDirectionalNodes(direction: "upstream" | "downstream", recursive: boolean) {
    const nextNodeIdSet = workflowLineageDirectionalSelectionNodeIds(
      graphNodes,
      graphEdges,
      selectedNodeIds,
      direction,
      recursive
    );
    updateGraphSelection(graphNodes.filter((node) => nextNodeIdSet.has(node.id)).map((node) => node.id));
  }

  async function copySelectedGraphNodes() {
    if (!selectedNodes.length) return;
    const copied = await copyWorkflowLineageText(selectedNodes.map((node) => node.label).join("\n"));
    setNotice(i18n.t(copied
      ? "workflowLineage.notice.selectedNodesCopied"
      : "workflowLineage.notice.selectedNodesCopyFailed", {
      count: i18n.number(selectedNodes.length)
    }));
  }

  function layoutSelectedGraphNodes() {
    if (selectedNodes.length < 2 || selectedNodes.length === nodeCount) {
      applyGraphLayout(graphLayoutMode);
      return;
    }
    recordGraphChange();
    const positions = layoutPositionsForNodes(selectedNodes, graphLayoutMode, true, graphEdges);
    const currentMinX = Math.min(...selectedNodes.map((node) => node.x));
    const currentMinY = Math.min(...selectedNodes.map((node) => node.y));
    const nextMinX = Math.min(...Object.values(positions).map((position) => position.x));
    const nextMinY = Math.min(...Object.values(positions).map((position) => position.y));
    const nextPositions = Object.fromEntries(Object.entries(positions).map(([nodeId, position]) => [nodeId, {
      x: position.x - nextMinX + currentMinX,
      y: position.y - nextMinY + currentMinY
    }]));
    setNodePositions((current) => ({
      ...current,
      ...nextPositions
    }));
    fitGraphToView(selectedNodes.map(node => ({ ...node, ...nextPositions[node.id] })));
    setNotice(i18n.t("workflowLineage.notice.selectedNodesLaidOut", { count: i18n.number(selectedNodes.length) }));
  }

  return {
    copySelectedGraphNodes,
    layoutSelectedGraphNodes,
    removeNodesFromGraph,
    restoreNodesToGraph,
    selectDirectionalNodes,
    updateGraphSelection
  };
}

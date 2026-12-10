import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";
import {
  layoutPositionsForNodes,
  type NodePosition,
  type WorkflowLineageLayoutMode
} from "../../domain/WorkflowLineageModel";
import type { WorkflowLineageGraphEditSnapshot } from "../history/WorkflowLineageGraphHistory";

type LayoutActionsOptions = {
  centerNode: (node: WorkflowLineageNode) => void;
  fitGraphToView: (nodes?: WorkflowLineageNode[]) => void;
  graphMemberNodes: WorkflowLineageNode[];
  edges?: readonly WorkflowLineageEdge[];
  i18n: I18nApi;
  nodes: readonly WorkflowLineageNode[];
  recordGraphChange: (snapshot?: WorkflowLineageGraphEditSnapshot) => void;
  selectedNode: WorkflowLineageNode | null | undefined;
  setGraphLayoutMode: Dispatch<SetStateAction<WorkflowLineageLayoutMode>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
};

export function useWorkflowLineageLayoutActions({
  centerNode,
  fitGraphToView,
  graphMemberNodes,
  edges = [],
  i18n,
  nodes,
  recordGraphChange,
  selectedNode,
  setGraphLayoutMode,
  setNodePositions,
  setNotice
}: LayoutActionsOptions) {
  const applyGraphLayout = useCallback((mode: WorkflowLineageLayoutMode) => {
    recordGraphChange();
    const positions = layoutPositionsForNodes(graphMemberNodes, mode, true, edges);
    setGraphLayoutMode(mode);
    setNodePositions(current => ({ ...current, ...positions }));
    const nextNodes = graphMemberNodes.map((node) => {
      const position = positions[node.id];
      return position ? { ...node, ...position } : node;
    });
    fitGraphToView(nextNodes);
    setNotice(i18n.t("workflowLineage.notice.layoutModeApplied", {
      mode: i18n.t(`workflowLineage.layoutMode.${mode}` as MessageKey)
    }));
  }, [
    fitGraphToView,
    graphMemberNodes,
    edges,
    i18n,
    recordGraphChange,
    setGraphLayoutMode,
    setNodePositions,
    setNotice
  ]);

  const autoLayoutGraph = useCallback(() => {
    applyGraphLayout("hierarchy");
  }, [applyGraphLayout]);

  const resetLayout = useCallback(() => {
    recordGraphChange();
    setNodePositions({});
    const memberIds = new Set(graphMemberNodes.map(node => node.id));
    const resetNodes = nodes.filter(node => memberIds.has(node.id));
    fitGraphToView([...resetNodes]);
    setNotice(i18n.t("workflowLineage.notice.resetLayout"));
  }, [fitGraphToView, graphMemberNodes, nodes, i18n, recordGraphChange, setNodePositions, setNotice]);

  const resetSelectedNodePosition = useCallback(() => {
    if (!selectedNode) return;
    recordGraphChange();
    setNodePositions((current) => {
      const next = { ...current };
      delete next[selectedNode.id];
      return next;
    });
    const canonical = nodes.find((node) => node.id === selectedNode.id);
    if (canonical) centerNode(canonical);
    setNotice(i18n.t("workflowLineage.notice.nodeReset", { name: selectedNode.label }));
  }, [centerNode, i18n, nodes, recordGraphChange, selectedNode, setNodePositions, setNotice]);

  return {
    applyGraphLayout,
    autoLayoutGraph,
    resetLayout,
    resetSelectedNodePosition
  };
}

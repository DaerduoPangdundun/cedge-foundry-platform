import { useEffect, useMemo, useState } from "react";
import type {
  WorkflowLineageBranchResource,
  WorkflowLineageEdge,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import { branchResourceNodeId } from "../domain/WorkflowLineageModel";

export function useWorkflowLineagePinnedDetails({
  branchResources,
  edges,
  nodes,
  scopeKey,
  selectedNode
}: {
  branchResources: readonly WorkflowLineageBranchResource[];
  edges: readonly WorkflowLineageEdge[];
  nodes: readonly WorkflowLineageNode[];
  scopeKey: string;
  selectedNode: WorkflowLineageNode | undefined;
}) {
  const [pinnedNodeId, setPinnedNodeId] = useState<string | null>(null);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const pinnedNode = pinnedNodeId ? nodeById.get(pinnedNodeId) : undefined;
  const detailsNode = pinnedNode ?? selectedNode;
  const detailsRelatedEdges = useMemo(
    () => detailsNode
      ? edges.filter((edge) => edge.from === detailsNode.id || edge.to === detailsNode.id)
      : [],
    [detailsNode, edges]
  );
  const detailsResources = useMemo(
    () => detailsNode
      ? branchResources.filter((resource) => resource.nodeId === detailsNode.id
        || detailsNode.resourceId === resource.id
        || branchResourceNodeId(resource.id) === detailsNode.id)
      : [],
    [branchResources, detailsNode]
  );

  useEffect(() => {
    setPinnedNodeId(null);
  }, [scopeKey]);

  useEffect(() => {
    if (pinnedNodeId && !nodeById.has(pinnedNodeId)) setPinnedNodeId(null);
  }, [nodeById, pinnedNodeId]);

  function setDetailsPinned(pinned: boolean) {
    setPinnedNodeId(pinned && selectedNode ? selectedNode.id : null);
  }

  return {
    detailsNode,
    detailsPinned: Boolean(pinnedNode),
    detailsRelatedEdges,
    detailsResources,
    pinnedNodeId,
    setDetailsPinned
  };
}

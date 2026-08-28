import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  WorkflowLineageEdge,
  WorkflowLineageNode,
  WorkflowLineageNodeKind
} from "#shared/workflow-lineage";

export type WorkflowLineageNodeDependencyGroup = {
  count: number;
  defaultCollapsed: boolean;
  direction: "upstream" | "downstream";
  edgeIds: string[];
  expanded: boolean;
  icon: string;
  id: string;
  kind: WorkflowLineageNodeKind;
  nodeId: string;
};

type DependencyModel = {
  groupsByNodeId: Map<string, WorkflowLineageNodeDependencyGroup[]>;
  visibleEdgeIds: Set<string>;
};

export function workflowLineageOfficialHiddenEdge(edge: WorkflowLineageEdge): boolean {
  const relationType = edge.relationType.trim().toLowerCase();
  return relationType === "action_reads_object_type"
    || relationType === "action_declared_object_type"
    || /(^|_)object(?:_type)?_link(?:_|$)/.test(relationType)
    || /(^|_)linkage(?:_|$)/.test(relationType);
}

export function workflowLineageNodeDependencyModel(
  nodes: readonly WorkflowLineageNode[],
  edges: readonly WorkflowLineageEdge[],
  edgeVisibilityOverrides: Readonly<Record<string, boolean>> = {}
): DependencyModel {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const visibleEdgeIds = new Set<string>();
  const groupDrafts = new Map<string, Omit<WorkflowLineageNodeDependencyGroup, "expanded">>();

  const edgeIsVisible = (edge: WorkflowLineageEdge) => (
    edgeVisibilityOverrides[edge.id] ?? !workflowLineageOfficialHiddenEdge(edge)
  );

  for (const edge of edges) {
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) continue;
    if (edgeIsVisible(edge)) visibleEdgeIds.add(edge.id);
    addGroup(from, to, edge, "downstream");
    addGroup(to, from, edge, "upstream");
  }

  const groupsByNodeId = new Map<string, WorkflowLineageNodeDependencyGroup[]>();
  for (const draft of groupDrafts.values()) {
    const group = {
      ...draft,
      expanded: draft.edgeIds.every((edgeId) => visibleEdgeIds.has(edgeId))
    };
    const groups = groupsByNodeId.get(group.nodeId) ?? [];
    groups.push(group);
    groupsByNodeId.set(group.nodeId, groups);
  }
  for (const groups of groupsByNodeId.values()) {
    groups.sort((left, right) => (
      left.direction.localeCompare(right.direction)
      || left.kind.localeCompare(right.kind)
      || left.id.localeCompare(right.id)
    ));
  }

  return { groupsByNodeId, visibleEdgeIds };

  function addGroup(
    anchor: WorkflowLineageNode,
    dependency: WorkflowLineageNode,
    edge: WorkflowLineageEdge,
    direction: "upstream" | "downstream"
  ) {
    const id = `${anchor.id}:${direction}:${dependency.kind}`;
    const current = groupDrafts.get(id);
    if (current) {
      current.edgeIds.push(edge.id);
      current.count += 1;
      current.defaultCollapsed = current.defaultCollapsed || workflowLineageOfficialHiddenEdge(edge);
      return;
    }
    groupDrafts.set(id, {
      count: 1,
      defaultCollapsed: workflowLineageOfficialHiddenEdge(edge),
      direction,
      edgeIds: [edge.id],
      icon: dependency.icon,
      id,
      kind: dependency.kind,
      nodeId: anchor.id
    });
  }
}

export function useWorkflowLineageNodeDependencies({
  edges,
  nodes,
  scopeKey
}: {
  edges: readonly WorkflowLineageEdge[];
  nodes: readonly WorkflowLineageNode[];
  scopeKey: string;
}) {
  const [edgeVisibilityOverrides, setEdgeVisibilityOverrides] = useState<Record<string, boolean>>({});
  const edgeSignature = useMemo(
    () => edges.map((edge) => `${edge.id}:${edge.relationType}`).sort().join("|"),
    [edges]
  );

  useEffect(() => {
    setEdgeVisibilityOverrides({});
  }, [edgeSignature, scopeKey]);

  const model = useMemo(
    () => workflowLineageNodeDependencyModel(nodes, edges, edgeVisibilityOverrides),
    [edgeVisibilityOverrides, edges, nodes]
  );

  const toggleDependencyGroup = useCallback((group: WorkflowLineageNodeDependencyGroup) => {
    setEdgeVisibilityOverrides((current) => {
      const currentModel = workflowLineageNodeDependencyModel(nodes, edges, current);
      const currentGroup = currentModel.groupsByNodeId
        .get(group.nodeId)
        ?.find((candidate) => candidate.id === group.id);
      if (!currentGroup) return current;
      const nextVisible = !currentGroup.expanded;
      const next = { ...current };
      for (const edgeId of currentGroup.edgeIds) next[edgeId] = nextVisible;
      return next;
    });
  }, [edges, nodes]);

  return {
    dependencyGroupsByNodeId: model.groupsByNodeId,
    toggleDependencyGroup,
    visibleDependencyEdgeIds: model.visibleEdgeIds
  };
}

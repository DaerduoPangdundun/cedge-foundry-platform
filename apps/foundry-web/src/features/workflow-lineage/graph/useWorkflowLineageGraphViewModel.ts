import { useMemo } from "react";
import type {
  WorkflowLineageAipUsageMetric,
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageBranchResource,
  WorkflowLineageEdge,
  WorkflowLineageGraphColorMode,
  WorkflowLineageGraphDependencyScope,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n/core";
import type { MessageKey } from "../../../i18n";
import { matchesQuery } from "../../../shared/utils";
import {
  branchResourceNodeId,
  isActionLikeNode,
  isObjectLikeNode,
  workflowLineageDependencyNodeIds,
  type NodePosition,
  type ResourceFilter,
  type WorkflowLineageLayoutMode
} from "../domain/WorkflowLineageModel";
import {
  workflowLineageAipUsage,
  workflowLineageAipUsageValue
} from "../panels/WorkflowLineageAipUsagePanel";

export function useWorkflowLineageGraphViewModel({
  aipUsageOutcome,
  branchResourceQuery,
  branchResources,
  codeLineageActive,
  edges,
  effectiveQuery,
  filter,
  graphColorMode,
  graphDependencyScope,
  graphLayoutMode,
  hiddenNodeIds,
  i18n,
  localQuery,
  nodePositions,
  nodes,
  selectedNodeId,
  selectedNodeIds,
  visibleDependencyEdgeIds
}: {
  aipUsageOutcome: WorkflowLineageAipUsageOutcome;
  branchResourceQuery: string;
  branchResources: readonly WorkflowLineageBranchResource[];
  codeLineageActive: boolean;
  edges: readonly WorkflowLineageEdge[];
  effectiveQuery: string;
  filter: ResourceFilter;
  graphColorMode: WorkflowLineageGraphColorMode;
  graphDependencyScope: WorkflowLineageGraphDependencyScope;
  graphLayoutMode: WorkflowLineageLayoutMode;
  hiddenNodeIds: readonly string[];
  i18n: I18nApi;
  localQuery: string;
  nodePositions: Readonly<Record<string, NodePosition>>;
  nodes: readonly WorkflowLineageNode[];
  selectedNodeId: string;
  selectedNodeIds: readonly string[];
  visibleDependencyEdgeIds?: ReadonlySet<string>;
}) {
  const displayNodes = useMemo(
    () => nodes.map((node) => {
      const position = nodePositions[node.id];
      return position ? { ...node, x: position.x, y: position.y } : node;
    }),
    [nodePositions, nodes]
  );
  const hiddenNodeIdSet = useMemo(() => new Set(hiddenNodeIds), [hiddenNodeIds]);
  const graphMemberNodes = useMemo(
    () => displayNodes.filter((node) => !hiddenNodeIdSet.has(node.id)),
    [displayNodes, hiddenNodeIdSet]
  );
  const nodeById = useMemo(() => new Map(displayNodes.map((node) => [node.id, node])), [displayNodes]);
  const selectedNodeIdSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedNodes = useMemo(
    () => selectedNodeIds.flatMap((nodeId) => {
      const node = nodeById.get(nodeId);
      return node ? [node] : [];
    }),
    [nodeById, selectedNodeIds]
  );
  const aipUsageNodes = useMemo(
    () => graphMemberNodes.filter((node) => workflowLineageAipUsage(node)),
    [graphMemberNodes]
  );
  const selectedAipUsageNodes = useMemo(() => {
    const selected = selectedNodes.filter((node) => workflowLineageAipUsage(node));
    if (selected.length) return selected;
    const modelUsageNodes = aipUsageNodes.filter((node) => node.kind === "model");
    return modelUsageNodes.length ? modelUsageNodes : aipUsageNodes;
  }, [aipUsageNodes, selectedNodes]);
  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) : undefined;
  const dependencyVisibleEdges = useMemo(
    () => visibleDependencyEdgeIds
      ? edges.filter((edge) => visibleDependencyEdgeIds.has(edge.id))
      : edges,
    [edges, visibleDependencyEdgeIds]
  );
  const connectedNodeIds = useMemo(() => new Set(
    dependencyVisibleEdges
      .filter((edge) => selectedNodeIdSet.has(edge.from) || selectedNodeIdSet.has(edge.to))
      .flatMap((edge) => [edge.from, edge.to])
  ), [dependencyVisibleEdges, selectedNodeIdSet]);
  const dependencyNodeIds = useMemo(
    () => workflowLineageDependencyNodeIds(graphMemberNodes, dependencyVisibleEdges, selectedNodeIds, graphDependencyScope),
    [dependencyVisibleEdges, graphDependencyScope, graphMemberNodes, selectedNodeIds]
  );
  const visibleNodes = useMemo(() => graphMemberNodes.filter((node) => {
    if (!dependencyNodeIds.has(node.id)) return false;
    if (filter === "branch" && node.branchState === "live") return false;
    if (filter === "issues" && node.status !== "partial" && node.status !== "blocked") return false;
    if (filter === "objects" && !isObjectLikeNode(node)) return false;
    if (filter === "actions" && !isActionLikeNode(node)) return false;
    return matchesQuery(effectiveQuery, node.label, node.subtitle, node.kind, node.status, node.provenance.sourceContract);
  }), [dependencyNodeIds, effectiveQuery, filter, graphMemberNodes]);
  const hiddenMatchingNodes = useMemo(
    () => displayNodes.filter((node) => hiddenNodeIdSet.has(node.id)
      && matchesQuery(localQuery, node.label, node.subtitle, node.kind, node.status, node.provenance.sourceContract)),
    [displayNodes, hiddenNodeIdSet, localQuery]
  );
  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => dependencyVisibleEdges.filter((edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to)),
    [dependencyVisibleEdges, visibleNodeIds]
  );
  const graphNodes = codeLineageActive ? [] : visibleNodes;
  const graphNodeIds = useMemo(() => new Set(graphNodes.map((node) => node.id)), [graphNodes]);
  const graphEdges = useMemo(
    () => codeLineageActive
      ? []
      : visibleEdges.filter((edge) => graphNodeIds.has(edge.from) && graphNodeIds.has(edge.to)),
    [codeLineageActive, graphNodeIds, visibleEdges]
  );
  const visibleResources = branchResources.filter((resource) => {
    if (filter === "issues" && resource.status !== "partial" && resource.status !== "blocked") return false;
    return matchesQuery(effectiveQuery, resource.name, resource.kind, resource.change, resource.summary);
  });
  const branchPanelResources = branchResources.filter((resource) => matchesQuery(
    branchResourceQuery.trim().toLowerCase(),
    resource.name,
    resource.kind,
    resource.change,
    resource.summary
  ));
  const hiddenBranchResourceNodeIds = branchResources
    .map((resource) => branchResourceNodeId(resource.id))
    .filter((nodeId) => hiddenNodeIdSet.has(nodeId));
  const relatedEdges = selectedNode
    ? edges.filter((edge) => edge.from === selectedNode.id || edge.to === selectedNode.id)
    : [];
  const selectedResources = selectedNode
    ? branchResources.filter((resource) => resource.nodeId === selectedNode.id
      || selectedNode.resourceId === resource.id
      || branchResourceNodeId(resource.id) === selectedNode.id)
    : [];
  const resourceCountByNodeId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const resource of branchResources) {
      const resourceNodeId = branchResourceNodeId(resource.id);
      counts.set(resourceNodeId, (counts.get(resourceNodeId) ?? 0) + 1);
      if (resource.nodeId) counts.set(resource.nodeId, (counts.get(resource.nodeId) ?? 0) + 1);
    }
    return counts;
  }, [branchResources]);
  const relationMetricsByNodeId = useMemo(() => {
    const metrics = new Map<string, { upstream: number; downstream: number; resources: number }>();
    const ensure = (nodeId: string) => {
      const current = metrics.get(nodeId);
      if (current) return current;
      const next = { upstream: 0, downstream: 0, resources: 0 };
      metrics.set(nodeId, next);
      return next;
    };
    for (const edge of edges) {
      ensure(edge.from).downstream += 1;
      ensure(edge.to).upstream += 1;
    }
    for (const [nodeId, resources] of resourceCountByNodeId) ensure(nodeId).resources = resources;
    return metrics;
  }, [edges, resourceCountByNodeId]);
  const activeAipUsageMetric: WorkflowLineageAipUsageMetric = graphColorMode === "tokenUsage"
    ? "token_usage"
    : "model_requests";
  const maxAipUsageValue = Math.max(1, ...aipUsageNodes.map((node) => {
    const usage = workflowLineageAipUsage(node);
    return usage ? workflowLineageAipUsageValue(usage, activeAipUsageMetric, aipUsageOutcome) : 0;
  }));

  return {
    activeAipUsageMetric,
    aipUsageNodes,
    branchPanelResources,
    connectedNodeIds,
    displayNodes,
    graphColorModeLabel: i18n.t(`workflowLineage.colorMode.${graphColorMode}` as MessageKey),
    graphDependencyScopeLabel: i18n.t(`workflowLineage.dependencyScope.${graphDependencyScope}` as MessageKey),
    graphEdges,
    graphLayoutModeLabel: i18n.t(`workflowLineage.layoutMode.${graphLayoutMode}` as MessageKey),
    graphMemberNodes,
    graphNodes,
    hiddenBranchResourceNodeIds,
    hiddenMatchingNodes,
    hiddenNodeIdSet,
    maxAipUsageValue,
    nodeById,
    relatedEdges,
    relationMetricsByNodeId,
    resourceCountByNodeId,
    selectedAipUsageNodes,
    selectedNode,
    selectedNodeIdSet,
    selectedNodes,
    selectedResources,
    visibleNodes,
    visibleResources
  };
}

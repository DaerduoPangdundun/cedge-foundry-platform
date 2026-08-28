import type {
  WorkflowLineageEdge,
  WorkflowLineageGraphDependencyScope,
  WorkflowLineageGraphState,
  WorkflowLineageNode,
  WorkflowLineageSettings,
  WorkflowLineageStatus
} from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";

export type ResourceFilter = "all" | "branch" | "issues" | "objects" | "actions";
export type WorkflowTab = "graph" | "resources" | "history";
export type WorkflowHomePanel = "search" | "products" | null;

export type RelationshipDraft = {
  targetNodeId: string;
  relationType: string;
  label: string;
};

export const defaultRelationshipType = "user_defined_relationship";
export const workflowLineageResourceSearchResultLimit = 40;

/**
 * Keep the graph render surface deterministic when an older runtime or a
 * persisted graph contains the same resource more than once. Node ids are the
 * identity contract used by React, selection, hidden-node state, and edges.
 */
export function workflowLineageUniqueNodes(
  nodes: readonly WorkflowLineageNode[]
): WorkflowLineageNode[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    return true;
  });
}

/**
 * Relationship overlays are also user-editable persisted data, so protect the
 * SVG edge list from duplicate keys while preserving the first declaration.
 */
export function workflowLineageUniqueEdges(
  edges: readonly WorkflowLineageEdge[]
): WorkflowLineageEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    if (seen.has(edge.id)) return false;
    seen.add(edge.id);
    return true;
  });
}

export function workflowLineageAvailableResourceResults(
  matchingNodes: readonly WorkflowLineageNode[],
  query: string
): {
  items: WorkflowLineageNode[];
  requiresQuery: boolean;
  total: number;
  truncated: boolean;
} {
  const total = matchingNodes.length;
  if (!query.trim()) {
    return {
      items: [],
      requiresQuery: total > 0,
      total,
      truncated: false
    };
  }
  return {
    items: matchingNodes.slice(0, workflowLineageResourceSearchResultLimit),
    requiresQuery: false,
    total,
    truncated: total > workflowLineageResourceSearchResultLimit
  };
}

export const statusLabels: Record<WorkflowLineageStatus, MessageKey> = {
  ready: "workflowLineage.status.ready",
  partial: "workflowLineage.status.partial",
  blocked: "workflowLineage.status.blocked",
  draft: "workflowLineage.status.draft"
};

export const workflowHomeSearchCategories = [
  { key: "all", filter: "all", icon: "diagram-tree", labelKey: "workflowLineage.filter.all" },
  { key: "objects", filter: "objects", icon: "cube", labelKey: "workflowLineage.resourceNode" },
  { key: "actions", filter: "actions", icon: "build", labelKey: "workflowLineage.actionNode" },
  { key: "issues", filter: "issues", icon: "warning-sign", labelKey: "workflowLineage.filter.issues" },
  { key: "branch", filter: "branch", icon: "git-branch", labelKey: "workflowLineage.filter.branch" }
] as const satisfies ReadonlyArray<{ key: string; filter: ResourceFilter; icon: string; labelKey: MessageKey }>;

export const emptyStats = {
  resources: 0,
  changed: 0,
  blocked: 0,
  partial: 0
};

export function compact(value: unknown, length = 28): string {
  const text = typeof value === "string" && value.trim() ? value.trim() : String(value ?? "");
  return text.length > length ? `${text.slice(0, length - 3)}...` : text;
}

export function workflowLineageDependencyNodeIds(
  nodes: readonly WorkflowLineageNode[],
  edges: readonly WorkflowLineageEdge[],
  selectedNodeIds: readonly string[],
  scope: WorkflowLineageGraphDependencyScope
): Set<string> {
  const allNodeIds = new Set(nodes.map((node) => node.id));
  if (scope === "all") return allNodeIds;
  const selectedIds = selectedNodeIds.filter((nodeId) => allNodeIds.has(nodeId));
  if (!selectedIds.length) return allNodeIds;
  const visibleNodeIds = new Set(selectedIds);
  if (scope === "direct") {
    const selectedNodeIdSet = new Set(selectedIds);
    for (const edge of edges) {
      if (selectedNodeIdSet.has(edge.from) || selectedNodeIdSet.has(edge.to)) {
        visibleNodeIds.add(edge.from);
        visibleNodeIds.add(edge.to);
      }
    }
    return visibleNodeIds;
  }
  const queue = [...selectedIds];
  while (queue.length) {
    const currentNodeId = queue.shift();
    if (!currentNodeId) continue;
    for (const edge of edges) {
      const nextNodeId = scope === "upstream" && edge.to === currentNodeId
        ? edge.from
        : scope === "downstream" && edge.from === currentNodeId
          ? edge.to
          : null;
      if (!nextNodeId || visibleNodeIds.has(nextNodeId)) continue;
      visibleNodeIds.add(nextNodeId);
      queue.push(nextNodeId);
    }
  }
  return visibleNodeIds;
}

export function workflowLineageHiddenNodeIdsForGraph(
  graph: WorkflowLineageGraphState,
  availableNodes: readonly WorkflowLineageNode[]
): string[] {
  const validNodeIds = new Set(availableNodes.map((node) => node.id));
  if (graph.memberNodeIds) {
    const memberNodeIds = new Set(graph.memberNodeIds.filter((nodeId) => validNodeIds.has(nodeId)));
    return availableNodes.filter((node) => !memberNodeIds.has(node.id)).map((node) => node.id);
  }
  return (graph.hiddenNodeIds ?? []).filter((nodeId) => validNodeIds.has(nodeId));
}

export function workflowLineageDirectionalSelectionNodeIds(
  nodes: readonly WorkflowLineageNode[],
  edges: readonly WorkflowLineageEdge[],
  selectedNodeIds: readonly string[],
  direction: "upstream" | "downstream",
  recursive: boolean
): Set<string> {
  const availableNodeIds = new Set(nodes.map((node) => node.id));
  const selectedIds = selectedNodeIds.filter((nodeId) => availableNodeIds.has(nodeId));
  const result = new Set(selectedIds);
  const queue = [...selectedIds];
  const startingSelection = new Set(selectedIds);
  while (queue.length) {
    const currentNodeId = queue.shift();
    if (!currentNodeId) continue;
    for (const edge of edges) {
      const nextNodeId = direction === "upstream" && edge.to === currentNodeId
        ? edge.from
        : direction === "downstream" && edge.from === currentNodeId
          ? edge.to
          : null;
      if (!nextNodeId || !availableNodeIds.has(nextNodeId) || result.has(nextNodeId)) continue;
      result.add(nextNodeId);
      if (recursive && !startingSelection.has(nextNodeId)) queue.push(nextNodeId);
    }
    if (!recursive) continue;
  }
  return result;
}

export function formatTime(value: string | undefined, i18n: I18nApi): string {
  if (!value) return "";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  return new Date(timestamp).toLocaleString(i18n.locale);
}

export function workflowAuditLabel(settings: WorkflowLineageSettings | undefined, i18n: I18nApi): string | undefined {
  if (!settings?.updatedAt) return undefined;
  const timestamp = Date.parse(settings.updatedAt);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return undefined;
  const time = formatTime(settings.updatedAt, i18n);
  return settings.updatedBy
    ? i18n.t("workflowLineage.audit.updatedBy", { actor: settings.updatedBy, time })
    : i18n.t("workflowLineage.audit.updatedAt", { time });
}

export function branchResourceNodeId(resourceId: string): string {
  return `branch-resource-${resourceId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
}

export function isObjectLikeNode(node: WorkflowLineageNode): boolean {
  return node.kind === "source" || node.kind === "sync" || node.kind === "ontology" || node.kind === "output" || node.kind === "draft";
}

export function isActionLikeNode(node: WorkflowLineageNode): boolean {
  return node.kind === "action" || node.kind === "toolbox" || node.kind === "workshop" || node.kind === "aip";
}

export function isRelationshipOverlayEdge(edge: WorkflowLineageEdge): boolean {
  return edge.provenance.sourceContract === "workflow_lineage.relationships";
}

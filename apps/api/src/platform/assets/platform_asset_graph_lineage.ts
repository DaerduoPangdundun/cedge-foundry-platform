import type {
  PlatformAssetEdgeKind,
  PlatformAssetGraphEdge,
  PlatformAssetGraphLineageNode,
  PlatformAssetGraphLineageRequest,
  PlatformAssetGraphLineageResponse,
  PlatformAssetGraphNode,
  PlatformAssetGraphQueryRequest,
  PlatformAssetGraphResponse,
  PlatformAssetGraphTraversalDirection,
  PlatformAssetGraphTraversalNodeDirection,
  PlatformAssetImpactItem,
  PlatformAssetImpactRequest,
  PlatformAssetImpactResponse,
  PlatformAssetImpactSeverity,
  PlatformAssetKind
} from "#shared/asset-graph";
import {
  platformDatasetKernelAssetGraphStorageMetadata as assetGraphStorageMetadata,
  platformDatasetKernelAssetGraphWithActiveView,
  platformDatasetKernelReadModelFromAssetGraphNodes
} from "#shared/platform-dataset-kernel";
import { ASSET_KIND_DESCRIPTORS } from "./platform_asset_ontology_schema.js";
import {
  summarizePlatformAssetGraph,
  validatePlatformAssetGraph
} from "./platform_asset_graph_core.js";
import { applyPlatformAssetGraphVisibility } from "./platform_asset_graph_visibility.js";
import {
  boundedAssetGraphDepth,
  boundedAssetGraphLimit,
  normalizeAssetGraphVisibilityRequest,
  unique
} from "./platform_asset_graph_utils.js";

interface NormalizedLineageRequest extends PlatformAssetGraphLineageRequest {
  direction: PlatformAssetGraphTraversalDirection;
  depth: number;
  includeRoot: boolean;
  limit: number;
}

interface NormalizedImpactRequest extends PlatformAssetImpactRequest {
  direction: PlatformAssetGraphTraversalDirection;
  depth: number;
  limit: number;
}

interface TraversalQueueItem {
  nodeId: string;
  depth: number;
}

interface AssetGraphTraversal {
  root: PlatformAssetGraphNode | null;
  lineage: Map<string, PlatformAssetGraphLineageNode>;
  edges: Map<string, PlatformAssetGraphEdge>;
}

export function tracePlatformAssetGraphLineage(
  graph: PlatformAssetGraphResponse,
  request: PlatformAssetGraphLineageRequest
): PlatformAssetGraphLineageResponse {
  const normalized = normalizeLineageRequest(request);
  const visibleGraph = applyPlatformAssetGraphVisibility(graph, normalized.visibility);
  const traversal = traverseAssetGraph(visibleGraph, normalized);
  const validation = validatePlatformAssetGraph(visibleGraph);
  const lineage = Array.from(traversal.lineage.values())
    .filter((item) => normalized.includeRoot || item.node.id !== normalized.nodeId)
    .sort((left, right) => left.depth - right.depth || left.node.kind.localeCompare(right.node.kind) || left.node.label.localeCompare(right.node.label));
  const nodes = lineage.map((item) => item.node);
  const edges = Array.from(traversal.edges.values()).sort((left, right) =>
    left.kind.localeCompare(right.kind) || left.from.localeCompare(right.from) || left.to.localeCompare(right.to)
  );
  const generatedAt = new Date().toISOString();
  const activeView = visibleGraph.storage?.activeView;
  const kernel = platformDatasetKernelReadModelFromAssetGraphNodes(nodes, { generatedAt });

  const response: PlatformAssetGraphLineageResponse = {
    ok: true,
    kind: "platform_asset_graph_lineage",
    generatedAt,
    query: normalized,
    root: traversal.root,
    lineage,
    nodes,
    edges,
    summary: {
      ...summarizePlatformAssetGraph(nodes, edges),
      rootFound: Boolean(traversal.root),
      maxDepth: Math.max(0, ...lineage.map((item) => item.depth)),
      frontier: lineage.filter((item) => item.depth === normalized.depth).length
    },
    ...(kernel ? { kernel } : {}),
    storage: assetGraphStorageMetadata({
      source: "asset_graph_lineage",
      generatedAt,
      snapshotId: visibleGraph.provenance.persistence?.snapshotId,
      kernelRead: visibleGraph.storage?.kernelRead
    }),
    validation,
    provenance: graphProvenance(visibleGraph, normalized.scope ?? "live")
  };
  return platformDatasetKernelAssetGraphWithActiveView(response, activeView);
}

export function analyzePlatformAssetImpact(
  graph: PlatformAssetGraphResponse,
  request: PlatformAssetImpactRequest
): PlatformAssetImpactResponse {
  const normalized = normalizeImpactRequest(request);
  const lineage = tracePlatformAssetGraphLineage(graph, {
    ...normalized,
    includeRoot: false
  });
  const edgesById = new Map(lineage.edges.map((edge) => [edge.id, edge]));
  const impacted: PlatformAssetImpactItem[] = lineage.lineage
    .filter((item) => item.node.id !== normalized.nodeId)
    .map((item) => {
      const viaEdges = item.viaEdgeIds.map((id) => edgesById.get(id)).filter((edge): edge is PlatformAssetGraphEdge => Boolean(edge));
      return {
        node: item.node,
        distance: item.depth,
        severity: impactSeverity(item.depth, viaEdges),
        viaEdgeIds: item.viaEdgeIds,
        reasons: impactReasons(item, viaEdges)
      };
    })
    .sort((left, right) =>
      severityRank(left.severity) - severityRank(right.severity) ||
      left.distance - right.distance ||
      left.node.kind.localeCompare(right.node.kind) ||
      left.node.label.localeCompare(right.node.label)
    );
  const byKind = Object.fromEntries(ASSET_KIND_DESCRIPTORS.map((descriptor) => [descriptor.kind, 0])) as Record<PlatformAssetKind, number>;
  const bySeverity: Record<PlatformAssetImpactSeverity, number> = {
    high: 0,
    medium: 0,
    low: 0
  };
  for (const item of impacted) {
    byKind[item.node.kind] = (byKind[item.node.kind] ?? 0) + 1;
    bySeverity[item.severity] += 1;
  }
  const generatedAt = new Date().toISOString();
  const impactNodes = impacted.map((item) => item.node);
  const activeView = lineage.storage?.activeView;
  const kernel = platformDatasetKernelReadModelFromAssetGraphNodes(impactNodes, { generatedAt });

  const response: PlatformAssetImpactResponse = {
    ok: true,
    kind: "platform_asset_impact",
    generatedAt,
    query: normalized,
    root: lineage.root,
    impacted,
    edges: lineage.edges,
    summary: {
      rootFound: Boolean(lineage.root),
      impacted: impacted.length,
      edges: lineage.edges.length,
      maxDepth: Math.max(0, ...impacted.map((item) => item.distance)),
      byKind,
      bySeverity
    },
    ...(kernel ? { kernel } : {}),
    storage: assetGraphStorageMetadata({
      source: "asset_graph_impact",
      generatedAt,
      snapshotId: lineage.provenance.snapshotId,
      kernelRead: lineage.storage?.kernelRead
    }),
    validation: lineage.validation,
    provenance: lineage.provenance
  };
  return platformDatasetKernelAssetGraphWithActiveView(response, activeView);
}

function normalizeLineageRequest(request: PlatformAssetGraphLineageRequest): NormalizedLineageRequest {
  return {
    ...request,
    direction: normalizeDirection(request.direction, "both"),
    depth: boundedAssetGraphDepth(request.depth),
    edgeKinds: request.edgeKinds?.length ? unique(request.edgeKinds) : undefined,
    includeRoot: request.includeRoot !== false,
    visibility: normalizeAssetGraphVisibilityRequest(request.visibility),
    limit: boundedAssetGraphLimit(request.limit)
  };
}

function normalizeImpactRequest(request: PlatformAssetImpactRequest): NormalizedImpactRequest {
  return {
    ...request,
    direction: normalizeDirection(request.direction, "downstream"),
    depth: boundedAssetGraphDepth(request.depth),
    edgeKinds: request.edgeKinds?.length ? unique(request.edgeKinds) : undefined,
    visibility: normalizeAssetGraphVisibilityRequest(request.visibility),
    limit: boundedAssetGraphLimit(request.limit)
  };
}

function normalizeDirection(
  direction: PlatformAssetGraphTraversalDirection | undefined,
  fallback: PlatformAssetGraphTraversalDirection
): PlatformAssetGraphTraversalDirection {
  return direction === "upstream" || direction === "downstream" || direction === "both" ? direction : fallback;
}

function traverseAssetGraph(
  graph: PlatformAssetGraphResponse,
  request: NormalizedLineageRequest
): AssetGraphTraversal {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const root = nodesById.get(request.nodeId) ?? null;
  const lineage = new Map<string, PlatformAssetGraphLineageNode>();
  const traversedEdges = new Map<string, PlatformAssetGraphEdge>();
  if (!root) {
    return { root: null, lineage, edges: traversedEdges };
  }

  const outgoing = edgesByEndpoint(graph.edges, "from", request.edgeKinds);
  const incoming = edgesByEndpoint(graph.edges, "to", request.edgeKinds);
  const visited = new Set<string>([root.id]);
  const queue: TraversalQueueItem[] = [{ nodeId: root.id, depth: 0 }];
  lineage.set(root.id, {
    node: root,
    depth: 0,
    direction: "self",
    viaEdgeIds: []
  });

  while (queue.length && lineage.size < request.limit) {
    const current = queue.shift();
    if (!current || current.depth >= request.depth) {
      continue;
    }
    for (const candidate of traversalCandidates(current.nodeId, request.direction, outgoing, incoming)) {
      const node = nodesById.get(candidate.nodeId);
      if (!node) continue;
      traversedEdges.set(candidate.edge.id, candidate.edge);
      const existing = lineage.get(node.id);
      const viaEdgeIds = existing
        ? unique([...existing.viaEdgeIds, candidate.edge.id])
        : [candidate.edge.id];
      const nextDepth = current.depth + 1;
      const nextDirection = mergeLineageDirection(existing?.direction, candidate.direction);
      lineage.set(node.id, {
        node,
        depth: existing ? Math.min(existing.depth, nextDepth) : nextDepth,
        direction: nextDirection,
        viaEdgeIds
      });
      if (!visited.has(node.id) && lineage.size < request.limit) {
        visited.add(node.id);
        queue.push({ nodeId: node.id, depth: nextDepth });
      }
    }
  }

  return { root, lineage, edges: traversedEdges };
}

function edgesByEndpoint(
  edges: PlatformAssetGraphEdge[],
  endpoint: "from" | "to",
  edgeKinds?: PlatformAssetEdgeKind[]
): Map<string, PlatformAssetGraphEdge[]> {
  const allowed = edgeKinds?.length ? new Set(edgeKinds) : undefined;
  const index = new Map<string, PlatformAssetGraphEdge[]>();
  for (const edge of edges) {
    if (allowed && !allowed.has(edge.kind)) continue;
    const key = edge[endpoint];
    const current = index.get(key) ?? [];
    current.push(edge);
    index.set(key, current);
  }
  return index;
}

function traversalCandidates(
  nodeId: string,
  direction: PlatformAssetGraphTraversalDirection,
  outgoing: Map<string, PlatformAssetGraphEdge[]>,
  incoming: Map<string, PlatformAssetGraphEdge[]>
): Array<{ nodeId: string; edge: PlatformAssetGraphEdge; direction: PlatformAssetGraphTraversalNodeDirection }> {
  const candidates: Array<{ nodeId: string; edge: PlatformAssetGraphEdge; direction: PlatformAssetGraphTraversalNodeDirection }> = [];
  if (direction === "upstream" || direction === "both") {
    for (const edge of outgoing.get(nodeId) ?? []) {
      candidates.push({ nodeId: edge.to, edge, direction: "upstream" });
    }
  }
  if (direction === "downstream" || direction === "both") {
    for (const edge of incoming.get(nodeId) ?? []) {
      candidates.push({ nodeId: edge.from, edge, direction: "downstream" });
    }
  }
  return candidates;
}

function mergeLineageDirection(
  current: PlatformAssetGraphTraversalNodeDirection | undefined,
  next: PlatformAssetGraphTraversalNodeDirection
): PlatformAssetGraphTraversalNodeDirection {
  if (!current || current === "self" || current === next) return next;
  return "both";
}

function graphProvenance(
  graph: PlatformAssetGraphResponse,
  scope: PlatformAssetGraphQueryRequest["scope"]
): PlatformAssetGraphLineageResponse["provenance"] {
  return {
    source: "platform.asset-graph",
    runtimeId: graph.provenance.runtimeId,
    scope: scope ?? "live",
    snapshotId: graph.provenance.persistence?.snapshotId,
    persistedAt: graph.provenance.persistence?.persistedAt,
    diagnostics: graph.provenance.diagnostics,
    visibility: graph.provenance.visibility
  };
}

function impactSeverity(distance: number, viaEdges: PlatformAssetGraphEdge[]): PlatformAssetImpactSeverity {
  if (distance <= 1 && viaEdges.some((edge) => edge.required !== false)) return "high";
  if (distance <= 2) return "medium";
  return "low";
}

function severityRank(severity: PlatformAssetImpactSeverity): number {
  switch (severity) {
    case "high":
      return 0;
    case "medium":
      return 1;
    case "low":
      return 2;
  }
}

function impactReasons(item: PlatformAssetGraphLineageNode, viaEdges: PlatformAssetGraphEdge[]): string[] {
  const directness = item.depth <= 1 ? "direct" : "transitive";
  return unique(viaEdges.map((edge) =>
    `${directness}:${edge.kind}${edge.label ? `:${edge.label}` : ""}`
  ));
}

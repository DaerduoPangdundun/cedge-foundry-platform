import type {
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphQueryRequest,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphResponse
} from "#shared/asset-graph";
import {
  platformDatasetKernelAssetGraphStorageMetadata as assetGraphStorageMetadata,
  platformDatasetKernelAssetGraphWithActiveView,
  platformDatasetKernelReadModelFromAssetGraphNodes
} from "#shared/platform-dataset-kernel";
import {
  summarizePlatformAssetGraph,
  validatePlatformAssetGraph
} from "./platform_asset_graph_core.js";
import { applyPlatformAssetGraphVisibility } from "./platform_asset_graph_visibility.js";
import {
  boundedAssetGraphLimit,
  normalizeAssetGraphVisibilityRequest,
  unique
} from "./platform_asset_graph_utils.js";

export function queryPlatformAssetGraph(
  graph: PlatformAssetGraphResponse,
  request: PlatformAssetGraphQueryRequest
): PlatformAssetGraphQueryResponse {
  const visibleGraph = applyPlatformAssetGraphVisibility(graph, request.visibility);
  const limit = boundedAssetGraphLimit(request.limit);
  const includeNeighbors = request.includeNeighbors !== false;
  const query = normalizeQuery(request, limit, includeNeighbors);
  const hasNodeFilters = Boolean(
    query.q ||
    query.nodeIds?.length ||
    query.nodeKinds?.length ||
    query.sources?.length ||
    query.sourceIds?.length
  );
  const hasEdgeFilters = Boolean(query.edgeKinds?.length || query.from || query.to);
  const nodeMatches = visibleGraph.nodes.filter((node) => nodeMatchesQuery(node, query)).slice(0, limit);
  const selectedNodeIds = new Set(nodeMatches.map((node) => node.id));

  let edges = visibleGraph.edges.filter((edge) => edgeMatchesQuery(edge, query));
  if (hasNodeFilters) {
    edges = edges.filter((edge) => selectedNodeIds.has(edge.from) || selectedNodeIds.has(edge.to));
  }
  if (!hasNodeFilters && !hasEdgeFilters) {
    edges = edges.filter((edge) => selectedNodeIds.has(edge.from) && selectedNodeIds.has(edge.to));
  }
  edges = edges.slice(0, limit);

  const outputNodeIds = new Set(selectedNodeIds);
  if (includeNeighbors || hasEdgeFilters) {
    for (const edge of edges) {
      outputNodeIds.add(edge.from);
      outputNodeIds.add(edge.to);
    }
  }
  const nodes = visibleGraph.nodes.filter((node) => outputNodeIds.has(node.id)).slice(0, limit);
  const validation = validatePlatformAssetGraph(visibleGraph);
  const generatedAt = new Date().toISOString();
  const activeView = visibleGraph.storage?.activeView;
  const kernel = platformDatasetKernelReadModelFromAssetGraphNodes(nodes, { generatedAt });

  const response: PlatformAssetGraphQueryResponse = {
    ok: true,
    kind: "platform_asset_graph_query",
    generatedAt,
    query,
    nodes,
    edges,
    summary: summarizePlatformAssetGraph(nodes, edges),
    ...(kernel ? { kernel } : {}),
    storage: assetGraphStorageMetadata({
      source: "asset_graph_query",
      generatedAt,
      snapshotId: visibleGraph.provenance.persistence?.snapshotId,
      kernelRead: visibleGraph.storage?.kernelRead
    }),
    validation,
    provenance: {
      source: "platform.asset-graph",
      runtimeId: visibleGraph.provenance.runtimeId,
      scope: query.scope ?? "live",
      snapshotId: visibleGraph.provenance.persistence?.snapshotId,
      persistedAt: visibleGraph.provenance.persistence?.persistedAt,
      diagnostics: visibleGraph.provenance.diagnostics,
      visibility: visibleGraph.provenance.visibility
    }
  };
  return platformDatasetKernelAssetGraphWithActiveView(response, activeView);
}

function normalizeQuery(
  request: PlatformAssetGraphQueryRequest,
  limit: number,
  includeNeighbors: boolean
): PlatformAssetGraphQueryRequest {
  return {
    ...(request.scope ? { scope: request.scope } : {}),
    ...(request.q ? { q: request.q.trim() } : {}),
    ...(request.nodeIds?.length ? { nodeIds: unique(request.nodeIds) } : {}),
    ...(request.nodeKinds?.length ? { nodeKinds: unique(request.nodeKinds) } : {}),
    ...(request.edgeKinds?.length ? { edgeKinds: unique(request.edgeKinds) } : {}),
    ...(request.sources?.length ? { sources: unique(request.sources) } : {}),
    ...(request.sourceIds?.length ? { sourceIds: unique(request.sourceIds) } : {}),
    ...(request.from ? { from: request.from } : {}),
    ...(request.to ? { to: request.to } : {}),
    includeNeighbors,
    visibility: normalizeAssetGraphVisibilityRequest(request.visibility),
    limit
  };
}

function nodeMatchesQuery(node: PlatformAssetGraphNode, query: PlatformAssetGraphQueryRequest): boolean {
  if (query.nodeIds?.length && !query.nodeIds.includes(node.id)) return false;
  if (query.nodeKinds?.length && !query.nodeKinds.includes(node.kind)) return false;
  if (query.sources?.length && !query.sources.includes(node.source)) return false;
  if (query.sourceIds?.length && !query.sourceIds.includes(node.sourceId)) return false;
  if (query.q && !textSearchMatches(nodeText(node), query.q)) return false;
  return true;
}

function edgeMatchesQuery(edge: PlatformAssetGraphEdge, query: PlatformAssetGraphQueryRequest): boolean {
  if (query.edgeKinds?.length && !query.edgeKinds.includes(edge.kind)) return false;
  if (query.sources?.length && !query.sources.includes(edge.source)) return false;
  if (query.from && edge.from !== query.from) return false;
  if (query.to && edge.to !== query.to) return false;
  if (query.q && !textSearchMatches(edgeText(edge), query.q)) return false;
  return true;
}

function nodeText(node: PlatformAssetGraphNode): string {
  return [
    node.id,
    node.kind,
    node.sourceId,
    node.label,
    node.description,
    node.status,
    node.source,
    node.route,
    ...Object.values(node.metadata ?? {}).flatMap((value) => Array.isArray(value) ? value : [String(value)])
  ].filter(Boolean).join(" ");
}

function edgeText(edge: PlatformAssetGraphEdge): string {
  return [
    edge.id,
    edge.kind,
    edge.from,
    edge.to,
    edge.label,
    edge.source,
    ...Object.values(edge.metadata ?? {}).flatMap((value) => Array.isArray(value) ? value : [String(value)])
  ].filter(Boolean).join(" ");
}

function textSearchMatches(text: string, query: string): boolean {
  return text.toLowerCase().includes(query.toLowerCase());
}

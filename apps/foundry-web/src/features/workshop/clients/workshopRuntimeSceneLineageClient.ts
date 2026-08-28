import type {
  PlatformAssetGraphEdge,
  PlatformAssetGraphLineageNode,
  PlatformAssetGraphLineageResponse,
  PlatformAssetGraphNode,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphTraversalDirection
} from "#shared/asset-graph";
import { apiGet } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import type { WorkshopRuntimeSceneSourceDiagnostic } from "../model/externalRuntimeObjectSet";

export function workshopRuntimeSceneSourceAssetQueryPath(
  source: Pick<WorkshopRuntimeSceneSourceDiagnostic, "objectSetId">,
  projectId: string
): string {
  const params = new URLSearchParams({
    kind: "saved_object_set",
    sourceId: source.objectSetId,
    includeNeighbors: "false",
    limit: "10",
    scope: "live"
  });
  return withProjectIdQuery(`/api/assets/graph/query?${params.toString()}`, projectId);
}

export function workshopRuntimeSceneSourceLineagePath(
  node: Pick<PlatformAssetGraphNode, "id">,
  projectId: string,
  direction: PlatformAssetGraphTraversalDirection,
  depth: number
): string {
  const params = new URLSearchParams({
    nodeId: node.id,
    direction,
    depth: String(depth),
    includeRoot: "true",
    limit: "100",
    scope: "live"
  });
  return withProjectIdQuery(`/api/assets/graph/lineage?${params.toString()}`, projectId);
}

export interface WorkshopRuntimeSceneSourceLineage {
  root: PlatformAssetGraphNode;
  lineage: PlatformAssetGraphLineageNode[];
  nodes: PlatformAssetGraphNode[];
  edges: PlatformAssetGraphEdge[];
  provenance: PlatformAssetGraphLineageResponse["provenance"];
  upstream: PlatformAssetGraphLineageResponse;
  downstream: PlatformAssetGraphLineageResponse;
}

export async function loadWorkshopRuntimeSceneSourceLineage(
  source: WorkshopRuntimeSceneSourceDiagnostic,
  projectId: string,
  signal?: AbortSignal
): Promise<WorkshopRuntimeSceneSourceLineage> {
  const query = await apiGet<PlatformAssetGraphQueryResponse>(
    workshopRuntimeSceneSourceAssetQueryPath(source, projectId),
    { signal }
  );
  const root = query.nodes.find((node) => (
    node.kind === "saved_object_set" && node.sourceId === source.objectSetId
  ));
  if (!root) {
    throw new Error(`Saved ObjectSet '${source.objectSetId}' is not visible in the project Asset Graph.`);
  }
  const [upstream, downstream] = await Promise.all([
    apiGet<PlatformAssetGraphLineageResponse>(
      workshopRuntimeSceneSourceLineagePath(root, projectId, "upstream", 2),
      { signal }
    ),
    apiGet<PlatformAssetGraphLineageResponse>(
      workshopRuntimeSceneSourceLineagePath(root, projectId, "downstream", 1),
      { signal }
    )
  ]);
  if (!upstream.root || upstream.root.id !== root.id || !downstream.root || downstream.root.id !== root.id) {
    throw new Error(`Asset Graph lineage root '${root.id}' could not be resolved.`);
  }
  return mergeWorkshopRuntimeSceneSourceLineage(root, upstream, downstream);
}

export function mergeWorkshopRuntimeSceneSourceLineage(
  root: PlatformAssetGraphNode,
  upstream: PlatformAssetGraphLineageResponse,
  downstream: PlatformAssetGraphLineageResponse
): WorkshopRuntimeSceneSourceLineage {
  const lineageByNodeId = new Map<string, PlatformAssetGraphLineageNode>();
  for (const item of [...upstream.lineage, ...downstream.lineage]) {
    const current = lineageByNodeId.get(item.node.id);
    lineageByNodeId.set(item.node.id, current ? {
      node: item.node,
      depth: Math.min(current.depth, item.depth),
      direction: current.direction === item.direction ? current.direction : item.node.id === root.id ? "self" : "both",
      viaEdgeIds: Array.from(new Set([...current.viaEdgeIds, ...item.viaEdgeIds]))
    } : item);
  }
  const lineage = Array.from(lineageByNodeId.values()).sort((left, right) => (
    left.depth - right.depth || left.node.kind.localeCompare(right.node.kind) || left.node.label.localeCompare(right.node.label)
  ));
  const edges = Array.from(new Map(
    [...upstream.edges, ...downstream.edges].map((edge) => [edge.id, edge])
  ).values());
  return {
    root,
    lineage,
    nodes: lineage.map((item) => item.node),
    edges,
    provenance: upstream.provenance,
    upstream,
    downstream
  };
}

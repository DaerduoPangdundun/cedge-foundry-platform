import type {
  PlatformAssetEdgeKindDescriptor,
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSummary,
  PlatformAssetGraphValidationIssue,
  PlatformAssetGraphValidationResult,
  PlatformAssetKind
} from "#shared/asset-graph";
import {
  ASSET_KIND_BY_ID,
  ASSET_SOURCES,
  EDGE_KIND_BY_ID,
  emptyEdgeCounts,
  emptyNodeCounts
} from "./platform_asset_ontology_schema.js";

export function summarizePlatformAssetGraph(
  nodes: PlatformAssetGraphNode[],
  edges: PlatformAssetGraphEdge[]
): PlatformAssetGraphSummary {
  const byKind = { ...emptyNodeCounts };
  const byEdgeKind = { ...emptyEdgeCounts };
  for (const node of nodes) {
    byKind[node.kind] = (byKind[node.kind] ?? 0) + 1;
  }
  for (const edge of edges) {
    byEdgeKind[edge.kind] = (byEdgeKind[edge.kind] ?? 0) + 1;
  }
  return {
    nodes: nodes.length,
    edges: edges.length,
    byKind,
    byEdgeKind
  };
}

export function validatePlatformAssetGraph(graph: PlatformAssetGraphResponse): PlatformAssetGraphValidationResult {
  const issues: PlatformAssetGraphValidationIssue[] = [];
  const nodeById = new Map<string, PlatformAssetGraphNode>();
  const seenNodes = new Set<string>();
  const seenEdges = new Set<string>();

  const addIssue = (issue: PlatformAssetGraphValidationIssue): void => {
    issues.push(issue);
  };

  for (const node of graph.nodes) {
    if (seenNodes.has(node.id)) {
      addIssue({
        severity: "error",
        field: "node.identity",
        nodeId: node.id,
        value: node.id,
        message: `Duplicate asset node id: ${node.id}`
      });
      continue;
    }
    seenNodes.add(node.id);
    nodeById.set(node.id, node);

    const descriptor = ASSET_KIND_BY_ID.get(node.kind);
    if (!descriptor) {
      addIssue({
        severity: "error",
        field: "node.kind",
        nodeId: node.id,
        value: node.kind,
        message: `Unknown platform asset node kind: ${node.kind}`
      });
      continue;
    }
    if (!node.id.startsWith(descriptor.identity.idPrefix)) {
      addIssue({
        severity: "error",
        field: "node.identity",
        nodeId: node.id,
        value: node.id,
        message: `Node id must use prefix ${descriptor.identity.idPrefix}`
      });
    }
    if (!ASSET_SOURCES.has(node.source)) {
      addIssue({
        severity: "error",
        field: "node.source",
        nodeId: node.id,
        value: node.source,
        message: `Unknown platform asset graph source: ${node.source}`
      });
    }
  }

  for (const edge of graph.edges) {
    if (seenEdges.has(edge.id)) {
      addIssue({
        severity: "error",
        field: "edge.endpoint",
        edgeId: edge.id,
        value: edge.id,
        message: `Duplicate asset edge id: ${edge.id}`
      });
      continue;
    }
    seenEdges.add(edge.id);

    const descriptor = EDGE_KIND_BY_ID.get(edge.kind);
    if (!descriptor) {
      addIssue({
        severity: "error",
        field: "edge.kind",
        edgeId: edge.id,
        value: edge.kind,
        message: `Unknown platform asset edge kind: ${edge.kind}`
      });
      continue;
    }
    if (!ASSET_SOURCES.has(edge.source)) {
      addIssue({
        severity: "error",
        field: "edge.source",
        edgeId: edge.id,
        value: edge.source,
        message: `Unknown platform asset graph source: ${edge.source}`
      });
    }

    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) {
      addIssue({
        severity: "error",
        field: "edge.endpoint",
        edgeId: edge.id,
        value: `${edge.from}->${edge.to}`,
        message: `Edge references missing endpoint: ${edge.from}->${edge.to}`
      });
      continue;
    }
    if (!edgeAllowed(descriptor, from.kind, to.kind)) {
      addIssue({
        severity: "error",
        field: "edge.constraint",
        edgeId: edge.id,
        value: `${from.kind}->${to.kind}`,
        message: `Edge kind ${edge.kind} is not allowed from ${from.kind} to ${to.kind}`
      });
    }
  }

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.length - errors;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    summary: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      errors,
      warnings
    },
    issues
  };
}

function edgeAllowed(
  descriptor: PlatformAssetEdgeKindDescriptor,
  from: PlatformAssetKind,
  to: PlatformAssetKind
): boolean {
  return descriptor.constraints.some((constraint) =>
    (constraint.from === "*" || constraint.from === from) &&
    (constraint.to === "*" || constraint.to === to)
  );
}

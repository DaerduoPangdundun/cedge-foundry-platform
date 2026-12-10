import type {
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphResponse,
  PlatformAssetGraphVisibilityLevel,
  PlatformAssetGraphVisibilityRequest,
  PlatformAssetGraphVisibilitySummary
} from "#shared/asset-graph";
import {
  platformDatasetKernelAssetGraphWithActiveView,
  platformDatasetKernelReadModelFromAssetGraphNodes
} from "#shared/platform-dataset-kernel";
import { principalHasAnyRoleOrPermission } from "../identity/access/platform_principal.js";
import { emptyHiddenVisibilityCounts } from "./platform_asset_ontology_schema.js";
import {
  summarizePlatformAssetGraph,
  validatePlatformAssetGraph
} from "./platform_asset_graph_core.js";
import { normalizeAssetGraphVisibilityRequest } from "./platform_asset_graph_utils.js";

export function applyPlatformAssetGraphVisibility(
  graph: PlatformAssetGraphResponse,
  request?: PlatformAssetGraphVisibilityRequest
): PlatformAssetGraphResponse {
  const graphWithoutWriteProjection = { ...graph };
  delete graphWithoutWriteProjection.writeProjection;
  const visibility = normalizeAssetGraphVisibilityRequest(request);
  const hiddenByLevel = { ...emptyHiddenVisibilityCounts };
  const hiddenReasons: Record<string, number> = {};
  const visibleNodeIds = new Set<string>();
  const visibleNodes: PlatformAssetGraphNode[] = [];

  for (const node of graph.nodes) {
    const decision = nodeVisibilityDecision(node);
    if (visibilityAllows(decision.level, visibility)) {
      visibleNodeIds.add(node.id);
      visibleNodes.push({ ...node, visibility: node.visibility ?? decision.level });
      continue;
    }
    hiddenByLevel[decision.level] += 1;
    incrementReason(hiddenReasons, decision.reason);
  }

  const visibleEdges: PlatformAssetGraphEdge[] = [];
  for (const edge of graph.edges) {
    const from = graph.nodes.find((node) => node.id === edge.from);
    const to = graph.nodes.find((node) => node.id === edge.to);
    const decision = edgeVisibilityDecision(edge, from, to);
    if (
      visibleNodeIds.has(edge.from) &&
      visibleNodeIds.has(edge.to) &&
      visibilityAllows(decision.level, visibility)
    ) {
      visibleEdges.push({ ...edge, visibility: edge.visibility ?? decision.level });
      continue;
    }
    incrementReason(hiddenReasons, decision.reason);
  }

  const summary: PlatformAssetGraphVisibilitySummary = {
    mode: visibility.mode ?? "full",
    ...(visibility.principal ? { principal: visibility.principal } : {}),
    nodes: visibleNodes.length,
    edges: visibleEdges.length,
    hiddenNodes: graph.nodes.length - visibleNodes.length,
    hiddenEdges: graph.edges.length - visibleEdges.length,
    hiddenByLevel,
    hiddenReasons
  };
  const kernel = platformDatasetKernelReadModelFromAssetGraphNodes(visibleNodes, {
    generatedAt: graph.generatedAt
  });
  const activeView = graph.storage?.activeView;
  const projected: PlatformAssetGraphResponse = {
    ...graphWithoutWriteProjection,
    nodes: visibleNodes,
    edges: visibleEdges,
    summary: summarizePlatformAssetGraph(visibleNodes, visibleEdges),
    ...(kernel ? { kernel } : {}),
    provenance: {
      ...graph.provenance,
      visibility: summary
    }
  };
  const projectedWithActiveView = platformDatasetKernelAssetGraphWithActiveView(projected, activeView);
  return {
    ...projectedWithActiveView,
    validation: validatePlatformAssetGraph(projectedWithActiveView)
  };
}

function visibilityAllows(
  level: PlatformAssetGraphVisibilityLevel,
  request: ReturnType<typeof normalizeAssetGraphVisibilityRequest>
): boolean {
  if (request.mode === "full") return true;
  if (request.mode === "public") return level === "public";
  if (principalCanReadRestricted(request.principal)) return true;
  return level !== "restricted";
}

function principalCanReadRestricted(principal: PlatformAssetGraphVisibilityRequest["principal"]): boolean {
  return principalHasAnyRoleOrPermission(principal, {
    permissions: ["asset-graph:*", "asset-graph:read:restricted"]
  });
}

function nodeVisibilityDecision(node: PlatformAssetGraphNode): { level: PlatformAssetGraphVisibilityLevel; reason: string } {
  if (node.visibility) return { level: node.visibility, reason: `declared:${node.visibility}` };
  const permission = metadataString(node, "permission") ?? node.status;
  const authMode = metadataString(node, "authMode");
  const riskLevel = metadataString(node, "riskLevel");
  switch (node.kind) {
    case "frontend_section":
    case "business_capability":
    case "scenario":
    case "marketplace_product":
    case "platform_application":
      return { level: "public", reason: "public_surface" };
    case "runtime_capability":
    case "ontology_object_type":
    case "ontology_link_type":
    case "ontology_query_pattern":
      return { level: "internal", reason: "platform_model" };
    case "action_type":
      return riskLevel === "high" || riskLevel === "critical"
        ? { level: "restricted", reason: "governed_high_risk_action" }
        : { level: "internal", reason: "governed_action" };
    case "toolbox":
    case "tool":
      return permission === "write"
        ? { level: "restricted", reason: "write_permission" }
        : { level: "internal", reason: "runtime_tool" };
    case "data_connection_source":
      return authMode && authMode !== "none"
        ? { level: "restricted", reason: "credentialed_data_connection" }
        : { level: "internal", reason: "data_connection" };
    case "ontology_data_source":
    case "data_connection_source_instance":
    case "data_connection_source_health_record":
    case "data_connection_sync":
    case "data_connection_sync_snapshot":
    case "data_connection_agent":
    case "data_connection_webhook":
    case "object_provider":
    case "saved_object_set":
      return { level: "restricted", reason: "data_or_control_plane_asset" };
  }
}

function edgeVisibilityDecision(
  edge: PlatformAssetGraphEdge,
  from?: PlatformAssetGraphNode,
  to?: PlatformAssetGraphNode
): { level: PlatformAssetGraphVisibilityLevel; reason: string } {
  if (edge.visibility) return { level: edge.visibility, reason: `declared:${edge.visibility}` };
  const fromDecision = from ? nodeVisibilityDecision(from) : { level: "restricted" as const, reason: "missing_from_endpoint" };
  const toDecision = to ? nodeVisibilityDecision(to) : { level: "restricted" as const, reason: "missing_to_endpoint" };
  const level = maxVisibilityLevel(fromDecision.level, toDecision.level);
  return {
    level,
    reason: `${edge.kind}:${fromDecision.reason}:${toDecision.reason}`
  };
}

function maxVisibilityLevel(
  left: PlatformAssetGraphVisibilityLevel,
  right: PlatformAssetGraphVisibilityLevel
): PlatformAssetGraphVisibilityLevel {
  return visibilityRank(left) >= visibilityRank(right) ? left : right;
}

function visibilityRank(level: PlatformAssetGraphVisibilityLevel): number {
  switch (level) {
    case "public":
      return 0;
    case "internal":
      return 1;
    case "restricted":
      return 2;
  }
}

function metadataString(node: PlatformAssetGraphNode, key: string): string | undefined {
  const value = node.metadata?.[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function incrementReason(reasons: Record<string, number>, reason: string): void {
  reasons[reason] = (reasons[reason] ?? 0) + 1;
}

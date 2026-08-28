import type {
  WorkflowLineageEdge,
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode,
  WorkflowLineageOntologyPermission,
  WorkflowLineageResourcePermission,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import {
  canvasBoundsForNodes,
  compact,
  edgePath,
  nodeHeight,
  nodeWidth
} from "../domain/WorkflowLineageModel";
import {
  escapeSvgText,
  markdownPlainText,
  workflowLineageNodeAccent,
  workflowLineageOntologyPermissionAccent,
  workflowLineageResourcePermissionAccent
} from "../controllers/WorkflowLineageControllerUtils";

export function downloadWorkflowLineageSvg({
  edges,
  graphColorMode,
  nodes,
  ontologyPermissionByNodeId,
  resourcePermissionByNodeId,
  textNodes,
  workflowName
}: {
  edges: readonly WorkflowLineageEdge[];
  graphColorMode: WorkflowLineageGraphColorMode;
  nodes: readonly WorkflowLineageNode[];
  ontologyPermissionByNodeId?: ReadonlyMap<string, WorkflowLineageOntologyPermission>;
  resourcePermissionByNodeId?: ReadonlyMap<string, WorkflowLineageResourcePermission>;
  textNodes: readonly WorkflowLineageTextNode[];
  workflowName: string;
}): boolean {
  if (typeof document === "undefined" || (!nodes.length && !textNodes.length)) return false;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const bounds = canvasBoundsForNodes(nodes, textNodes);
  const edgeMarkup = edges.map((edge) => {
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    return from && to ? `<path d="${edgePath(from, to)}" fill="none" stroke="#8b99a8" stroke-width="2"/>` : "";
  }).join("");
  const nodeMarkup = nodes.map((node) => {
    const accent = graphColorMode === "ontologyPermission"
      ? workflowLineageOntologyPermissionAccent(ontologyPermissionByNodeId?.get(node.id) ?? null)
      : graphColorMode === "resourcePermission"
        ? workflowLineageResourcePermissionAccent(resourcePermissionByNodeId?.get(node.id) ?? null)
      : workflowLineageNodeAccent(node, graphColorMode);
    return `<g><rect x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${nodeHeight}" rx="4" fill="#ffffff" stroke="#c5d0dd"/><rect x="${node.x}" y="${node.y}" width="${nodeWidth}" height="5" rx="4" fill="${accent}"/><text x="${node.x + 12}" y="${node.y + 30}" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#263442">${escapeSvgText(compact(node.label, 30))}</text><text x="${node.x + 12}" y="${node.y + 50}" font-family="Arial, sans-serif" font-size="10" fill="#637384">${escapeSvgText(compact(node.subtitle, 38))}</text></g>`;
  }).join("");
  const textNodeMarkup = textNodes.map((node) => {
    const lines = markdownPlainText(node.markdown).split("\n").filter(Boolean).slice(0, Math.max(1, Math.floor((node.height - 24) / 18)));
    const textMarkup = lines.map((line, index) => `<text x="${node.x + 14}" y="${node.y + 28 + index * 18}" font-family="Arial, sans-serif" font-size="12" fill="#263442">${escapeSvgText(compact(line, Math.max(24, Math.floor(node.width / 7))))}</text>`).join("");
    return `<g><rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="4" fill="${node.color}" stroke="#9aa9ba"/>${textMarkup}</g>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}" width="${bounds.width}" height="${bounds.height}"><rect x="${bounds.minX}" y="${bounds.minY}" width="${bounds.width}" height="${bounds.height}" fill="#fbfcfe"/>${edgeMarkup}${nodeMarkup}${textNodeMarkup}</svg>`;
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${workflowName.replace(/[^a-z0-9\u4e00-\u9fff_-]+/gi, "-") || "workflow-lineage"}.svg`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}

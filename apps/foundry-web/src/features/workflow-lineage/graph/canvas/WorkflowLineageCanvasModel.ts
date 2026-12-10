import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { WORKFLOW_LINEAGE_MIN_ZOOM } from "#shared/workflow-lineage";
import { workflowLineageDependencyPositions } from "./WorkflowLineageDependencyLayout";

export type CanvasInteractionMode = "pan" | "select";

export type WorkflowLineageLayoutMode = "hierarchy" | "clusteredHierarchy" | "grid" | "vertical" | "horizontal";

export type NodePosition = {
  x: number;
  y: number;
};

export type CanvasViewport = {
  x: number;
  y: number;
  zoom: number;
};

export type CanvasBounds = {
  minX: number;
  minY: number;
  width: number;
  height: number;
};

export type WorkflowLineageLayoutStorage = {
  version?: 2;
  nodePositions?: Record<string, NodePosition>;
  viewport?: CanvasViewport;
  leftCollapsed?: boolean;
  rightCollapsed?: boolean;
  previewCollapsed?: boolean;
};

export type NodeDragState = {
  nodeId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

export type CanvasPanState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

export const canvasWidth = 1600;
export const canvasHeight = 1040;
export const canvasExtentPadding = 2400;
export const nodeWidth = 208;
export const nodeHeight = 76;
export const minZoom = WORKFLOW_LINEAGE_MIN_ZOOM;
export const maxZoom = 1.8;
export const defaultViewport: CanvasViewport = { x: 0, y: 0, zoom: 1 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clearBrowserSelection() {
  if (typeof window === "undefined") return;
  window.getSelection()?.removeAllRanges();
}

export function edgePath(from: WorkflowLineageNode, to: WorkflowLineageNode): string {
  const startX = from.x + nodeWidth;
  const startY = from.y + nodeHeight / 2;
  const endX = to.x;
  const endY = to.y + nodeHeight / 2;
  const direction = endX >= startX ? 1 : -1;
  const horizontalDistance = Math.abs(endX - startX);
  if (horizontalDistance < 64 || startY === endY) return `M ${startX} ${startY} L ${endX} ${endY}`;

  // Snap related edges onto a shared routing channel. This produces the
  // compact, magnetic-looking trunks used by the official lineage graph while
  // keeping each relationship as an independent SVG path and hit target.
  const routingGrid = 24;
  const minimumLead = Math.min(52, horizontalDistance / 3);
  const lowerBound = Math.min(startX, endX) + minimumLead;
  const upperBound = Math.max(startX, endX) - minimumLead;
  const snappedMidpoint = Math.round(((startX + endX) / 2) / routingGrid) * routingGrid;
  const channelX = clamp(snappedMidpoint, lowerBound, upperBound);
  const verticalDirection = endY > startY ? 1 : -1;
  const radius = Math.min(18, Math.abs(endY - startY) / 2, Math.abs(channelX - startX), Math.abs(endX - channelX));

  return [
    `M ${startX} ${startY}`,
    `L ${channelX - direction * radius} ${startY}`,
    `Q ${channelX} ${startY} ${channelX} ${startY + verticalDirection * radius}`,
    `L ${channelX} ${endY - verticalDirection * radius}`,
    `Q ${channelX} ${endY} ${channelX + direction * radius} ${endY}`,
    `L ${endX} ${endY}`
  ].join(" ");
}

export function edgeLabelPosition(from: WorkflowLineageNode, to: WorkflowLineageNode) {
  return {
    x: (from.x + nodeWidth + to.x) / 2,
    y: (from.y + to.y) / 2 + nodeHeight / 2 - 7
  };
}

export function canvasBoundsForNodes(
  nodes: readonly WorkflowLineageNode[],
  extraRects: ReadonlyArray<{ x: number; y: number; width: number; height: number }> = []
): CanvasBounds {
  const rects = [
    ...nodes.map((node) => ({ x: node.x, y: node.y, width: nodeWidth, height: nodeHeight })),
    ...extraRects
  ];
  const minNodeX = rects.length ? Math.min(...rects.map((rect) => rect.x)) : 0;
  const minNodeY = rects.length ? Math.min(...rects.map((rect) => rect.y)) : 0;
  const maxNodeX = rects.length ? Math.max(...rects.map((rect) => rect.x + rect.width)) : canvasWidth;
  const maxNodeY = rects.length ? Math.max(...rects.map((rect) => rect.y + rect.height)) : canvasHeight;
  const minX = Math.min(0, minNodeX) - canvasExtentPadding;
  const minY = Math.min(0, minNodeY) - canvasExtentPadding;
  const maxX = Math.max(canvasWidth, maxNodeX) + canvasExtentPadding;
  const maxY = Math.max(canvasHeight, maxNodeY) + canvasExtentPadding;
  return {
    minX,
    minY,
    width: Math.max(canvasWidth, maxX - minX),
    height: Math.max(canvasHeight, maxY - minY)
  };
}

export function layoutPositionsForNodes(
  nodes: WorkflowLineageNode[],
  mode: WorkflowLineageLayoutMode = "hierarchy",
  compact = false,
  edges: readonly Pick<WorkflowLineageEdge, "from" | "to">[] = []
): Record<string, NodePosition> {
  if (mode === "hierarchy" || mode === "clusteredHierarchy") {
    const dependencyPositions = workflowLineageDependencyPositions(nodes, edges, { width: nodeWidth, height: nodeHeight }, mode === "clusteredHierarchy");
    if (dependencyPositions) return dependencyPositions;
  }
  const sortedNodes = nodes.slice().sort((left, right) =>
    left.kind.localeCompare(right.kind) || left.label.localeCompare(right.label)
  );
  if (mode === "grid") {
    const columnCount = Math.max(1, Math.ceil(Math.sqrt(sortedNodes.length)));
    return Object.fromEntries(sortedNodes.map((node, index) => [node.id, {
      x: 54 + (index % columnCount) * (nodeWidth + 36),
      y: 54 + Math.floor(index / columnCount) * (nodeHeight + 36)
    }]));
  }
  if (mode === "horizontal") {
    return Object.fromEntries(sortedNodes.map((node, index) => [node.id, {
      x: 54 + index * (nodeWidth + 36),
      y: 220
    }]));
  }
  if (mode === "vertical") {
    return Object.fromEntries(sortedNodes.map((node, index) => [node.id, {
      x: 520,
      y: 54 + index * (nodeHeight + 32)
    }]));
  }
  const columnByKind: Record<WorkflowLineageNode["kind"], number> = {
    source: 0,
    sync: 1,
    branch: 2,
    ontology: 2,
    action: 3,
    toolbox: 3,
    model: 3,
    workshop: 4,
    aip: 4,
    output: 4,
    draft: 2
  };
  const columnX = [54, 374, 694, 1014, 1334];
  const groups = new Map<number, WorkflowLineageNode[]>();
  for (const node of nodes) {
    if (node.kind === "branch") continue;
    const column = columnByKind[node.kind] ?? 2;
    groups.set(column, [...(groups.get(column) ?? []), node]);
  }

  const positions: Record<string, NodePosition> = {};
  const occupiedColumns = [...groups.keys()].sort((a, b) => a - b);
  const branch = nodes.find((node) => node.kind === "branch");
  if (branch) positions[branch.id] = { x: 620, y: 22 };

  for (const [column, group] of groups) {
    const statusOrder: Record<WorkflowLineageNode["status"], number> = { ready: 0, partial: 1, blocked: 2, draft: 3 };
    const sorted = group.slice().sort((left, right) => mode === "clusteredHierarchy"
      ? statusOrder[left.status] - statusOrder[right.status] || left.label.localeCompare(right.label)
      : left.y - right.y || left.label.localeCompare(right.label));
    const startY = column === 0 ? 126 : column === 4 ? 150 : 108;
    const availableHeight = canvasHeight - startY - 64;
    const spacing = sorted.length <= 1 ? 128 : clamp(availableHeight / Math.max(1, sorted.length - 1), 104, 142);
    let clusteredY = startY;
    sorted.forEach((node, index) => {
      if (mode === "clusteredHierarchy" && index > 0) {
        clusteredY += nodeHeight + (node.status === sorted[index - 1]?.status ? 24 : 58);
      }
      positions[node.id] = {
        x: compact ? 54 + occupiedColumns.indexOf(column) * (nodeWidth + 112) : columnX[column],
        y: mode === "clusteredHierarchy"
          ? clusteredY
          : startY + index * spacing
      };
    });
  }
  return positions;
}

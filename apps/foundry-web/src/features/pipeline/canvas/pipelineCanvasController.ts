import {
  maxZoom,
  minZoom,
  nodeHeightPct,
  nodeWidthPct
} from "../core/pipelineConstants";
import type {
  CanvasPanState,
  CanvasViewport,
  NodeBounds,
  NodeDragState,
  NodePosition,
  PipelineNode
} from "../core/pipelineTypes";

export type CanvasSize = {
  width: number;
  height: number;
};

export type CanvasPoint = {
  x: number;
  y: number;
};

export type PipelineNodeDragPreview = {
  nodeId: string;
  position: NodePosition;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteCoordinate(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function canvasWorldSize(input: {
  canvasHeight?: number;
  canvasWidth?: number;
  worldHeight?: number;
  worldWidth?: number;
}): CanvasSize {
  return {
    width: Math.max(input.worldWidth ?? 0, input.canvasWidth ?? 1, 1),
    height: Math.max(input.worldHeight ?? 0, input.canvasHeight ?? 1, 1)
  };
}

export function viewportForZoom(
  current: CanvasViewport,
  nextZoom: number,
  anchor: CanvasPoint,
  limits = { min: minZoom, max: maxZoom }
): CanvasViewport {
  const zoom = clamp(nextZoom, limits.min, limits.max);
  const currentZoom = Math.max(current.zoom, 0.01);
  const worldX = (anchor.x - current.x) / currentZoom;
  const worldY = (anchor.y - current.y) / currentZoom;
  return {
    x: anchor.x - worldX * zoom,
    y: anchor.y - worldY * zoom,
    zoom
  };
}

export function nodeLogicalBounds(
  node: PipelineNode,
  worldSize: CanvasSize,
  measuredSize?: CanvasSize
): NodeBounds {
  const width = measuredSize?.width ?? (nodeWidthPct / 100) * worldSize.width;
  const height = measuredSize?.height ?? (nodeHeightPct / 100) * worldSize.height;
  const left = (node.x / 100) * worldSize.width;
  const top = (node.y / 100) * worldSize.height;
  return {
    left,
    right: left + width,
    top,
    bottom: top + height,
    centerY: top + height / 2
  };
}

export function viewportForFitBounds(
  bounds: readonly NodeBounds[],
  canvasSize: CanvasSize,
  padding = 72,
  maxFitZoom = 1.25
): CanvasViewport | null {
  if (!bounds.length) return null;
  const minX = Math.min(...bounds.map((bound) => bound.left));
  const maxX = Math.max(...bounds.map((bound) => bound.right));
  const minY = Math.min(...bounds.map((bound) => bound.top));
  const maxY = Math.max(...bounds.map((bound) => bound.bottom));
  const boundsWidth = Math.max(maxX - minX, 1);
  const boundsHeight = Math.max(maxY - minY, 1);
  const zoom = clamp(
    Math.min(canvasSize.width / (boundsWidth + padding * 2), canvasSize.height / (boundsHeight + padding * 2)),
    minZoom,
    maxFitZoom
  );
  return {
    x: (canvasSize.width - boundsWidth * zoom) / 2 - minX * zoom,
    y: (canvasSize.height - boundsHeight * zoom) / 2 - minY * zoom,
    zoom
  };
}

export function nodeBoundsCenter(
  node: PipelineNode,
  worldSize: CanvasSize,
  measured?: NodeBounds
): CanvasPoint {
  if (measured) {
    return {
      x: (measured.left + measured.right) / 2,
      y: (measured.top + measured.bottom) / 2
    };
  }
  return {
    x: ((node.x + nodeWidthPct / 2) / 100) * worldSize.width,
    y: ((node.y + nodeHeightPct / 2) / 100) * worldSize.height
  };
}

export function viewportForCenteredPoint(
  current: CanvasViewport,
  canvasSize: CanvasSize,
  center: CanvasPoint
): CanvasViewport {
  return {
    ...current,
    x: canvasSize.width / 2 - center.x * current.zoom,
    y: canvasSize.height / 2 - center.y * current.zoom
  };
}

export function maxNodeDragX(nodeWidth: number, worldWidth: number): number {
  return Math.max(0, 100 - (nodeWidth / Math.max(worldWidth, 1)) * 100);
}

export function nodeDragPosition(
  drag: NodeDragState,
  delta: CanvasPoint,
  viewportZoom: number,
  worldSize: CanvasSize
): CanvasPoint {
  const originX = finiteCoordinate(drag.originX, 0);
  const originY = finiteCoordinate(drag.originY, 0);
  const xInputsFinite = Number.isFinite(drag.originX)
    && Number.isFinite(delta.x)
    && Number.isFinite(viewportZoom)
    && Number.isFinite(worldSize.width);
  const yInputsFinite = Number.isFinite(drag.originY)
    && Number.isFinite(delta.y)
    && Number.isFinite(viewportZoom)
    && Number.isFinite(worldSize.height);
  const nextX = xInputsFinite
    ? originX + (delta.x / Math.max(viewportZoom * worldSize.width, 1)) * 100
    : originX;
  const nextY = yInputsFinite
    ? originY + (delta.y / Math.max(viewportZoom * worldSize.height, 1)) * 100
    : originY;
  return {
    x: finiteCoordinate(nextX, originX),
    y: finiteCoordinate(nextY, originY)
  };
}

export function pipelineNodesWithDragPreview(
  nodes: PipelineNode[],
  preview: PipelineNodeDragPreview | null
): PipelineNode[] {
  if (!preview) return nodes;
  return nodes.map((node) => node.id === preview.nodeId
    ? { ...node, ...preview.position }
    : node);
}

export function pipelineNodePositionsAfterDrag(
  positions: Record<string, NodePosition>,
  preview: PipelineNodeDragPreview
): Record<string, NodePosition> {
  const current = positions[preview.nodeId];
  if (
    current
    && current.x === preview.position.x
    && current.y === preview.position.y
  ) {
    return positions;
  }
  return {
    ...positions,
    [preview.nodeId]: preview.position
  };
}

export function viewportForPan(current: CanvasViewport, pan: CanvasPanState, delta: CanvasPoint): CanvasViewport {
  return {
    x: pan.originX + delta.x,
    y: pan.originY + delta.y,
    zoom: current.zoom
  };
}

export function viewportForScroll(current: CanvasViewport, delta: CanvasPoint): CanvasViewport {
  return {
    ...current,
    x: current.x - delta.x,
    y: current.y - delta.y
  };
}

export function shouldZoomCanvasWheel(input: { ctrlKey: boolean; deltaX: number; deltaY: number }): boolean {
  return input.ctrlKey || Math.abs(input.deltaY) >= Math.abs(input.deltaX);
}

export function canvasWheelZoomFactor(deltaY: number): number {
  return deltaY > 0 ? 0.92 : 1.08;
}

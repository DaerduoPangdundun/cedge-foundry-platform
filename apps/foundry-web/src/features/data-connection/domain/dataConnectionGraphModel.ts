import type { useI18n } from "../../../i18n/context";
import type { DataConnectionRegistryResponse, DataConnectionStatus } from "../../../shared/types";
import { sourceDisplaySystem } from "../source-creation/domain/sourceCreationModel";

export type Source = DataConnectionRegistryResponse["sources"][number];
export type Sync = DataConnectionRegistryResponse["syncs"][number];
export type GraphLayout = "layered" | "radial";
export type NodeKind = "source" | "sync";
export type StatusFilter = DataConnectionStatus | "all";

export type GraphNode = {
  id: string;
  kind: NodeKind;
  label: string;
  sublabel: string;
  status: DataConnectionStatus;
  x: number;
  y: number;
  payload: Source | Sync;
};
export type GraphNodePosition = Pick<GraphNode, "x" | "y">;
export type GraphWorldSize = { width: number; height: number };
export type GraphCardSizing = {
  useCompactCards: boolean;
  useTwoColumnGraph: boolean;
  nodeWidth: number;
  nodeHeight: number;
  nodeCenter: GraphNodePosition;
};
export type GraphDragState =
  | {
    kind: "node";
    pointerId: number;
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startPosition: GraphNodePosition;
    moved: boolean;
  }
  | {
    kind: "pan";
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPan: { x: number; y: number };
    moved: boolean;
  };

export const statusFilters: StatusFilter[] = ["all", "ready", "partial", "blocked", "planned"];
export const graphPositionStorageKey = "foundry-data-connection-node-positions";
export const graphWorldWidth = 760;
export const graphWorldHeight = 520;
export const graphNodeWidth = 232;
export const graphCompactNodeWidth = 170;
export const graphNodeHeight = 88;
export const graphCompactNodeHeight = 78;
export const graphDragThreshold = 3;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function graphNodeCenter(worldSize: GraphWorldSize, nodeWidth: number, nodeHeight: number): GraphNodePosition {
  return {
    x: (nodeWidth / Math.max(worldSize.width, nodeWidth)) * 50,
    y: (nodeHeight / Math.max(worldSize.height, nodeHeight)) * 50
  };
}

export function graphCardSizing(worldSize: GraphWorldSize, showGraphDetails: boolean): GraphCardSizing {
  const useCompactCards = worldSize.width < 560;
  const nodeWidth = useCompactCards ? graphCompactNodeWidth : graphNodeWidth;
  const nodeHeight = showGraphDetails ? graphNodeHeight : graphCompactNodeHeight;
  return {
    useCompactCards,
    useTwoColumnGraph: worldSize.width < 790,
    nodeWidth,
    nodeHeight,
    nodeCenter: graphNodeCenter(worldSize, nodeWidth, nodeHeight)
  };
}

export function boundedGraphPosition(
  position: GraphNodePosition,
  worldWidth: number,
  worldHeight: number,
  nodeWidth = graphNodeWidth,
  nodeHeight = graphNodeHeight
): GraphNodePosition {
  const maxX = 100 - (nodeWidth / Math.max(worldWidth, nodeWidth)) * 100 - 1;
  const maxY = 100 - (nodeHeight / Math.max(worldHeight, nodeHeight)) * 100 - 1;
  return {
    x: clamp(Number(position.x.toFixed(2)), 1, Math.max(1, maxX)),
    y: clamp(Number(position.y.toFixed(2)), 1, Math.max(1, maxY))
  };
}

export function compactGraphPosition(index: number, total: number, worldWidth: number, worldHeight: number, nodeWidth: number, nodeHeight: number): GraphNodePosition {
  const rowCount = Math.max(1, Math.ceil(total / 2));
  const row = Math.floor(index / 2);
  const startY = 18;
  const rightColumnX = 100 - (nodeWidth / Math.max(worldWidth, nodeWidth)) * 100 - 1;
  const maxY = 100 - (nodeHeight / Math.max(worldHeight, nodeHeight)) * 100 - 2;
  const rowStep = rowCount > 1 ? (Math.max(startY + 10, maxY) - startY) / (rowCount - 1) : 0;
  return {
    x: index % 2 === 0 ? 4 : Math.max(4, rightColumnX),
    y: startY + row * Math.max(13, rowStep)
  };
}

export function graphNodes(sources: Source[], syncs: Sync[], layout: GraphLayout): GraphNode[] {
  const positions: Record<GraphLayout, { sources: Array<{ x: number; y: number }>; syncs: Array<{ x: number; y: number }> }> = {
    layered: {
      sources: [
        { x: 4, y: 13 },
        { x: 4, y: 42 },
        { x: 4, y: 70 },
        { x: 35, y: 17 },
        { x: 35, y: 60 }
      ],
      syncs: [
        { x: 35, y: 29 },
        { x: 66, y: 16 },
        { x: 66, y: 34 },
        { x: 66, y: 52 },
        { x: 35, y: 80 },
        { x: 66, y: 75 }
      ]
    },
    radial: {
      sources: [
        { x: 8, y: 16 },
        { x: 8, y: 39 },
        { x: 8, y: 68 },
        { x: 34, y: 22 },
        { x: 34, y: 82 }
      ],
      syncs: [
        { x: 60, y: 8 },
        { x: 60, y: 25 },
        { x: 60, y: 42 },
        { x: 60, y: 59 },
        { x: 34, y: 55 },
        { x: 60, y: 76 }
      ]
    }
  };
  const sourcePositions = positions[layout].sources;
  const syncPositions = positions[layout].syncs;
  return [
    ...sources.map((source, index) => ({
      id: source.id,
      kind: "source" as const,
      label: source.name,
      sublabel: sourceDisplaySystem(source),
      status: source.status,
      x: sourcePositions[index % sourcePositions.length].x,
      y: sourcePositions[index % sourcePositions.length].y,
      payload: source
    })),
    ...syncs.map((sync, index) => ({
      id: sync.id,
      kind: "sync" as const,
      label: sync.name,
      sublabel: sync.target,
      status: sync.status,
      x: syncPositions[index % syncPositions.length].x,
      y: syncPositions[index % syncPositions.length].y,
      payload: sync
    }))
  ];
}

export function positionGraphNodes(
  nodes: GraphNode[],
  manualPositions: Record<string, GraphNodePosition>,
  worldSize: GraphWorldSize,
  sizing: Pick<GraphCardSizing, "useTwoColumnGraph" | "nodeWidth" | "nodeHeight">
): GraphNode[] {
  return nodes.map((node, index) => {
    const manualPosition = manualPositions[node.id];
    const basePosition = manualPosition ?? (
      sizing.useTwoColumnGraph
        ? compactGraphPosition(index, nodes.length, worldSize.width, worldSize.height, sizing.nodeWidth, sizing.nodeHeight)
        : node
    );
    return {
      ...node,
      ...boundedGraphPosition(basePosition, worldSize.width, worldSize.height, sizing.nodeWidth, sizing.nodeHeight)
    };
  });
}

export function focusLineageGraphNodes(nodes: GraphNode[], focusLineage: boolean, activeSource: Source | null | undefined): GraphNode[] {
  if (!focusLineage || !activeSource) return nodes;
  const focusedIds = new Set([activeSource.id, ...activeSource.syncIds]);
  return nodes.filter((node) => focusedIds.has(node.id));
}

export function statusCounts(nodes: GraphNode[]): Record<StatusFilter, number> {
  return {
    all: nodes.length,
    ready: nodes.filter((node) => node.status === "ready").length,
    partial: nodes.filter((node) => node.status === "partial").length,
    blocked: nodes.filter((node) => node.status === "blocked").length,
    planned: nodes.filter((node) => node.status === "planned").length
  };
}

export function visibleGraphNodesForStatus(nodes: GraphNode[], statusFilter: StatusFilter): GraphNode[] {
  return statusFilter === "all" ? nodes : nodes.filter((node) => node.status === statusFilter);
}

export function cleanupManualGraphPositions(
  positions: Record<string, GraphNodePosition>,
  nodes: Array<Pick<GraphNode, "id">>
): Record<string, GraphNodePosition> {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const next = Object.fromEntries(Object.entries(positions).filter(([id]) => nodeIds.has(id)));
  return Object.keys(next).length === Object.keys(positions).length ? positions : next;
}

export function graphPositionStorageKeyForProject(projectId: string | null | undefined): string {
  return projectId ? `${graphPositionStorageKey}:project:${projectId}` : graphPositionStorageKey;
}

export function readStoredGraphPositions(storageKey = graphPositionStorageKey): Record<string, GraphNodePosition> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GraphNodePosition>;
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => Number.isFinite(value?.x) && Number.isFinite(value?.y))
    );
  } catch {
    return {};
  }
}

export function writeStoredGraphPositions(positions: Record<string, GraphNodePosition>, storageKey = graphPositionStorageKey) {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(positions).length) {
      window.localStorage.setItem(storageKey, JSON.stringify(positions));
    } else {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Manual layout persistence is best-effort.
  }
}

export function statusFilterLabel(status: StatusFilter, count: number, i18n: ReturnType<typeof useI18n>): string {
  const label = status === "all" ? i18n.t("dataConnection.statusAll") : i18n.status(status);
  return `${label} ${count}`;
}

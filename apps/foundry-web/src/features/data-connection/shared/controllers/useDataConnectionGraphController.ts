import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import {
  boundedGraphPosition,
  cleanupManualGraphPositions,
  focusLineageGraphNodes,
  graphCardSizing,
  graphDragThreshold,
  graphNodes,
  graphPositionStorageKeyForProject,
  graphWorldHeight,
  graphWorldWidth,
  positionGraphNodes,
  readStoredGraphPositions,
  statusCounts,
  visibleGraphNodesForStatus,
  writeStoredGraphPositions,
  type GraphDragState,
  type GraphLayout,
  type GraphNode,
  type GraphNodePosition,
  type StatusFilter
} from "../../domain/dataConnectionGraphModel";
import type { Source } from "../../domain/dataConnectionModel";

export function useDataConnectionGraphController({
  activeSource,
  currentProjectId,
  dataConnection
}: {
  activeSource: Source | null;
  currentProjectId: string | null;
  dataConnection: DataConnectionRegistryResponse | null;
}) {
  const graphLayoutStorageKey = useMemo(() => graphPositionStorageKeyForProject(currentProjectId), [currentProjectId]);
  const [graphQuery, setGraphQuery] = useState("");
  const [showGraphSearch, setShowGraphSearch] = useState(false);
  const [showGraphDetails, setShowGraphDetails] = useState(false);
  const [graphLayout, setGraphLayout] = useState<GraphLayout>("layered");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [nodePositionOverrides, setNodePositionOverrides] = useState<Record<string, GraphNodePosition>>(() => readStoredGraphPositions(graphLayoutStorageKey));
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [graphWorldSize, setGraphWorldSize] = useState({ width: graphWorldWidth, height: graphWorldHeight });
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [focusLineage, setFocusLineage] = useState(false);
  const graphWorldRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<GraphDragState | null>(null);
  const suppressNodeClickRef = useRef(false);
  const skipNextGraphPositionWriteRef = useRef(false);

  const nodes = useMemo(() => dataConnection ? graphNodes(dataConnection.sources, dataConnection.syncs, graphLayout) : [], [dataConnection, graphLayout]);
  const graphSizing = useMemo(() => graphCardSizing(graphWorldSize, showGraphDetails), [graphWorldSize, showGraphDetails]);
  const graphNodeLayoutWidth = graphSizing.nodeWidth;
  const graphNodeLayoutHeight = graphSizing.nodeHeight;
  const graphNodeCenter = graphSizing.nodeCenter;
  const positionedNodes = useMemo(
    () => positionGraphNodes(nodes, nodePositionOverrides, graphWorldSize, graphSizing),
    [graphSizing, graphWorldSize, nodePositionOverrides, nodes]
  );
  const focusedNodes = useMemo(() => focusLineageGraphNodes(positionedNodes, focusLineage, activeSource), [activeSource, focusLineage, positionedNodes]);
  const graphStatusCounts = useMemo(() => statusCounts(focusedNodes), [focusedNodes]);
  const visibleNodes = useMemo(
    () => visibleGraphNodesForStatus(focusedNodes, statusFilter),
    [focusedNodes, statusFilter]
  );
  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);

  useEffect(() => {
    skipNextGraphPositionWriteRef.current = true;
    setNodePositionOverrides(readStoredGraphPositions(graphLayoutStorageKey));
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [graphLayoutStorageKey]);

  useEffect(() => {
    if (skipNextGraphPositionWriteRef.current) {
      skipNextGraphPositionWriteRef.current = false;
      return;
    }
    writeStoredGraphPositions(nodePositionOverrides, graphLayoutStorageKey);
  }, [graphLayoutStorageKey, nodePositionOverrides]);

  useEffect(() => {
    const element = graphWorldRef.current;
    if (!element) return;
    const updateSize = () => {
      setGraphWorldSize({
        width: element.offsetWidth || graphWorldWidth,
        height: element.offsetHeight || graphWorldHeight
      });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [dataConnection]);

  useEffect(() => {
    setNodePositionOverrides((current) => cleanupManualGraphPositions(current, nodes));
  }, [nodes]);

  useEffect(() => {
    function finishDrag(pointerId: number) {
      const dragState = dragStateRef.current;
      if (!dragState || dragState.pointerId !== pointerId) return;
      suppressNodeClickRef.current = dragState.kind === "node" && dragState.moved;
      dragStateRef.current = null;
      setDraggingNodeId(null);
      setIsPanning(false);
    }

    function handlePointerMove(event: PointerEvent) {
      const dragState = dragStateRef.current;
      if (!dragState || dragState.pointerId !== event.pointerId) return;
      const deltaX = event.clientX - dragState.startClientX;
      const deltaY = event.clientY - dragState.startClientY;
      if (Math.hypot(deltaX, deltaY) > graphDragThreshold) {
        dragState.moved = true;
      }

      if (dragState.kind === "node") {
        const worldWidth = graphWorldRef.current?.offsetWidth ?? graphWorldWidth;
        const worldHeight = graphWorldRef.current?.offsetHeight ?? graphWorldHeight;
        const nextPosition = boundedGraphPosition({
          x: dragState.startPosition.x + (deltaX / (worldWidth * zoom)) * 100,
          y: dragState.startPosition.y + (deltaY / (worldHeight * zoom)) * 100
        }, worldWidth, worldHeight, graphNodeLayoutWidth, graphNodeLayoutHeight);
        setNodePositionOverrides((current) => {
          const next = { ...current, [dragState.nodeId]: nextPosition };
          writeStoredGraphPositions(next, graphLayoutStorageKey);
          return next;
        });
        event.preventDefault();
        return;
      }

      setPan({
        x: dragState.startPan.x + deltaX,
        y: dragState.startPan.y + deltaY
      });
      event.preventDefault();
    }

    function handlePointerUp(event: PointerEvent) {
      finishDrag(event.pointerId);
    }

    function handlePointerCancel(event: PointerEvent) {
      finishDrag(event.pointerId);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [graphLayoutStorageKey, graphNodeLayoutHeight, graphNodeLayoutWidth, zoom]);

  function resetGraphView(clearManualPositions = false) {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (clearManualPositions) {
      writeStoredGraphPositions({}, graphLayoutStorageKey);
      setNodePositionOverrides({});
    }
  }

  function toggleGraphLayout() {
    setGraphLayout((layout) => layout === "layered" ? "radial" : "layered");
    resetGraphView(true);
  }

  function startGraphPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest(".dc-graph-node, .dc-graph-search, .dc-zoom")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      kind: "pan",
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPan: pan,
      moved: false
    };
    setIsPanning(true);
  }

  function startNodeDrag(event: ReactPointerEvent<HTMLButtonElement>, node: GraphNode) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressNodeClickRef.current = false;
    dragStateRef.current = {
      kind: "node",
      pointerId: event.pointerId,
      nodeId: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPosition: { x: node.x, y: node.y },
      moved: false
    };
    setDraggingNodeId(node.id);
  }

  function consumeSuppressedNodeClick(): boolean {
    if (!suppressNodeClickRef.current) return false;
    suppressNodeClickRef.current = false;
    return true;
  }

  return {
    draggingNodeId,
    focusLineage,
    graphLayout,
    graphNodeCenter,
    graphQuery,
    graphStatusCounts,
    graphWorldRef,
    isPanning,
    pan,
    positionedNodes,
    setFocusLineage,
    setGraphQuery,
    setShowGraphDetails,
    setShowGraphSearch,
    setStatusFilter,
    setZoom,
    showGraphDetails,
    showGraphSearch,
    startGraphPan,
    startNodeDrag,
    statusFilter,
    toggleGraphLayout,
    visibleNodeIds,
    visibleNodes,
    zoom,
    consumeSuppressedNodeClick,
    resetGraphView
  };
}

export type DataConnectionGraphController = ReturnType<typeof useDataConnectionGraphController>;

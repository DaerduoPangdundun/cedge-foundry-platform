import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
  type WheelEvent as ReactWheelEvent
} from "react";
import { clearBrowserSelection } from "../graph/pipelineGraphUtils";
import type {
  CanvasPanState,
  CanvasViewport,
  NodeBounds,
  NodeDragState,
  NodePosition,
  PipelineNode
} from "../core/pipelineTypes";
import {
  canvasWheelZoomFactor,
  canvasWorldSize,
  maxNodeDragX,
  nodeBoundsCenter,
  nodeDragPosition,
  nodeLogicalBounds,
  pipelineNodePositionsAfterDrag,
  shouldZoomCanvasWheel,
  viewportForCenteredPoint,
  viewportForFitBounds,
  viewportForPan,
  viewportForScroll,
  viewportForZoom
} from "./pipelineCanvasController";

type UsePipelineCanvasControllerOptions = {
  displayNodes: PipelineNode[];
  isGraphTab: boolean;
  layoutBlocked: boolean;
  layoutRequest: number;
  pendingRevealNodeId: string | null;
  viewport: CanvasViewport;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
  onNodeDragSelect: (node: PipelineNode) => void;
  onNodePositionCommit: () => void;
  onCanvasBackgroundPointerDown: () => void;
};

const CANVAS_POINTER_IGNORE_SELECTOR = [
  ".pipeline-node",
  ".pipeline-node-selection-ui",
  ".pipeline-node-context-menu",
  ".pipeline-action-menu",
  ".pipeline-zoom-tools",
  ".pipeline-canvas-floating-ui"
].join(",");

export function usePipelineCanvasController({
  displayNodes,
  isGraphTab,
  layoutBlocked,
  layoutRequest,
  pendingRevealNodeId,
  viewport,
  setViewport,
  setNodePositions,
  setPendingRevealNodeId,
  onNodeDragSelect,
  onNodePositionCommit,
  onCanvasBackgroundPointerDown
}: UsePipelineCanvasControllerOptions) {
  const [nodeBounds, setNodeBounds] = useState<Record<string, NodeBounds>>({});
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    nodeId: string;
    position: NodePosition;
  } | null>(null);
  const [panning, setPanning] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragRef = useRef<NodeDragState | null>(null);
  const dragPreviewRef = useRef<{
    nodeId: string;
    position: NodePosition;
  } | null>(null);
  const panRef = useRef<CanvasPanState | null>(null);
  const suppressClickRef = useRef<string | null>(null);
  const handledLayoutRequestRef = useRef(0);

  const getGraphWorldSize = useCallback(() => {
    const canvas = canvasRef.current;
    const world = worldRef.current;
    return canvasWorldSize({
      canvasHeight: canvas?.clientHeight,
      canvasWidth: canvas?.clientWidth,
      worldHeight: world?.offsetHeight,
      worldWidth: world?.offsetWidth
    });
  }, []);

  const collectNodeBounds = useCallback(() => {
    const world = worldRef.current;
    if (!world) return null;
    const worldRect = world.getBoundingClientRect();
    const zoom = Math.max(viewport.zoom, 0.01);
    const nextBounds: Record<string, NodeBounds> = {};
    for (const node of displayNodes) {
      const element = nodeRefs.current[node.id];
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      const left = (rect.left - worldRect.left) / zoom;
      const top = (rect.top - worldRect.top) / zoom;
      const width = rect.width / zoom;
      const height = rect.height / zoom;
      nextBounds[node.id] = {
        left,
        right: left + width,
        top,
        bottom: top + height,
        centerY: top + height / 2
      };
    }
    return nextBounds;
  }, [displayNodes, viewport.zoom]);

  const measureNodeBounds = useCallback(() => {
    const nextBounds = collectNodeBounds();
    if (nextBounds) setNodeBounds(nextBounds);
  }, [collectNodeBounds]);

  const clearNodeBounds = useCallback(() => {
    setNodeBounds({});
  }, []);

  useEffect(() => {
    const visibleNodeIds = new Set(displayNodes.map((node) => node.id));
    setNodeBounds((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([nodeId]) => visibleNodeIds.has(nodeId)));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [displayNodes]);

  useLayoutEffect(() => {
    if (isGraphTab) measureNodeBounds();
  }, [isGraphTab, measureNodeBounds]);

  useEffect(() => {
    if (!isGraphTab) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resizeObserver = new ResizeObserver(() => measureNodeBounds());
    resizeObserver.observe(canvas);
    for (const node of displayNodes) {
      const element = nodeRefs.current[node.id];
      if (element) resizeObserver.observe(element);
    }
    window.addEventListener("resize", measureNodeBounds);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", measureNodeBounds);
    };
  }, [displayNodes, isGraphTab, measureNodeBounds]);

  const applyZoom = useCallback((nextZoom: number, anchorClientX?: number, anchorClientY?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const anchorX = anchorClientX === undefined ? canvasRect.width / 2 : anchorClientX - canvasRect.left;
    const anchorY = anchorClientY === undefined ? canvasRect.height / 2 : anchorClientY - canvasRect.top;
    setViewport((current) => viewportForZoom(current, nextZoom, { x: anchorX, y: anchorY }));
    requestAnimationFrame(measureNodeBounds);
  }, [measureNodeBounds, setViewport]);

  const zoomBy = useCallback((multiplier: number) => {
    applyZoom(viewport.zoom * multiplier);
  }, [applyZoom, viewport.zoom]);

  const logicalBoundsForNodes = useCallback((nodes: PipelineNode[]): NodeBounds[] => {
    const worldSize = getGraphWorldSize();
    const zoom = Math.max(viewport.zoom, 0.01);
    return nodes.map((node) => {
      const element = nodeRefs.current[node.id];
      const rect = element?.getBoundingClientRect();
      const measuredSize = rect ? { width: rect.width / zoom, height: rect.height / zoom } : undefined;
      return nodeLogicalBounds(node, worldSize, measuredSize);
    });
  }, [getGraphWorldSize, viewport.zoom]);

  const fitGraphToView = useCallback((nodesOverride?: PipelineNode[]) => {
    const canvas = canvasRef.current;
    if (!canvas || !displayNodes.length) return;
    const latestBounds = nodesOverride ? null : collectNodeBounds();
    if (latestBounds) setNodeBounds(latestBounds);
    const measuredByNodeId = latestBounds ?? nodeBounds;
    const measuredBounds = Object.values(measuredByNodeId);
    const hasCompleteMeasurements = displayNodes.every((node) => measuredByNodeId[node.id]);
    const bounds = nodesOverride
      ? logicalBoundsForNodes(nodesOverride)
      : measuredBounds.length && hasCompleteMeasurements
        ? measuredBounds
        : logicalBoundsForNodes(displayNodes);
    if (!bounds.length) return;
    const canvasRect = canvas.getBoundingClientRect();
    const nextViewport = viewportForFitBounds(bounds, { width: canvasRect.width, height: canvasRect.height });
    if (nextViewport) setViewport(nextViewport);
  }, [collectNodeBounds, displayNodes, logicalBoundsForNodes, nodeBounds, setViewport]);

  useLayoutEffect(() => {
    if (!layoutRequest || handledLayoutRequestRef.current === layoutRequest || !isGraphTab || layoutBlocked) return undefined;
    handledLayoutRequestRef.current = layoutRequest;
    const frame = requestAnimationFrame(() => fitGraphToView(displayNodes));
    return () => cancelAnimationFrame(frame);
  }, [displayNodes, fitGraphToView, isGraphTab, layoutBlocked, layoutRequest]);

  const centerNode = useCallback((node: PipelineNode) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const worldSize = getGraphWorldSize();
    const measured = nodeBounds[node.id];
    const center = nodeBoundsCenter(node, worldSize, measured);
    setViewport((current) => viewportForCenteredPoint(current, { width: canvasRect.width, height: canvasRect.height }, center));
  }, [getGraphWorldSize, nodeBounds, setViewport]);

  useLayoutEffect(() => {
    if (!pendingRevealNodeId || !isGraphTab || layoutBlocked) return undefined;
    const node = displayNodes.find((candidate) => candidate.id === pendingRevealNodeId);
    if (!node) return undefined;
    const frame = requestAnimationFrame(() => {
      centerNode(node);
      setPendingRevealNodeId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [centerNode, displayNodes, isGraphTab, layoutBlocked, pendingRevealNodeId, setPendingRevealNodeId]);

  const handleNodePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>, node: PipelineNode) => {
    if (event.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    clearBrowserSelection();
    const worldSize = getGraphWorldSize();
    const nodeRect = event.currentTarget.getBoundingClientRect();
    const nodeWidth = nodeRect.width / Math.max(viewport.zoom, 0.01);
    dragRef.current = {
      nodeId: node.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: node.x,
      originY: node.y,
      maxX: maxNodeDragX(nodeWidth, worldSize.width),
      moved: false
    };
    dragPreviewRef.current = null;
    setDragPreview(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingNodeId(node.id);
  }, [getGraphWorldSize, viewport.zoom]);

  const handleNodePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !canvas) return;

    const worldSize = getGraphWorldSize();
    const deltaX = event.clientX - drag.startClientX;
    const deltaY = event.clientY - drag.startClientY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) drag.moved = true;

    const nextPosition = nodeDragPosition(drag, { x: deltaX, y: deltaY }, viewport.zoom, worldSize);

    event.preventDefault();
    clearBrowserSelection();
    const preview = {
      nodeId: drag.nodeId,
      position: nextPosition
    };
    dragPreviewRef.current = preview;
    setDragPreview(preview);
    requestAnimationFrame(measureNodeBounds);
  }, [getGraphWorldSize, measureNodeBounds, viewport.zoom]);

  const finishNodeDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>, node: PipelineNode) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const preview = dragPreviewRef.current;
    if (drag.moved && preview?.nodeId === drag.nodeId) {
      onNodePositionCommit();
      setNodePositions((current) => pipelineNodePositionsAfterDrag(current, preview));
    }
    dragRef.current = null;
    dragPreviewRef.current = null;
    setDragPreview(null);
    setDraggingNodeId(null);
    if (drag.moved) {
      suppressClickRef.current = drag.nodeId;
      onNodeDragSelect(node);
    }
  }, [onNodeDragSelect, onNodePositionCommit, setNodePositions]);

  const consumeSuppressedNodeClick = useCallback((nodeId: string) => {
    if (suppressClickRef.current !== nodeId) return false;
    suppressClickRef.current = null;
    return true;
  }, []);

  const handleCanvasPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(CANVAS_POINTER_IGNORE_SELECTOR)) return;
    onCanvasBackgroundPointerDown();
    if (event.button !== 0) return;
    event.preventDefault();
    clearBrowserSelection();
    panRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
      moved: false
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPanning(true);
  }, [onCanvasBackgroundPointerDown, viewport.x, viewport.y]);

  const handleCanvasPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - pan.startClientX;
    const deltaY = event.clientY - pan.startClientY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) pan.moved = true;
    event.preventDefault();
    clearBrowserSelection();
    setViewport((current) => viewportForPan(current, pan, { x: deltaX, y: deltaY }));
  }, [setViewport]);

  const finishCanvasPan = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    panRef.current = null;
    setPanning(false);
  }, []);

  const handleCanvasWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    if (shouldZoomCanvasWheel({ ctrlKey: event.ctrlKey, deltaX: event.deltaX, deltaY: event.deltaY })) {
      event.preventDefault();
      const factor = canvasWheelZoomFactor(event.deltaY);
      applyZoom(viewport.zoom * factor, event.clientX, event.clientY);
      return;
    }
    setViewport((current) => viewportForScroll(current, { x: event.deltaX, y: event.deltaY }));
  }, [applyZoom, setViewport, viewport.zoom]);

  return {
    canvasRef,
    worldRef,
    nodeRefs,
    nodeBounds,
    draggingNodeId,
    dragPreview,
    panning,
    clearNodeBounds,
    getGraphWorldSize,
    fitGraphToView,
    centerNode,
    zoomBy,
    handleNodePointerDown,
    handleNodePointerMove,
    finishNodeDrag,
    consumeSuppressedNodeClick,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    finishCanvasPan,
    handleCanvasWheel
  };
}

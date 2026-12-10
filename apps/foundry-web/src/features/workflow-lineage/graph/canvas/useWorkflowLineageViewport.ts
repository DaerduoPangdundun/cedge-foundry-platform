import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from "react";
import type {
  WorkflowLineageGraphDependencyScope,
  WorkflowLineageNode,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import {
  canvasBoundsForNodes,
  clamp,
  defaultViewport,
  maxZoom,
  minZoom,
  nodeHeight,
  nodeWidth,
  type CanvasViewport
} from "../../domain/WorkflowLineageModel";
import { fitCodeLineageViewport } from "../../integrations/code-lineage/CodeLineageViewport";

export function useWorkflowLineageViewport({
  canvasRef,
  codeLineageActive,
  dataConnectionTableId,
  graphDependencyScope,
  graphMemberNodes,
  homeVisible,
  layoutResetKey,
  lineageRuntimeId,
  nodeCount,
  setViewport,
  storedLayoutHasViewport,
  textNodes,
  viewport,
  visibleNodes
}: {
  canvasRef: RefObject<HTMLDivElement | null>;
  codeLineageActive: boolean;
  dataConnectionTableId?: string;
  graphDependencyScope: WorkflowLineageGraphDependencyScope;
  graphMemberNodes: WorkflowLineageNode[];
  homeVisible: boolean;
  layoutResetKey: string;
  lineageRuntimeId?: string;
  nodeCount: number;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  storedLayoutHasViewport: boolean;
  textNodes: WorkflowLineageTextNode[];
  viewport: CanvasViewport;
  visibleNodes: WorkflowLineageNode[];
}) {
  const initialFitKeyRef = useRef<string | null>(null);
  const pendingHomeFitRef = useRef<number | null>(null);
  const homeFitRequestRef = useRef(0);
  const [homeFitVersion, setHomeFitVersion] = useState(0);

  const canvasBounds = useMemo(
    () => canvasBoundsForNodes(codeLineageActive ? [] : graphMemberNodes, codeLineageActive ? [] : textNodes),
    [codeLineageActive, graphMemberNodes, textNodes]
  );

  const fitGraphToView = useCallback((nodesOverride?: WorkflowLineageNode[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (codeLineageActive) {
      setViewport((current) => fitCodeLineageViewport(canvas, current));
      return;
    }
    const targetNodes = nodesOverride ?? visibleNodes;
    const targetRects = [
      ...targetNodes.map((node) => ({ x: node.x, y: node.y, width: nodeWidth, height: nodeHeight })),
      ...(codeLineageActive ? [] : textNodes)
    ];
    if (!targetRects.length) return;
    const canvasRect = canvas.getBoundingClientRect();
    if (canvasRect.width <= 0 || canvasRect.height <= 0) return;
    const minX = Math.min(...targetRects.map((rect) => rect.x));
    const maxX = Math.max(...targetRects.map((rect) => rect.x + rect.width));
    const minY = Math.min(...targetRects.map((rect) => rect.y));
    const maxY = Math.max(...targetRects.map((rect) => rect.y + rect.height));
    const padding = 72;
    const boundsWidth = Math.max(maxX - minX, 1);
    const boundsHeight = Math.max(maxY - minY, 1);
    const zoom = clamp(
      Math.min(canvasRect.width / (boundsWidth + padding * 2), canvasRect.height / (boundsHeight + padding * 2)),
      minZoom,
      1.25
    );
    setViewport({
      x: (canvasRect.width - boundsWidth * zoom) / 2 - minX * zoom,
      y: (canvasRect.height - boundsHeight * zoom) / 2 - minY * zoom,
      zoom
    });
  }, [canvasRef, codeLineageActive, setViewport, textNodes, visibleNodes]);

  useLayoutEffect(() => {
    initialFitKeyRef.current = null;
  }, [dataConnectionTableId, layoutResetKey]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (homeVisible || !canvas || typeof ResizeObserver === "undefined") return;
    let previous = canvas.getBoundingClientRect();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const next = canvas.getBoundingClientRect();
      if (Math.abs(next.width - previous.width) < 1 && Math.abs(next.height - previous.height) < 1) return;
      previous = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitGraphToView());
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [canvasRef, codeLineageActive, fitGraphToView, homeVisible]);

  useLayoutEffect(() => {
    if (homeVisible || codeLineageActive || !lineageRuntimeId || storedLayoutHasViewport || pendingHomeFitRef.current !== null) return;
    const fitKey = `${lineageRuntimeId}:${nodeCount}`;
    if (initialFitKeyRef.current === fitKey) return;
    initialFitKeyRef.current = fitKey;
    fitGraphToView(graphMemberNodes);
  }, [
    codeLineageActive,
    fitGraphToView,
    graphMemberNodes,
    homeVisible,
    lineageRuntimeId,
    nodeCount,
    storedLayoutHasViewport
  ]);

  useLayoutEffect(() => {
    if (homeVisible || !dataConnectionTableId) return;
    fitGraphToView(graphMemberNodes);
  }, [dataConnectionTableId, fitGraphToView, graphMemberNodes, homeVisible]);

  useLayoutEffect(() => {
    // The request and node selection are committed together. Do not fit the
    // previous render's full catalog before the focused graph is committed.
    if (homeVisible || pendingHomeFitRef.current !== homeFitVersion) return;
    if (!canvasRef.current || !graphMemberNodes.length) return;
    fitGraphToView(graphMemberNodes);
    pendingHomeFitRef.current = null;
  }, [canvasRef, fitGraphToView, graphMemberNodes, homeFitVersion, homeVisible]);

  useLayoutEffect(() => {
    if (homeVisible || codeLineageActive || !visibleNodes.length || pendingHomeFitRef.current !== null) return;
    fitGraphToView(visibleNodes);
    // Scope changes are the explicit user action that should re-fit the graph.
    // Other graph mutations preserve the viewport so editing does not jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphDependencyScope]);

  const applyZoom = useCallback((nextZoom: number, anchorClientX?: number, anchorClientY?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const anchorX = anchorClientX === undefined ? canvasRect.width / 2 : anchorClientX - canvasRect.left;
    const anchorY = anchorClientY === undefined ? canvasRect.height / 2 : anchorClientY - canvasRect.top;
    setViewport((current) => {
      const zoom = clamp(nextZoom, minZoom, maxZoom);
      const worldX = (anchorX - current.x) / current.zoom;
      const worldY = (anchorY - current.y) / current.zoom;
      return {
        x: anchorX - worldX * zoom,
        y: anchorY - worldY * zoom,
        zoom
      };
    });
  }, [canvasRef, setViewport]);

  const zoomBy = useCallback((multiplier: number) => {
    applyZoom(viewport.zoom * multiplier);
  }, [applyZoom, viewport.zoom]);

  const centerNode = useCallback((node: WorkflowLineageNode) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    setViewport((current) => ({
      ...current,
      x: canvasRect.width / 2 - (node.x + nodeWidth / 2) * current.zoom,
      y: canvasRect.height / 2 - (node.y + nodeHeight / 2) * current.zoom
    }));
  }, [canvasRef, setViewport]);

  const requestHomeGraphFit = useCallback(() => {
    const version = ++homeFitRequestRef.current;
    pendingHomeFitRef.current = version;
    setViewport(defaultViewport);
    setHomeFitVersion(version);
  }, [setViewport]);

  return {
    applyZoom,
    canvasBounds,
    centerNode,
    fitGraphToView,
    requestHomeGraphFit,
    zoomBy
  };
}

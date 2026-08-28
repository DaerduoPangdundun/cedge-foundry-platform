import {
  useRef,
  useState,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
  type WheelEvent as ReactWheelEvent
} from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  clearBrowserSelection,
  type CanvasInteractionMode,
  type CanvasPanState,
  type CanvasViewport,
  type NodeDragState,
  type NodePosition
} from "../../domain/WorkflowLineageModel";
import type { WorkflowLineageGraphEditSnapshot } from "../history/WorkflowLineageGraphHistory";

type CanvasSelectionDragState = {
  additive: boolean;
  currentX: number;
  currentY: number;
  pointerId: number;
  startX: number;
  startY: number;
};

export type CanvasSelectionRect = {
  height: number;
  left: number;
  top: number;
  width: number;
};

export function useWorkflowLineageCanvasInteractions({
  applyZoom,
  canvasInteractionMode,
  captureGraphEditSnapshot,
  recordGraphChange,
  selectNode,
  selectedNodeIds,
  selectedNodeIdSet,
  setNodePositions,
  setLeftCollapsed,
  setRightCollapsed,
  setSelectedNodeId,
  setSelectedNodeIds,
  setViewport,
  viewport
}: {
  applyZoom: (nextZoom: number, anchorClientX?: number, anchorClientY?: number) => void;
  canvasInteractionMode: CanvasInteractionMode;
  captureGraphEditSnapshot: () => WorkflowLineageGraphEditSnapshot;
  recordGraphChange: (snapshot?: WorkflowLineageGraphEditSnapshot) => void;
  selectNode: (node: WorkflowLineageNode) => void;
  selectedNodeIds: string[];
  selectedNodeIdSet: Set<string>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setLeftCollapsed: Dispatch<SetStateAction<boolean>>;
  setRightCollapsed: Dispatch<SetStateAction<boolean>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  viewport: CanvasViewport;
}) {
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [canvasSelectionRect, setCanvasSelectionRect] = useState<CanvasSelectionRect | null>(null);
  const dragRef = useRef<NodeDragState | null>(null);
  const panRef = useRef<CanvasPanState | null>(null);
  const selectionDragRef = useRef<CanvasSelectionDragState | null>(null);
  const suppressClickRef = useRef<string | null>(null);
  const pendingNodeDragSnapshotRef = useRef<WorkflowLineageGraphEditSnapshot | null>(null);

  function handleNodePointerDown(event: ReactPointerEvent<HTMLElement>, node: WorkflowLineageNode) {
    if (event.button !== 0) return;
    if (canvasInteractionMode === "select") {
      event.preventDefault();
      clearBrowserSelection();
      return;
    }
    event.preventDefault();
    clearBrowserSelection();
    pendingNodeDragSnapshotRef.current = captureGraphEditSnapshot();
    dragRef.current = {
      nodeId: node.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: node.x,
      originY: node.y,
      moved: false
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingNodeId(node.id);
  }

  function handleNodePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startClientX;
    const deltaY = event.clientY - drag.startClientY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) drag.moved = true;
    event.preventDefault();
    clearBrowserSelection();
    setNodePositions((current) => ({
      ...current,
      [drag.nodeId]: {
        x: drag.originX + deltaX / Math.max(viewport.zoom, 0.01),
        y: drag.originY + deltaY / Math.max(viewport.zoom, 0.01)
      }
    }));
  }

  function finishNodeDrag(event: ReactPointerEvent<HTMLElement>, node: WorkflowLineageNode) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDraggingNodeId(null);
    if (drag.moved) {
      if (pendingNodeDragSnapshotRef.current) recordGraphChange(pendingNodeDragSnapshotRef.current);
      suppressClickRef.current = drag.nodeId;
      selectNode(node);
    }
    pendingNodeDragSnapshotRef.current = null;
  }

  function handleNodeClick(event: ReactMouseEvent<HTMLElement>, node: WorkflowLineageNode) {
    if (suppressClickRef.current === node.id) {
      suppressClickRef.current = null;
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const nextNodeIds = selectedNodeIdSet.has(node.id)
        ? selectedNodeIds.filter((nodeId) => nodeId !== node.id)
        : [...selectedNodeIds, node.id];
      const nextPrimaryNodeId = nextNodeIds.at(-1) ?? "";
      setSelectedNodeIds(nextNodeIds);
      setSelectedNodeId(nextPrimaryNodeId);
      if (nextNodeIds.length) setLeftCollapsed(false);
      if (nextNodeIds.length > 1) setRightCollapsed(true);
      return;
    }
    selectNode(node);
  }

  function handleCanvasPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".workflow-lineage-node")
      || target.closest(".workflow-lineage-text-node")
      || target.closest(".workflow-lineage-floating-ui")
    ) return;
    if (event.button !== 0) return;
    if (canvasInteractionMode === "select" || event.shiftKey) {
      event.preventDefault();
      clearBrowserSelection();
      const bounds = event.currentTarget.getBoundingClientRect();
      const startX = event.clientX - bounds.left;
      const startY = event.clientY - bounds.top;
      selectionDragRef.current = {
        additive: event.ctrlKey || event.metaKey,
        currentX: startX,
        currentY: startY,
        pointerId: event.pointerId,
        startX,
        startY
      };
      setCanvasSelectionRect({ height: 0, left: startX, top: startY, width: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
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
  }

  function handleCanvasPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const selectionDrag = selectionDragRef.current;
    if (selectionDrag && selectionDrag.pointerId === event.pointerId) {
      const bounds = event.currentTarget.getBoundingClientRect();
      selectionDrag.currentX = event.clientX - bounds.left;
      selectionDrag.currentY = event.clientY - bounds.top;
      event.preventDefault();
      setCanvasSelectionRect({
        height: Math.abs(selectionDrag.currentY - selectionDrag.startY),
        left: Math.min(selectionDrag.startX, selectionDrag.currentX),
        top: Math.min(selectionDrag.startY, selectionDrag.currentY),
        width: Math.abs(selectionDrag.currentX - selectionDrag.startX)
      });
      return;
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - pan.startClientX;
    const deltaY = event.clientY - pan.startClientY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) pan.moved = true;
    event.preventDefault();
    clearBrowserSelection();
    setViewport((current) => ({
      ...current,
      x: pan.originX + deltaX,
      y: pan.originY + deltaY
    }));
  }

  function finishCanvasPan(event: ReactPointerEvent<HTMLDivElement>) {
    const selectionDrag = selectionDragRef.current;
    if (selectionDrag && selectionDrag.pointerId === event.pointerId) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const shellBounds = event.currentTarget.getBoundingClientRect();
      const left = shellBounds.left + Math.min(selectionDrag.startX, selectionDrag.currentX);
      const top = shellBounds.top + Math.min(selectionDrag.startY, selectionDrag.currentY);
      const right = shellBounds.left + Math.max(selectionDrag.startX, selectionDrag.currentX);
      const bottom = shellBounds.top + Math.max(selectionDrag.startY, selectionDrag.currentY);
      const hitNodeIds = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".workflow-lineage-node[data-node-id]"))
        .filter((element) => {
          const bounds = element.getBoundingClientRect();
          return bounds.right >= left && bounds.left <= right && bounds.bottom >= top && bounds.top <= bottom;
        })
        .flatMap((element) => element.dataset.nodeId ? [element.dataset.nodeId] : []);
      const nextNodeIds = selectionDrag.additive
        ? Array.from(new Set([...selectedNodeIds, ...hitNodeIds]))
        : hitNodeIds;
      const nextPrimaryNodeId = nextNodeIds.at(-1) ?? "";
      setSelectedNodeIds(nextNodeIds);
      setSelectedNodeId(nextPrimaryNodeId);
      if (nextNodeIds.length) setLeftCollapsed(false);
      if (nextNodeIds.length > 1) setRightCollapsed(true);
      selectionDragRef.current = null;
      setCanvasSelectionRect(null);
      return;
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    panRef.current = null;
    setPanning(false);
  }

  function handleCanvasWheel(event: ReactWheelEvent<HTMLDivElement>) {
    if (event.ctrlKey || Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 0.92 : 1.08;
      applyZoom(viewport.zoom * factor, event.clientX, event.clientY);
      return;
    }
    setViewport((current) => ({
      ...current,
      x: current.x - event.deltaX,
      y: current.y - event.deltaY
    }));
  }

  return {
    canvasSelectionRect,
    draggingNodeId,
    finishCanvasPan,
    finishNodeDrag,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasWheel,
    handleNodeClick,
    handleNodePointerDown,
    handleNodePointerMove,
    panning
  };
}

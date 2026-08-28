import {
  useRef,
  useState,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction
} from "react";
import type { WorkflowLineageTextNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import {
  clamp,
  type CanvasViewport,
  type NodeDragState
} from "../../domain/WorkflowLineageModel";
import type { WorkflowLineageGraphEditSnapshot } from "../history/WorkflowLineageGraphHistory";
import { workflowLineageLocalId } from "../../controllers/WorkflowLineageControllerUtils";

type TextNodeContextMenuState = {
  nodeId: string;
  left: number;
  top: number;
};

export function useWorkflowLineageTextNodes({
  canvasRef,
  captureGraphEditSnapshot,
  i18n,
  recordGraphChange,
  setNotice,
  setSelectedNodeId,
  setSelectedNodeIds,
  viewport
}: {
  canvasRef: MutableRefObject<HTMLDivElement | null>;
  captureGraphEditSnapshot: () => WorkflowLineageGraphEditSnapshot;
  i18n: I18nApi;
  recordGraphChange: (snapshot?: WorkflowLineageGraphEditSnapshot) => void;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  viewport: CanvasViewport;
}) {
  const [textNodes, setTextNodes] = useState<WorkflowLineageTextNode[]>([]);
  const [selectedTextNodeId, setSelectedTextNodeId] = useState<string | null>(null);
  const [editingTextNodeId, setEditingTextNodeId] = useState<string | null>(null);
  const [textNodeDraft, setTextNodeDraft] = useState("");
  const [textNodeContextMenu, setTextNodeContextMenu] = useState<TextNodeContextMenuState | null>(null);
  const textNodeDragRef = useRef<NodeDragState | null>(null);
  const pendingTextNodeDragSnapshotRef = useRef<WorkflowLineageGraphEditSnapshot | null>(null);

  function addTextNode() {
    recordGraphChange();
    const bounds = canvasRef.current?.getBoundingClientRect();
    const zoom = Math.max(viewport.zoom, 0.01);
    const node: WorkflowLineageTextNode = {
      id: workflowLineageLocalId("text"),
      markdown: i18n.t("workflowLineage.textNode.defaultMarkdown"),
      x: ((bounds?.width ?? 900) / 2 - viewport.x) / zoom - 150,
      y: ((bounds?.height ?? 600) / 2 - viewport.y) / zoom - 90,
      width: 300,
      height: 180,
      color: "#ffffff"
    };
    setTextNodes((current) => [...current, node]);
    setSelectedTextNodeId(node.id);
    setEditingTextNodeId(node.id);
    setTextNodeDraft(node.markdown);
    setSelectedNodeIds([]);
    setSelectedNodeId("");
    setTextNodeContextMenu(null);
  }

  function startEditingTextNode(node: WorkflowLineageTextNode) {
    setSelectedTextNodeId(node.id);
    setEditingTextNodeId(node.id);
    setTextNodeDraft(node.markdown);
    setTextNodeContextMenu(null);
  }

  function saveTextNodeEdit() {
    if (!editingTextNodeId) return;
    const existingNode = textNodes.find((node) => node.id === editingTextNodeId);
    if (existingNode && existingNode.markdown !== textNodeDraft) recordGraphChange();
    setTextNodes((current) => current.map((node) => node.id === editingTextNodeId
      ? { ...node, markdown: textNodeDraft }
      : node));
    setEditingTextNodeId(null);
    setNotice(i18n.t("workflowLineage.notice.textNodeSaved"));
  }

  function deleteTextNode(nodeId: string) {
    if (!textNodes.some((node) => node.id === nodeId)) return;
    recordGraphChange();
    setTextNodes((current) => current.filter((node) => node.id !== nodeId));
    if (selectedTextNodeId === nodeId) setSelectedTextNodeId(null);
    if (editingTextNodeId === nodeId) setEditingTextNodeId(null);
    setTextNodeContextMenu(null);
    setNotice(i18n.t("workflowLineage.notice.textNodeDeleted"));
  }

  function colorTextNode(nodeId: string, color: string) {
    const node = textNodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.color === color) return;
    recordGraphChange();
    setTextNodes((current) => current.map((candidate) => candidate.id === nodeId ? { ...candidate, color } : candidate));
    setTextNodeContextMenu(null);
  }

  function handleTextNodePointerDown(event: ReactPointerEvent<HTMLElement>, node: WorkflowLineageTextNode) {
    if (event.button !== 0 || editingTextNodeId === node.id) return;
    event.preventDefault();
    event.stopPropagation();
    pendingTextNodeDragSnapshotRef.current = captureGraphEditSnapshot();
    textNodeDragRef.current = {
      nodeId: node.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: node.x,
      originY: node.y,
      moved: false
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedTextNodeId(node.id);
    setSelectedNodeIds([]);
    setSelectedNodeId("");
  }

  function handleTextNodePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = textNodeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startClientX;
    const deltaY = event.clientY - drag.startClientY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 3) drag.moved = true;
    event.preventDefault();
    setTextNodes((current) => current.map((node) => node.id === drag.nodeId ? {
      ...node,
      x: drag.originX + deltaX / Math.max(viewport.zoom, 0.01),
      y: drag.originY + deltaY / Math.max(viewport.zoom, 0.01)
    } : node));
  }

  function finishTextNodeDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = textNodeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved && pendingTextNodeDragSnapshotRef.current) recordGraphChange(pendingTextNodeDragSnapshotRef.current);
    pendingTextNodeDragSnapshotRef.current = null;
    textNodeDragRef.current = null;
  }

  function commitTextNodeResize(nodeId: string, element: HTMLElement) {
    const width = clamp(element.offsetWidth, 180, 1_200);
    const height = clamp(element.offsetHeight, 96, 1_000);
    const node = textNodes.find((candidate) => candidate.id === nodeId);
    if (node && (node.width !== width || node.height !== height)) recordGraphChange();
    setTextNodes((current) => current.map((candidate) => candidate.id === nodeId && (candidate.width !== width || candidate.height !== height)
      ? { ...candidate, width, height }
      : candidate));
  }

  function openTextNodeContextMenu(event: ReactMouseEvent<HTMLElement>, nodeId: string) {
    event.preventDefault();
    event.stopPropagation();
    const bounds = canvasRef.current?.getBoundingClientRect();
    setSelectedTextNodeId(nodeId);
    setSelectedNodeIds([]);
    setSelectedNodeId("");
    setTextNodeContextMenu({
      nodeId,
      left: event.clientX - (bounds?.left ?? 0),
      top: event.clientY - (bounds?.top ?? 0)
    });
  }

  return {
    addTextNode,
    colorTextNode,
    commitTextNodeResize,
    deleteTextNode,
    editingTextNodeId,
    finishTextNodeDrag,
    handleTextNodePointerDown,
    handleTextNodePointerMove,
    openTextNodeContextMenu,
    saveTextNodeEdit,
    selectedTextNodeId,
    setEditingTextNodeId,
    setSelectedTextNodeId,
    setTextNodeDraft,
    setTextNodeContextMenu,
    setTextNodes,
    startEditingTextNode,
    textNodeContextMenu,
    textNodeDraft,
    textNodes
  };
}

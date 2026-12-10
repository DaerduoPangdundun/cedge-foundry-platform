import { createContext, useContext, useState, type ReactNode } from "react";
import { dockWorkshopSection, workshopDockEdge, type WorkshopDockEdge } from "../model/workshopDockLayout";
import { Icon } from "@blueprintjs/core";
import type { WorkshopDraftPayload, WorkshopLayoutNode, WorkshopSectionLayoutNode } from "#shared/workshop";

export const WorkshopLayoutEditing = createContext<((change: (draft: WorkshopDraftPayload) => WorkshopDraftPayload) => void) | undefined>(undefined);

export function editLayoutNodes(draft: WorkshopDraftPayload, edit: (node: WorkshopLayoutNode) => WorkshopLayoutNode): WorkshopDraftPayload {
  const visit = (node: WorkshopLayoutNode): WorkshopLayoutNode => {
    let next = node;
    if (node.kind === "container") next = { ...node, children: node.children.map(visit) };
    else if (node.kind === "section") next = { ...node, content: visit(node.content) };
    else if (node.kind === "tabs") next = { ...node, tabs: node.tabs.map(tab => ({ ...tab, content: visit(tab.content) })) };
    else if (node.kind === "loop") next = { ...node, content: visit(node.content), ...(node.emptyContent ? { emptyContent: visit(node.emptyContent) } : {}) };
    return edit(next);
  };
  return { ...draft, layout: { ...draft.layout, pages: draft.layout.pages.map(page => ({ ...page, root: visit(page.root) })) } };
}

export function EditableWorkshopSection({ node, children }: { node: WorkshopSectionLayoutNode; children: ReactNode }) {
  const update = useContext(WorkshopLayoutEditing);
  const [dockEdge, setDockEdge] = useState<WorkshopDockEdge | null>(null);
  const width = typeof node.style?.editorWidth === "number" ? node.style.editorWidth : undefined;
  const height = typeof node.style?.editorHeight === "number" ? node.style.editorHeight : undefined;
  return <section className="workshop-page-section preview" style={{
    position: "relative",
    ...(width ? { width, flex: `0 0 ${width}px`, maxWidth: "100%" } : {}),
    ...(height ? { height } : {}),
    ...(update ? { resize: "both", overflow: "auto", minWidth: 200, minHeight: 120 } : {}),
  }} onPointerUp={event => {
    if (!update || event.target !== event.currentTarget) return;
    const element = event.currentTarget;
    // Native resize writes inline pixel dimensions; ordinary content clicks do not.
    const resizedWidth = parseFloat(element.style.width);
    const resizedHeight = parseFloat(element.style.height);
    if (!Number.isFinite(resizedWidth) || !Number.isFinite(resizedHeight)) return;
    if (resizedWidth === width && resizedHeight === height) return;
    update(draft => editLayoutNodes(draft, candidate => candidate.id === node.id && candidate.kind === "section"
      ? { ...candidate, style: { ...candidate.style, editorWidth: Math.max(200, resizedWidth), editorHeight: Math.max(120, resizedHeight) } } : candidate));
  }} onDragOver={event => {
    if (!update || !event.dataTransfer.types.includes("application/x-workshop-section")) return;
    event.preventDefault(); event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    setDockEdge(workshopDockEdge(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height));
  }} onDragLeave={event => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDockEdge(null);
  }} onDragEnd={() => setDockEdge(null)}
    onDrop={event => {
      if (!update) return;
      const source = event.dataTransfer.getData("application/x-workshop-section");
      setDockEdge(null);
      if (!source || source === node.id) return;
      event.preventDefault(); event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      const edge = workshopDockEdge(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
      const containerId = `dock-${crypto.randomUUID()}`;
      update(draft => dockWorkshopSection(draft, source, node.id, edge, containerId));
    }}>
    <header draggable={Boolean(update)} onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData("application/x-workshop-section", node.id); event.dataTransfer.effectAllowed = "move"; }} style={update ? { cursor: "grab" } : undefined}>
      {update ? <Icon icon="drag-handle-vertical" style={{ marginRight: 6 }} /> : null}
      <span className="workshop-section-title-text">{node.title}</span>
    </header>
    <div className="workshop-section-body">{children}</div>
    {update && dockEdge ? <div aria-hidden="true" data-workshop-dock-edge={dockEdge} style={{
      position: "absolute", pointerEvents: "none", zIndex: 20, border: "2px solid #2d72d2", background: "rgba(45,114,210,.14)", borderRadius: 4,
      ...(dockEdge === "top" ? { top: 2, left: 2, right: 2, height: "45%" } : dockEdge === "bottom" ? { bottom: 2, left: 2, right: 2, height: "45%" }
        : dockEdge === "left" ? { top: 2, bottom: 2, left: 2, width: "45%" } : { top: 2, bottom: 2, right: 2, width: "45%" }),
    }} /> : null}
  </section>;
}

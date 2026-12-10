import type { WorkshopDraftPayload, WorkshopLayoutNode } from "#shared/workshop";

export type WorkshopDockEdge = "top" | "bottom" | "left" | "right";
export function workshopDockEdge(x: number, y: number, width: number, height: number): WorkshopDockEdge {
  const horizontal = x / Math.max(1, width), vertical = y / Math.max(1, height);
  return ([ ["left", horizontal], ["right", 1 - horizontal], ["top", vertical], ["bottom", 1 - vertical] ] as [WorkshopDockEdge, number][])
    .reduce((best, candidate) => candidate[1] < best[1] ? candidate : best)[0];
}
function children(node: WorkshopLayoutNode): WorkshopLayoutNode[] {
  if (node.kind === "container") return node.children;
  if (node.kind === "tabs") return node.tabs.map(tab => tab.content);
  if (node.kind === "section") return [node.content];
  if (node.kind === "loop") return [node.content, ...(node.emptyContent ? [node.emptyContent] : [])];
  return [];
}
function find(node: WorkshopLayoutNode, id: string): WorkshopLayoutNode | undefined {
  if (node.id === id) return node;
  for (const child of children(node)) { const found = find(child, id); if (found) return found; }
  return undefined;
}
function mapChildren(node: WorkshopLayoutNode, visit: (node: WorkshopLayoutNode) => WorkshopLayoutNode | null): WorkshopLayoutNode {
  const empty = (id: string): WorkshopLayoutNode => ({ id, kind: "container", direction: "rows", children: [] });
  if (node.kind === "container") return { ...node, children: node.children.flatMap(child => { const next = visit(child); return next ? [next] : []; }) };
  if (node.kind === "section") return { ...node, content: visit(node.content) ?? empty(node.content.id) };
  if (node.kind === "tabs") return { ...node, tabs: node.tabs.map(tab => ({ ...tab, content: visit(tab.content) ?? empty(tab.content.id) })) };
  if (node.kind === "loop") return { ...node, content: visit(node.content) ?? empty(node.content.id), ...(node.emptyContent ? { emptyContent: visit(node.emptyContent) ?? empty(node.emptyContent.id) } : {}) };
  return node;
}
function flexible(node: WorkshopLayoutNode): WorkshopLayoutNode {
  if (node.kind !== "section" || !node.style) return node;
  const { editorWidth: _width, ...style } = node.style;
  return { ...node, style };
}
export function dockWorkshopSection(draft: WorkshopDraftPayload, sourceId: string, targetId: string, edge: WorkshopDockEdge, containerId: string): WorkshopDraftPayload {
  if (sourceId === targetId) return draft;
  const page = draft.layout.pages.find(candidate => find(candidate.root, sourceId) && find(candidate.root, targetId));
  if (!page || draft.layout.pages.some(candidate => find(candidate.root, containerId))) return draft;
  const source = find(page.root, sourceId)!, target = find(page.root, targetId)!;
  if (source.kind !== "section" || target.kind !== "section" || find(source, targetId) || find(target, sourceId)) return draft;
  const remove = (node: WorkshopLayoutNode): WorkshopLayoutNode | null => {
    if (node.id === sourceId) return null;
    const next = mapChildren(node, remove);
    if (next.kind === "container" && !next.children.length) return null;
    if (next.kind === "container" && next.id.startsWith("dock-") && next.children.length === 1
      && !next.visibilityVariableId && !next.scroll) return next.children[0]!;
    return next;
  };
  const insert = (node: WorkshopLayoutNode): WorkshopLayoutNode => {
    if (node.id === targetId) return { id: containerId, kind: "container", direction: edge === "top" || edge === "bottom" ? "rows" : "columns", gap: 12,
      children: edge === "top" || edge === "left" ? [flexible(source), flexible(node)] : [flexible(node), flexible(source)] };
    return mapChildren(node, insert);
  };
  const root = remove(page.root);
  if (!root || !find(root, targetId)) return draft;
  return { ...draft, layout: { ...draft.layout, pages: draft.layout.pages.map(candidate => candidate.id === page.id ? { ...candidate, root: insert(root) } : candidate) } };
}

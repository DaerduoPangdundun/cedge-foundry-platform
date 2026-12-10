import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FoundryCodeTreeItem } from "../../../../shared/types";
import type { CodeExplorerProps } from "./types";

export function codeTreeItems(item: FoundryCodeTreeItem | null): FoundryCodeTreeItem[] {
  return item ? [item, ...(item.children ?? []).flatMap(codeTreeItems)] : [];
}
export function codeTreeParent(path: string) { return path.split("/").slice(0, -1).join("/"); }

export function useCodeExplorerTree(props: CodeExplorerProps, contextMenu: (item: FoundryCodeTreeItem, anchor: HTMLElement, x: number, y: number) => void) {
  const root = useRef<HTMLDivElement>(null);
  const [selectedPath, setSelectedPath] = useState(props.activePath ?? "");
  const [expandedPaths, setExpandedPaths] = useState(new Set([""]));
  const items = codeTreeItems(props.tree);
  const selected = items.find(item => item.path === selectedPath);
  useEffect(() => {
    setSelectedPath(props.activePath ?? "");
    setExpandedPaths(old => {
      const next = new Set(old); next.add("");
      let parent = codeTreeParent(props.activePath ?? "");
      while (parent) { next.add(parent); parent = codeTreeParent(parent); }
      return next;
    });
  }, [props.activePath]);
  useEffect(() => { if (!items.some(item => item.path === selectedPath)) setSelectedPath(props.activePath ?? ""); }, [props.tree, selectedPath]);
  function expand(item: FoundryCodeTreeItem, value: boolean) {
    setExpandedPaths(old => { const next = new Set(old); if (value) next.add(item.path); else next.delete(item.path); return next; });
    if (value && item.children === undefined && !props.loadingTreePaths.has(item.path)) void props.onLoadDirectory(item);
  }
  function activate(item: FoundryCodeTreeItem) {
    setSelectedPath(item.path);
    if (item.kind === "file") props.onOpenFile(item.path);
    else expand(item, !expandedPaths.has(item.path));
  }
  function keyDown(event: KeyboardEvent<HTMLButtonElement>, item: FoundryCodeTreeItem) {
    const rows = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]') ?? [])];
    const index = rows.indexOf(event.currentTarget);
    const focus = (path: string) => rows.find(row => row.dataset.codePath === path)?.focus();
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
      rows[next]?.focus();
    } else if (event.key === "ArrowRight" && item.kind === "directory") {
      event.preventDefault();
      if (!expandedPaths.has(item.path)) expand(item, true); else if (item.children?.[0]) focus(item.children[0].path);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (item.kind === "directory" && expandedPaths.has(item.path)) expand(item, false); else focus(codeTreeParent(item.path));
    } else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(item); }
    else if (event.key === "F2" && item.path) {
      event.preventDefault(); (item.kind === "directory" ? props.onRenameDirectory : props.onRenameFile)?.(item.path);
    } else if (event.key === "Delete" && item.path) {
      event.preventDefault(); (item.kind === "directory" ? props.onDeleteDirectory : props.onDeleteFile)?.(item.path);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); contextMenu(item, event.currentTarget, rect.left + 20, rect.bottom);
    }
  }
  return { root, selectedPath, selectedBasePath: selected?.kind === "directory" ? selected.path : codeTreeParent(selectedPath),
    expandedPaths, activate, keyDown, select: setSelectedPath, collapseAll: () => { setExpandedPaths(new Set([""])); setSelectedPath(""); } };
}

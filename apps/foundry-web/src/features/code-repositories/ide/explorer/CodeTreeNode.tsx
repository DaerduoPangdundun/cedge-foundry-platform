import { Icon, Spinner } from "@blueprintjs/core";
import { codeNodeIcon, formatBytes } from "../../domain/codeUtils";
import type { CodeTreeNodeProps } from "./types";

export function CodeTreeNode(props: CodeTreeNodeProps) {
  const { item, level = 0, activePath, selectedPath, expandedPaths, loadingPaths, onActivate, onContextMenu, onKeyDown } = props;
  const directory = item.kind === "directory", expanded = directory && expandedPaths.has(item.path);
  return <div className="code-tree-node" role="none">
    <button type="button" role="treeitem" aria-level={level + 1} aria-selected={selectedPath === item.path}
      aria-expanded={directory ? expanded : undefined} tabIndex={selectedPath === item.path ? 0 : -1}
      data-code-path={item.path} title={item.path || item.name}
      className={"code-tree-row" + (activePath === item.path ? " active" : "") + (selectedPath === item.path ? " selected" : "")}
      style={{ paddingLeft: 8 + level * 14 }}
      onClick={() => onActivate(item)} onFocus={() => props.onSelect(item.path)}
      onContextMenu={event => { event.preventDefault(); onContextMenu(item, event.currentTarget, event.clientX, event.clientY); }}
      onKeyDown={event => onKeyDown(event, item)}>
      <span className="code-tree-expander">{loadingPaths.has(item.path) ? <Spinner size={10} />
        : directory ? <Icon icon={expanded ? "chevron-down" : "chevron-right"} /> : null}</span>
      <Icon icon={codeNodeIcon(item, expanded) as never} />
      <span className="code-tree-label">{item.name}</span>
      <small>{directory ? "" : formatBytes(item.size)}</small>
    </button>
    {expanded ? <div role="group">{item.children?.map(child => <CodeTreeNode {...props} key={child.path || child.name} item={child} level={level + 1} />)}</div> : null}
  </div>;
}
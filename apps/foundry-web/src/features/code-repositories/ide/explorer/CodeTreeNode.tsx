import { Icon, Spinner } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { codeNodeIcon, formatBytes } from "../../domain/codeUtils";
import type { CodeTreeNodeProps } from "./types";

export function CodeTreeNode({
  item,
  activePath,
  level = 0,
  loadingPaths,
  onCreateFileAt,
  onCreateFolderAt,
  onDeleteFile,
  onLoadDirectory,
  onOpen,
  onRenameFile
}: CodeTreeNodeProps) {
  const i18n = useI18n();
  const isDirectory = item.kind === "directory";
  const canExpand = isDirectory && (item.children === undefined || item.children.length > 0);
  const loading = loadingPaths.has(item.path);
  const [expanded, setExpanded] = useState(level === 0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  async function handleClick() {
    if (item.kind === "file") {
      onOpen(item);
      return;
    }
    const nextExpanded = !expanded;
    setExpanded(nextExpanded);
    if (nextExpanded && item.children === undefined) {
      await onLoadDirectory(item);
    }
  }

  return (
    <div className="code-tree-node">
      <button
        className={activePath === item.path ? "code-tree-row active" : "code-tree-row"}
        onClick={() => void handleClick()}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
        style={{ paddingLeft: 8 + level * 14 }}
        type="button"
      >
        <span className="code-tree-expander">
          {loading ? <Spinner size={10} /> : canExpand ? <Icon icon={expanded ? "chevron-down" : "chevron-right"} /> : null}
        </span>
        <Icon icon={codeNodeIcon(item, expanded) as never} />
        <span className="code-tree-label">{item.name}</span>
        <small>{item.kind === "file" ? formatBytes(item.size) : ""}</small>
      </button>
      {menu ? (
        <div className="code-tree-context-menu" style={{ left: menu.x, top: menu.y }}>
          {item.kind === "file" ? (
            <button onClick={() => { setMenu(null); onOpen(item); }} type="button">
              <Icon icon="document-open" /> {i18n.t("code.explorer.open")}
            </button>
          ) : null}
          <button onClick={() => { setMenu(null); onCreateFileAt(item.kind === "directory" ? item.path : item.path.split("/").slice(0, -1).join("/")); }} type="button">
            <Icon icon="document" /> {i18n.t("code.explorer.newFile")}
          </button>
          <button onClick={() => { setMenu(null); onCreateFolderAt(item.kind === "directory" ? item.path : item.path.split("/").slice(0, -1).join("/")); }} type="button">
            <Icon icon="folder-close" /> {i18n.t("code.explorer.newFolder")}
          </button>
          {item.kind === "file" ? (
            <>
              <button onClick={() => { setMenu(null); onRenameFile(item.path); }} type="button">
                <Icon icon="edit" /> {i18n.t("code.explorer.rename")}
              </button>
              <button className="danger" onClick={() => { setMenu(null); onDeleteFile(item.path); }} type="button">
                <Icon icon="trash" /> {i18n.t("code.explorer.delete")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {expanded ? item.children?.map((child) => (
        <CodeTreeNode
          activePath={activePath}
          item={child}
          key={child.path || child.name}
          level={level + 1}
          loadingPaths={loadingPaths}
          onCreateFileAt={onCreateFileAt}
          onCreateFolderAt={onCreateFolderAt}
          onDeleteFile={onDeleteFile}
          onLoadDirectory={onLoadDirectory}
          onOpen={onOpen}
          onRenameFile={onRenameFile}
        />
      )) : null}
    </div>
  );
}

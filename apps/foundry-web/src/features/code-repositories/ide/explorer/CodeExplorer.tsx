import { Button, FileInput, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useRef, useState } from "react";
import { EmptyState } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import { codeNodeIcon, formatBytes } from "../../domain/codeUtils";
import { CodeTreeNode } from "./CodeTreeNode";
import { CodeExplorerMenu, type ExplorerMenuAction } from "./CodeExplorerMenu";
import { codeTreeParent, useCodeExplorerTree } from "./useCodeExplorerTree";
import type { FoundryCodeTreeItem } from "../../../../shared/types";
import type { CodeExplorerProps } from "./types";
import "../../../../styles/vendor/blueprint-file-input.scss";

export function CodeExplorer(props: CodeExplorerProps) {
const {
  allowFolders = true,
  acceptedFileTypes = ".c,.cc,.cpp,.cs,.css,.go,.h,.hpp,.html,.java,.js,.json,.jsx,.md,.mjs,.py,.rs,.sql,.toml,.ts,.tsx,.txt,.xml,.yaml,.yml,text/*,application/json",
  newFilePlaceholder = "transforms/pipeline/new_transform.py",
  activePath,
  creatingFile,
  fileSearchQuery,
  fileSearchResults,
  fileSearchTruncated,
  loadingTreePaths,
  newFilePath,
  searchingFiles,
  showCreateFile,
  tree,
  onCreateFile,
  onCreateFolder,
  onDeleteFile,
  onDeleteDirectory,
  onLoadDirectory,
  onNewFilePathChange,
  onOpenFile,
  onRenameFile,
  onRenameDirectory,
  onSearchQueryChange,
  onToggleCreateFile,
  onUploadFile
} = props;
  const i18n = useI18n();
  const [createMode, setCreateMode] = useState<"file" | "folder">("file");
  const [menu, setMenu] = useState<{ anchor: HTMLElement; x: number; y: number; item?: FoundryCodeTreeItem } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const treeState = useCodeExplorerTree(props, (item, anchor, x, y) => { setMenu({ item, anchor, x, y }); });
  const uploadInputRef = useRef<HTMLInputElement>(null);

  function prepareCreate(mode: "file" | "folder", basePath = "") {
    setCreateMode(mode);
    closeMenu();
    const prefix = basePath ? `${basePath.replace(/\/$/, "")}/` : "";
    onNewFilePathChange(mode === "folder" ? `${prefix}new_folder` : prefix);
    if (!showCreateFile) onToggleCreateFile();
  }
  const actions: ExplorerMenuAction[] = [];
  if (menu?.item?.kind === "file") actions.push({ id: "open", label: i18n.t("code.explorer.open"), icon: "document-open", run: () => onOpenFile(menu.item!.path) });
  const basePath = menu?.item ? menu.item.kind === "directory" ? menu.item.path : codeTreeParent(menu.item.path) : treeState.selectedBasePath;
  actions.push({ id: "new-file", label: i18n.t("code.explorer.newFile"), icon: "document", run: () => prepareCreate("file", basePath) });
  if (allowFolders) actions.push({ id: "new-folder", label: i18n.t("code.explorer.newFolder"), icon: "folder-close", run: () => prepareCreate("folder", basePath) });
  if (menu?.item?.path) {
    const item = menu.item;
    const rename = item.kind === "directory" ? onRenameDirectory : onRenameFile;
    const remove = item.kind === "directory" ? onDeleteDirectory : onDeleteFile;
    if (rename) {
      actions.push({ id: "rename", label: i18n.t("code.explorer.rename"), icon: "edit", run: () => rename(item.path) });
      actions.push({ id: "move", label: i18n.t("code.explorer.move"), icon: "folder-open", run: () => rename(item.path) });
    }
    actions.push({ id: "copy-path", label: i18n.t("code.explorer.copyRelativePath"), icon: "clipboard", run: () => { void navigator.clipboard?.writeText(item.path).catch(() => undefined); } });
    if (remove) actions.push({ id: "delete", label: i18n.t("code.explorer.delete"), icon: "trash", danger: true, run: () => remove(item.path) });
  } else if (!menu?.item) actions.push({ id: "upload", label: i18n.t("code.explorer.upload"), icon: "upload", run: () => uploadInputRef.current?.click() });

  return (
    <aside className="code-explorer">
      <div className="code-explorer-title">
        <h2>{i18n.t("code.explorer.files")}</h2>
        <div className="code-explorer-actions">
          <Button minimal small icon="collapse-all" title={i18n.t("code.explorer.collapseAll")} aria-label={i18n.t("code.explorer.collapseAll")} onClick={treeState.collapseAll} />
          <Button
            disabled={creatingFile}
            small
            icon="document"
            rightIcon={menu && !menu.item ? "chevron-up" : "caret-down"}
            onClick={event => { if (menu && !menu.item) closeMenu(); else { const anchor = event.currentTarget; const rect = anchor.getBoundingClientRect(); setMenu({ anchor, x: rect.left, y: rect.bottom + 2 }); } }}
          >
            {i18n.t("code.explorer.add")}
          </Button>
          <FileInput
            disabled={creatingFile}
            hidden
            style={{ display: "none" }}
            inputProps={{
              accept: acceptedFileTypes,
              ref: uploadInputRef,
            }}
            onInputChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) onUploadFile(file);
            }}
          />
        </div>
      </div>
      {showCreateFile ? (
        <div className="code-create-file-panel">
          <input
            aria-label={createMode === "folder" ? i18n.t("code.explorer.newFolderPath") : i18n.t("code.explorer.newFilePath")}
            placeholder={createMode === "folder" ? "components/new_folder" : newFilePlaceholder}
            disabled={creatingFile}
            type="text"
            value={newFilePath}
            onChange={(event) => onNewFilePathChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                if (createMode === "folder") onCreateFolder();
                else onCreateFile();
              } else if (event.key === "Escape") onToggleCreateFile();
            }}
          />
          <Button
            disabled={creatingFile || !newFilePath.trim()}
            icon="plus"
            loading={creatingFile}
            small
            onClick={createMode === "folder" ? onCreateFolder : onCreateFile}
          >
            {i18n.t(createMode === "folder" ? "code.explorer.createFolder" : "code.explorer.createFile")}
          </Button>
        </div>
      ) : null}
      <label className="code-file-search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("code.explorer.searchFileNames")}
          placeholder={i18n.t("code.explorer.searchFileNamesPlaceholder")}
          type="search"
          value={fileSearchQuery}
          onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
        />
        {searchingFiles ? <Spinner size={12} /> : null}
      </label>
      {fileSearchQuery.trim().length >= 2 ? (
        <div className="code-search-results">
          {fileSearchResults.map((file) => (
            <button key={file.path} onClick={() => onOpenFile(file.path)} type="button">
              <Icon icon={codeNodeIcon(file) as never} />
              <span>{file.path}</span>
              <small>{formatBytes(file.size)}</small>
            </button>
          ))}
          {!searchingFiles && !fileSearchResults.length ? <small>{i18n.t("code.explorer.noFileMatches")}</small> : null}
          {fileSearchTruncated ? <Tag minimal intent="warning">{i18n.t("code.explorer.moreResultsNotShown")}</Tag> : null}
        </div>
      ) : null}
      <div className="code-tree" role="tree" aria-label={i18n.t("code.explorer.files")} ref={treeState.root}>
        {tree ? (
          <CodeTreeNode
            activePath={activePath}
            item={tree}
            loadingPaths={loadingTreePaths}
            selectedPath={treeState.selectedPath} expandedPaths={treeState.expandedPaths}
            onActivate={treeState.activate} onSelect={treeState.select} onKeyDown={treeState.keyDown}
            onContextMenu={(item, anchor, x, y) => { treeState.select(item.path); setMenu({ item, anchor, x, y }); }}
          />
        ) : (
          <EmptyState title={i18n.t("code.noFiles")} description={i18n.t("code.noFilesDescription")} />
        )}
      </div>
      {menu ? <CodeExplorerMenu {...menu} actions={actions} onClose={closeMenu} className={menu.item ? "code-tree-context-menu" : "code-explorer-add-menu"} /> : null}
    </aside>
  );
}

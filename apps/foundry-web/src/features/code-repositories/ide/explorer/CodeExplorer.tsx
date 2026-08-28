import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { EmptyState } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import { codeNodeIcon, formatBytes } from "../../domain/codeUtils";
import { CodeTreeNode } from "./CodeTreeNode";
import type { CodeExplorerProps } from "./types";

export function CodeExplorer({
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
  onLoadDirectory,
  onNewFilePathChange,
  onOpenFile,
  onRenameFile,
  onSearchQueryChange,
  onToggleCreateFile
}: CodeExplorerProps) {
  const i18n = useI18n();
  const [createMode, setCreateMode] = useState<"file" | "folder">("file");
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  function prepareCreate(mode: "file" | "folder", basePath = "") {
    setCreateMode(mode);
    setAddMenuOpen(false);
    const prefix = basePath ? `${basePath.replace(/\/$/, "")}/` : "";
    onNewFilePathChange(mode === "folder" ? `${prefix}new_folder` : prefix);
    if (!showCreateFile) onToggleCreateFile();
  }

  return (
    <aside className="code-explorer">
      <div className="code-explorer-title">
        <h2>{i18n.t("code.explorer.files")}</h2>
        <div className="code-explorer-actions">
          <Button minimal small icon="cog" />
          <Button
            small
            icon="document"
            rightIcon={addMenuOpen ? "chevron-up" : "caret-down"}
            onClick={() => setAddMenuOpen((value) => !value)}
          >
            {i18n.t("code.explorer.add")}
          </Button>
          {addMenuOpen ? (
            <div className="code-explorer-add-menu">
              <button onClick={() => prepareCreate("file")} type="button"><Icon icon="document" /> {i18n.t("code.explorer.newFile")}</button>
              <button onClick={() => prepareCreate("folder")} type="button"><Icon icon="folder-close" /> {i18n.t("code.explorer.newFolder")}</button>
              <button disabled type="button"><Icon icon="upload" /> {i18n.t("code.explorer.upload")}</button>
            </div>
          ) : null}
        </div>
      </div>
      {showCreateFile ? (
        <div className="code-create-file-panel">
          <input
            aria-label={createMode === "folder" ? i18n.t("code.explorer.newFolderPath") : i18n.t("code.explorer.newFilePath")}
            placeholder={createMode === "folder" ? "transforms/pipeline/new_folder" : "transforms/pipeline/new_transform.py"}
            type="text"
            value={newFilePath}
            onChange={(event) => onNewFilePathChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                if (createMode === "folder") onCreateFolder();
                else onCreateFile();
              }
            }}
          />
          <Button
            disabled={!newFilePath.trim()}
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
      <div className="code-tree">
        {tree ? (
          <CodeTreeNode
            activePath={activePath}
            item={tree}
            loadingPaths={loadingTreePaths}
            onCreateFileAt={(basePath) => prepareCreate("file", basePath)}
            onCreateFolderAt={(basePath) => prepareCreate("folder", basePath)}
            onDeleteFile={onDeleteFile}
            onLoadDirectory={onLoadDirectory}
            onOpen={(item) => onOpenFile(item.path)}
            onRenameFile={onRenameFile}
          />
        ) : (
          <EmptyState title={i18n.t("code.noFiles")} description={i18n.t("code.noFilesDescription")} />
        )}
      </div>
    </aside>
  );
}

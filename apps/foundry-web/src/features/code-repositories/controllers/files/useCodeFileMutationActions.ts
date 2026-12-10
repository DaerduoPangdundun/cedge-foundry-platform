import { useState } from "react";
import {
  deleteCodeFile,
  deleteCodeDirectory,
  discardCodeFile,
  loadCodeFileWorkspaceState,
  renameCodeFile,
  renameCodeDirectory
} from "../../clients/codeFileClient";
import type { UseCodeFileMutationActionsOptions } from "./codeFileActionTypes";

export function useCodeFileMutationActions({
  activeFile,
  clearFileSearchResults,
  closeFileOperationDialogs,
  deleteDialogPath,
  editorDirty,
  fileBuffers,
  openFile,
  openTabs,
  projectContext,
  refreshChecksAndChanges,
  renameDialogPath,
  renameDialogValue,
  repoId,
  setActiveFile,
  setChanges,
  setDiffPath,
  setEditorContent,
  setFileBuffers,
  setFileSearchQuery,
  setLineage,
  setLoadingTreePaths,
  setNotice,
  setOpenTabs,
  setOriginalContent,
  setTree,
  onSelect
}: UseCodeFileMutationActionsOptions) {
  const [deletingFile, setDeletingFile] = useState(false);
  const [discardingFile, setDiscardingFile] = useState(false);
  const [renamingFile, setRenamingFile] = useState(false);
  const includesPath = (path: string, source: string, directory: boolean) => path === source || (directory && path.startsWith(source + "/"));
  function hasUnsavedChanges(source: string, directory: boolean) {
    return Boolean(activeFile && includesPath(activeFile.path, source, directory) && editorDirty)
      || Object.entries(fileBuffers).some(([path, buffer]) => includesPath(path, source, directory) && buffer.content !== buffer.originalContent);
  }

  async function handleDiscardActiveFile(): Promise<boolean> {
    if (!repoId || !activeFile) return false;
    const path = activeFile.path;
    setDiscardingFile(true);
    setNotice(null);
    try {
      const result = await discardCodeFile(repoId, { projectContext }, path);
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      setChanges(result.changes);
      await refreshChecksAndChanges(repoId);

      if (result.file) {
        setActiveFile(result.file);
        setEditorContent(result.file.content);
        setOriginalContent(result.file.content);
        setFileBuffers((current) => ({
          ...current,
          [result.file!.path]: {
            file: result.file!,
            content: result.file!.content,
            originalContent: result.file!.content
          }
        }));
        setOpenTabs((current) => current.includes(result.file!.path) ? current : [...current, result.file!.path].slice(-8));
        onSelect({ type: "foundryCodeFile", id: result.file.path, payload: result.file });
      } else {
        const nextTabs = openTabs.filter((item) => item !== path);
        setOpenTabs(nextTabs);
        setFileBuffers((current) => {
          const next = { ...current };
          delete next[path];
          return next;
        });
        const nextPath = nextTabs[nextTabs.length - 1];
        if (nextPath) {
          await openFile(nextPath);
        } else {
          setActiveFile(null);
          setEditorContent("");
          setOriginalContent("");
          onSelect(null);
        }
      }
      setNotice(result.deleted ? `Discarded and removed ${path}.` : `Discarded changes in ${path}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to discard file changes.");
      return false;
    } finally {
      setDiscardingFile(false);
    }
  }

  async function handleRenameActiveFile(): Promise<boolean> {
    if (!repoId || !renameDialogPath) return false;
    const directory = renameDialogPath.endsWith("/"), sourcePath = renameDialogPath.replace(/\/$/, "");
    if (hasUnsavedChanges(sourcePath, directory)) {
      setNotice("Save or discard unsaved edits before renaming this file.");
      return false;
    }
    const nextPath = renameDialogValue.trim().replace(/\\/g, "/");
    if (!nextPath || nextPath === sourcePath) return false;

    setRenamingFile(true);
    setNotice(null);
    try {
      const result = await (directory ? renameCodeDirectory : renameCodeFile)(repoId, { projectContext }, {
        path: sourcePath,
        newPath: nextPath
      });
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      setChanges(result.changes);
      const remap = (path: string) => includesPath(path, sourcePath, directory) ? nextPath + path.slice(sourcePath.length) : path;
      if (activeFile && includesPath(activeFile.path, sourcePath, directory)) {
        const nextFile = "file" in result ? result.file : { ...activeFile, path: remap(activeFile.path), modifiedAt: result.changedAt };
        setActiveFile(nextFile); setEditorContent(nextFile.content); setOriginalContent(nextFile.content);
        onSelect({ type: "foundryCodeFile", id: nextFile.path, payload: nextFile });
      }
      setOpenTabs((current) => current.map(remap));
      setFileBuffers((current) => {
        return Object.fromEntries(Object.entries(current).map(([path, buffer]) => [remap(path), {
          ...buffer, file: { ...buffer.file, path: remap(path), ...(includesPath(path, sourcePath, directory) ? { modifiedAt: "file" in result ? result.renamedAt : result.changedAt } : {}) }
        }]));
      });
      setDiffPath((current) => current ? remap(current) : current);
      setFileSearchQuery("");
      clearFileSearchResults();
      await refreshChecksAndChanges(repoId);
      closeFileOperationDialogs();
      setNotice(`Renamed ${sourcePath} to ${nextPath}.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to rename file.");
      return false;
    } finally {
      setRenamingFile(false);
    }
  }

  async function handleDeleteActiveFile(): Promise<boolean> {
    if (!repoId || !deleteDialogPath) return false;
    const directory = deleteDialogPath.endsWith("/"), sourcePath = deleteDialogPath.replace(/\/$/, "");
    if (hasUnsavedChanges(sourcePath, directory)) {
      setNotice("Save or discard unsaved edits before deleting this file.");
      return false;
    }

    setDeletingFile(true);
    setNotice(null);
    try {
      const result = await (directory ? deleteCodeDirectory : deleteCodeFile)(repoId, { projectContext }, sourcePath);
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      setChanges(result.changes);
      setDiffPath((current) => current && includesPath(current, sourcePath, directory) ? null : current);
      setFileSearchQuery("");
      clearFileSearchResults();

      const nextTabs = openTabs.filter((path) => !includesPath(path, sourcePath, directory));
      setOpenTabs(nextTabs);
      setFileBuffers((current) => {
        const next = { ...current };
        for (const path of Object.keys(next)) if (includesPath(path, sourcePath, directory)) delete next[path];
        return next;
      });
      const nextPath = nextTabs[nextTabs.length - 1];
      if (activeFile && !includesPath(activeFile.path, sourcePath, directory)) {
        // Preserve the unrelated editor and its unsaved buffer.
      } else if (nextPath) {
        await openFile(nextPath);
      } else {
        setActiveFile(null);
        setEditorContent("");
        setOriginalContent("");
        onSelect(null);
      }
      await refreshChecksAndChanges(repoId);
      closeFileOperationDialogs();
      setNotice(`Deleted ${sourcePath}. Commit the change to publish it.`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to delete file.");
      return false;
    } finally {
      setDeletingFile(false);
    }
  }

  return {
    deletingFile,
    discardingFile,
    handleDeleteActiveFile,
    handleDiscardActiveFile,
    handleRenameActiveFile,
    renamingFile
  };
}

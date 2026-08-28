import { useState } from "react";
import {
  deleteCodeFile,
  discardCodeFile,
  loadCodeFileWorkspaceState,
  renameCodeFile
} from "../../clients/codeFileClient";
import type { UseCodeFileMutationActionsOptions } from "./codeFileActionTypes";

export function useCodeFileMutationActions({
  activeFile,
  clearFileSearchResults,
  closeFileOperationDialogs,
  defaultPortfolio,
  deleteDialogPath,
  editorDirty,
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

  async function handleDiscardActiveFile(): Promise<boolean> {
    if (!repoId || !activeFile) return false;
    const path = activeFile.path;
    setDiscardingFile(true);
    setNotice(null);
    try {
      const result = await discardCodeFile(repoId, { defaultPortfolio, projectContext }, path);
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { defaultPortfolio, projectContext });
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
    if (editorDirty) {
      setNotice("Save or discard unsaved edits before renaming this file.");
      return false;
    }
    const sourcePath = renameDialogPath;
    const nextPath = renameDialogValue.trim().replace(/\\/g, "/");
    if (!nextPath || nextPath === sourcePath) return false;

    setRenamingFile(true);
    setNotice(null);
    try {
      const result = await renameCodeFile(repoId, { defaultPortfolio, projectContext }, {
        path: sourcePath,
        newPath: nextPath
      });
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { defaultPortfolio, projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      setChanges(result.changes);
      setActiveFile(result.file);
      setEditorContent(result.file.content);
      setOriginalContent(result.file.content);
      setOpenTabs((current) => current.map((path) => path === sourcePath ? result.file.path : path));
      setFileBuffers((current) => {
        const next = { ...current };
        delete next[sourcePath];
        next[result.file.path] = {
          file: result.file,
          content: result.file.content,
          originalContent: result.file.content
        };
        return next;
      });
      setDiffPath((current) => current === sourcePath ? result.file.path : current);
      setFileSearchQuery("");
      clearFileSearchResults();
      await refreshChecksAndChanges(repoId);
      onSelect({ type: "foundryCodeFile", id: result.file.path, payload: result.file });
      closeFileOperationDialogs();
      setNotice(`Renamed ${sourcePath} to ${result.file.path}.`);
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
    if (editorDirty) {
      setNotice("Save or discard unsaved edits before deleting this file.");
      return false;
    }
    const sourcePath = deleteDialogPath;

    setDeletingFile(true);
    setNotice(null);
    try {
      const result = await deleteCodeFile(repoId, { defaultPortfolio, projectContext }, sourcePath);
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { defaultPortfolio, projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      setChanges(result.changes);
      setDiffPath((current) => current === sourcePath ? null : current);
      setFileSearchQuery("");
      clearFileSearchResults();

      const nextTabs = openTabs.filter((path) => path !== sourcePath);
      setOpenTabs(nextTabs);
      setFileBuffers((current) => {
        const next = { ...current };
        delete next[sourcePath];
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

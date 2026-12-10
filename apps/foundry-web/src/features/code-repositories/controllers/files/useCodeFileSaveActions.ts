import { useState } from "react";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import {
  loadCodeFileWorkspaceState,
  saveCodeFile
} from "../../clients/codeFileClient";
import type { UseCodeFileSaveActionsOptions } from "./codeFileActionTypes";

export function useCodeFileSaveActions({
  activeFile,
  editorContent,
  fileBuffers,
  i18n,
  originalContent,
  projectContext,
  refreshChecksAndChanges,
  repoId,
  setActiveFile,
  setEditorContent,
  setFileBuffers,
  setLineage,
  setLoadingTreePaths,
  setNotice,
  setOriginalContent,
  setTree,
  onSelect
}: UseCodeFileSaveActionsOptions) {
  const [saving, setSaving] = useState(false);

  async function handleSaveFile(): Promise<boolean> {
    if (!repoId || !activeFile) return false;
    setSaving(true);
    setNotice(null);
    try {
      const result = await saveCodeFile(repoId, { projectContext }, {
        path: activeFile.path,
        content: editorContent,
        expectedModifiedAt: activeFile.modifiedAt
      });
      setActiveFile(result.file);
      setEditorContent(result.file.content);
      setOriginalContent(result.file.content);
      setFileBuffers((current) => ({
        ...current,
        [result.file.path]: {
          file: result.file,
          content: result.file.content,
          originalContent: result.file.content
        }
      }));
      setNotice(i18n.t("code.saved", { path: result.file.path }));
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      await refreshChecksAndChanges(repoId);
      onSelect({ type: "foundryCodeFile", id: result.file.path, payload: result.file });
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.saveFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveDirtyOpenFiles(): Promise<boolean> {
    if (!repoId) return false;
    const buffers: Record<string, OpenFileBuffer> = { ...fileBuffers };
    if (activeFile) {
      buffers[activeFile.path] = {
        file: activeFile,
        content: editorContent,
        originalContent
      };
    }
    const dirtyBuffers = Object.values(buffers).filter((buffer) => buffer.content !== buffer.originalContent);
    if (!dirtyBuffers.length) return true;

    setSaving(true);
    setNotice(null);
    try {
      const savedFiles = await Promise.all(dirtyBuffers.map((buffer) => (
        saveCodeFile(repoId, { projectContext }, {
          path: buffer.file.path,
          content: buffer.content,
          expectedModifiedAt: buffer.file.modifiedAt
        })
      )));
      const nextBuffers = { ...buffers };
      for (const result of savedFiles) {
        nextBuffers[result.file.path] = {
          file: result.file,
          content: result.file.content,
          originalContent: result.file.content
        };
      }
      setFileBuffers(nextBuffers);
      if (activeFile) {
        const savedActive = nextBuffers[activeFile.path];
        if (savedActive) {
          setActiveFile(savedActive.file);
          setEditorContent(savedActive.content);
          setOriginalContent(savedActive.originalContent);
          onSelect({ type: "foundryCodeFile", id: savedActive.file.path, payload: savedActive.file });
        }
      }
      const workspaceState = await loadCodeFileWorkspaceState(repoId, { projectContext });
      setTree(workspaceState.tree);
      setLoadingTreePaths(new Set());
      setLineage(workspaceState.lineage);
      await refreshChecksAndChanges(repoId);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("code.saveFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    handleSaveFile,
    saveDirtyOpenFiles,
    saving
  };
}

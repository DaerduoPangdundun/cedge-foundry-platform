import { useState } from "react";
import type {
  FileExplorerRecord,
  FoundryCodeFile,
  FoundryCodeProjectContext,
  Selection
} from "../../../../shared/types";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import { loadCodeFile } from "../../clients/codeFileClient";

type UseCodeEditorFileStateOptions = {
  defaultPortfolio: string;
  getCurrentRepoId: () => string;
  projectContext: FileExplorerRecord | null;
  onSelect: (selection: Selection) => void;
};

export function useCodeEditorFileState({ defaultPortfolio, getCurrentRepoId, projectContext, onSelect }: UseCodeEditorFileStateOptions) {
  const [activeFile, setActiveFile] = useState<FoundryCodeFile | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [fileBuffers, setFileBuffers] = useState<Record<string, OpenFileBuffer>>({});
  const [editorContent, setEditorContent] = useState("");
  const [originalContent, setOriginalContent] = useState("");

  function resetOpenFiles() {
    setActiveFile(null);
    setOpenTabs([]);
    setFileBuffers({});
    setEditorContent("");
    setOriginalContent("");
  }

  function keepTabOpen(path: string) {
    setOpenTabs((current) => current.includes(path) ? current : [...current, path].slice(-8));
  }

  function handleEditorChange(nextValue: string) {
    setEditorContent(nextValue);
    if (activeFile) {
      setFileBuffers((current) => ({
        ...current,
        [activeFile.path]: {
          file: activeFile,
          content: nextValue,
          originalContent
        }
      }));
    }
  }

  async function openFile(
    path: string,
    targetRepoId = getCurrentRepoId(),
    projectContextOverride?: FoundryCodeProjectContext
  ) {
    if (!targetRepoId) return;
    const currentRepoId = getCurrentRepoId();
    const cached = targetRepoId === currentRepoId ? fileBuffers[path] : undefined;
    keepTabOpen(path);
    if (cached) {
      setActiveFile(cached.file);
      setEditorContent(cached.content);
      setOriginalContent(cached.originalContent);
      onSelect({ type: "foundryCodeFile", id: cached.file.path, payload: cached.file });
      return;
    }
    const result = await loadCodeFile(
      targetRepoId,
      { defaultPortfolio, projectContext: projectContextOverride ?? projectContext },
      path
    );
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
    onSelect({ type: "foundryCodeFile", id: result.file.path, payload: result.file });
  }

  async function closeFileTab(path: string) {
    const nextTabs = openTabs.filter((item) => item !== path);
    setOpenTabs(nextTabs);
    setFileBuffers((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });
    if (activeFile?.path !== path) return;
    const nextPath = nextTabs[nextTabs.length - 1];
    if (nextPath) {
      await openFile(nextPath);
      return;
    }
    setActiveFile(null);
    setEditorContent("");
    setOriginalContent("");
    onSelect(null);
  }

  return {
    activeFile,
    closeFileTab,
    editorContent,
    fileBuffers,
    handleEditorChange,
    openFile,
    openTabs,
    originalContent,
    resetOpenFiles,
    setActiveFile,
    setEditorContent,
    setFileBuffers,
    setOpenTabs,
    setOriginalContent
  };
}

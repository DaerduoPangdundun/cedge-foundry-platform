import { useEffect, type Dispatch, type SetStateAction } from "react";
import type {
  FoundryCodeFile,
  FoundryCodeRepo,
  FoundryCodeRepositoryTemplate,
  Selection
} from "../../../../shared/types";
import type {
  CodeHomeCardId,
  CodeHomeView,
  codeHomeCardIdFromSelection,
  codeRepositoryOpenIntentFromSelection
} from "../../home/domain/codeHomeModel";
import type { CodeMode, OpenFileBuffer } from "../../domain/codeTypes";
import { toVsCodeUri } from "../../domain/codeUtils";

type CodeHomeSelectionHelpers = {
  codeHomeCardIdFromSelection: typeof codeHomeCardIdFromSelection;
  codeRepositoryOpenIntentFromSelection: typeof codeRepositoryOpenIntentFromSelection;
};

type UseCodeRepositoryNavigationOptions = CodeHomeSelectionHelpers & {
  activeFile: FoundryCodeFile | null;
  clearFileSearchResults: () => void;
  handledCreateIntentId: string | null;
  handledRepositoryIntentId: string | null;
  loadRepo: (repoId: string) => Promise<boolean>;
  openFile: (path: string, targetRepoId?: string) => Promise<void>;
  repo: FoundryCodeRepo | null;
  repoId: string;
  repositoryTemplates: FoundryCodeRepositoryTemplate[];
  selection: Selection;
  setActiveFile: Dispatch<SetStateAction<FoundryCodeFile | null>>;
  setBranchComparison: (value: null) => void;
  setDeveloperHomeOpen: Dispatch<SetStateAction<boolean>>;
  setDeveloperHomeView: Dispatch<SetStateAction<CodeHomeView>>;
  setEditorContent: Dispatch<SetStateAction<string>>;
  setFileBuffers: Dispatch<SetStateAction<Record<string, OpenFileBuffer>>>;
  setFileSearchQuery: Dispatch<SetStateAction<string>>;
  setHandledCreateIntentId: Dispatch<SetStateAction<string | null>>;
  setHandledRepositoryIntentId: Dispatch<SetStateAction<string | null>>;
  setMode: Dispatch<SetStateAction<CodeMode>>;
  setNewFilePath: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setOpenTabs: Dispatch<SetStateAction<string[]>>;
  setOriginalContent: Dispatch<SetStateAction<string>>;
  setRepoId: Dispatch<SetStateAction<string>>;
  setSelectedHomeCardId: Dispatch<SetStateAction<CodeHomeCardId | null>>;
  setShowCreateFile: Dispatch<SetStateAction<boolean>>;
  startRepositoryCreate: (cardId: CodeHomeCardId) => void;
};

export function useCodeRepositoryNavigation({
  activeFile,
  clearFileSearchResults,
  codeHomeCardIdFromSelection,
  codeRepositoryOpenIntentFromSelection,
  handledCreateIntentId,
  handledRepositoryIntentId,
  loadRepo,
  openFile,
  repo,
  repoId,
  repositoryTemplates,
  selection,
  setActiveFile,
  setBranchComparison,
  setDeveloperHomeOpen,
  setDeveloperHomeView,
  setEditorContent,
  setFileBuffers,
  setFileSearchQuery,
  setHandledCreateIntentId,
  setHandledRepositoryIntentId,
  setMode,
  setNewFilePath,
  setNotice,
  setOpenTabs,
  setOriginalContent,
  setRepoId,
  setSelectedHomeCardId,
  setShowCreateFile,
  startRepositoryCreate
}: UseCodeRepositoryNavigationOptions) {
  useEffect(() => {
    setBranchComparison(null);
  }, [repoId, setBranchComparison]);

  useEffect(() => {
    const cardId = codeHomeCardIdFromSelection(selection);
    if (!cardId || !selection?.id || !repositoryTemplates.length || handledCreateIntentId === selection.id) return;
    setDeveloperHomeOpen(true);
    setDeveloperHomeView("all");
    setHandledCreateIntentId(selection.id);
    setSelectedHomeCardId(cardId);
    startRepositoryCreate(cardId);
  }, [
    codeHomeCardIdFromSelection,
    handledCreateIntentId,
    repositoryTemplates.length,
    selection,
    setDeveloperHomeOpen,
    setDeveloperHomeView,
    setHandledCreateIntentId,
    setSelectedHomeCardId,
    startRepositoryCreate
  ]);

  useEffect(() => {
    const intent = codeRepositoryOpenIntentFromSelection(selection);
    if (!intent || !selection?.id || handledRepositoryIntentId === selection.id) return;
    setHandledRepositoryIntentId(selection.id);
    setMode("code");
    void (async () => {
      const loaded = await loadRepo(intent.repoId);
      if (!loaded) return;
      setDeveloperHomeOpen(false);
      if (intent.entrypoint) await openFile(intent.entrypoint, intent.repoId);
    })();
  }, [
    codeRepositoryOpenIntentFromSelection,
    handledRepositoryIntentId,
    loadRepo,
    openFile,
    selection,
    setDeveloperHomeOpen,
    setHandledRepositoryIntentId,
    setMode
  ]);

  async function handleRepoChange(nextRepoId: string) {
    setRepoId(nextRepoId);
    setActiveFile(null);
    setOpenTabs([]);
    setFileBuffers({});
    setEditorContent("");
    setOriginalContent("");
    setFileSearchQuery("");
    clearFileSearchResults();
    setShowCreateFile(false);
    setNewFilePath("");
    await loadRepo(nextRepoId);
  }

  function handleOpenVSCode() {
    if (!repo) return;
    const targetPath = activeFile ? `${repo.root.replace(/[\\/]$/, "")}/${activeFile.path}` : repo.root;
    window.location.href = toVsCodeUri(targetPath);
    setNotice(activeFile ? `Opening ${activeFile.path} in VS Code.` : `Opening ${repo.name} in VS Code.`);
  }

  return {
    handleOpenVSCode,
    handleRepoChange
  };
}

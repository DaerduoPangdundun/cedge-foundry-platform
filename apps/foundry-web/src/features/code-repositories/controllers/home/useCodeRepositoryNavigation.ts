import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../../i18n";
import { clearCodeRepositoryRouteTarget, codeRepositoryRouteTarget } from "../../../../shared/code-repository-route";
import type {
  FileExplorerRecord,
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
import { downloadCodeRepositoryArchive, loadCodeRepositoryBranches } from "../../clients/codeRepositoryClient";
import { selectCodeWorkspaceBranch } from "../../domain/codeWorkspaceBranch";

type CodeHomeSelectionHelpers = {
  codeHomeCardIdFromSelection: typeof codeHomeCardIdFromSelection;
  codeRepositoryOpenIntentFromSelection: typeof codeRepositoryOpenIntentFromSelection;
};

type UseCodeRepositoryNavigationOptions = CodeHomeSelectionHelpers & {
  catalogProjectId: string | null;
  clearFileSearchResults: () => void;
  i18n: I18nApi;
  handledCreateIntentId: string | null;
  handledRepositoryIntentId: string | null;
  loadRepo: (repoId: string, projectOverride?: undefined, filePath?: string) => Promise<boolean>;
  projectContext: FileExplorerRecord | null;
  repo: FoundryCodeRepo | null;
  repoId: string;
  repos: FoundryCodeRepo[];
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
  catalogProjectId,
  clearFileSearchResults,
  codeHomeCardIdFromSelection,
  codeRepositoryOpenIntentFromSelection,
  handledCreateIntentId,
  handledRepositoryIntentId,
  i18n,
  loadRepo,
  projectContext,
  repo,
  repoId,
  repos,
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
    const selected = codeRepositoryOpenIntentFromSelection(selection);
    const route = codeRepositoryRouteTarget(window.location.href);
    const scopedRoute = route && route.projectId === projectContext?.id && route.projectId === catalogProjectId
      ? route
      : null;
    const intentId = selected ? selection?.id : scopedRoute && JSON.stringify(scopedRoute);
    if (!intentId || handledRepositoryIntentId === intentId) return;
    setHandledRepositoryIntentId(intentId);
    if (!selected && scopedRoute) {
      const url = new URL(window.location.href);
      clearCodeRepositoryRouteTarget(url);
      window.history.replaceState(window.history.state, "", url);
    }
    const targetRepoId = selected?.repoId ?? scopedRoute?.repoId ?? repos.find((candidate) =>
      scopedRoute?.resourceId && (candidate.resourceId === scopedRoute.resourceId
        || candidate.projectBinding?.resourceId === scopedRoute.resourceId)
    )?.repoId;
    if (!targetRepoId) {
      setNotice(i18n.t("code.loadFailed"));
      return;
    }
    setMode("code");
    void (async () => {
      try {
        if (!selected && scopedRoute?.branch) {
          const branch = scopedRoute.branch;
          const { branches } = await loadCodeRepositoryBranches(targetRepoId, { projectContext });
          if (!branches.some((candidate) => candidate.name === branch)) {
            setNotice(`${i18n.t("code.loadFailed")} ${i18n.t("code.branch")} ${branch}`);
            return;
          }
          selectCodeWorkspaceBranch(targetRepoId, branch);
        }
        if (await loadRepo(targetRepoId, undefined, selected ? selected.entrypoint : scopedRoute?.filePath)) {
          setDeveloperHomeOpen(false);
        }
      } catch (error) {
        setNotice(error instanceof Error ? error.message : i18n.t("code.loadFailed"));
      }
    })();
  }, [
    catalogProjectId,
    codeRepositoryOpenIntentFromSelection,
    handledRepositoryIntentId,
    i18n,
    loadRepo,
    projectContext?.id,
    repos,
    selection,
    setDeveloperHomeOpen,
    setHandledRepositoryIntentId,
    setMode,
    setNotice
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

  async function handleDownloadSource() {
    if (!repo) return;
    setNotice(null);
    try {
      await downloadCodeRepositoryArchive(repo.repoId, { projectContext });
      setNotice(`Exported ${repo.name} as a source archive.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Repository export failed.");
    }
  }

  return {
    handleDownloadSource,
    handleRepoChange
  };
}

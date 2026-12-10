import {
  codeHomeCardIdFromSelection,
  codeRepositoryOpenIntentFromSelection
} from "../../home/domain/codeHomeModel";
import type { CodeRepositoriesControllerState } from "../core/useCodeRepositoriesControllerState";
import type { CodeRepositoriesFileControllerActions } from "../files/useCodeRepositoriesFileControllerActions";
import { useCodeRepositoryHomeActions } from "./useCodeRepositoryHomeActions";
import { useCodeRepositoryNavigation } from "./useCodeRepositoryNavigation";

type UseCodeRepositoriesHomeControllerActionsOptions = {
  state: CodeRepositoriesControllerState;
  files: CodeRepositoriesFileControllerActions;
};

export function useCodeRepositoriesHomeControllerActions({
  state,
  files
}: UseCodeRepositoriesHomeControllerActionsOptions) {
  const {
    shell,
    editor,
    repository,
    branchControls,
    derived,
    fileSearch,
    selection,
    onSelect
  } = state;
  const homeActions = useCodeRepositoryHomeActions({
    codeProjectContext: derived.codeProjectContext,
    i18n: state.controllerState.i18n,
    loadRepo: repository.loadRepo,
    newRepoName: shell.newRepoName,
    openFile: editor.openFile,
    repositoryTemplates: repository.repositoryTemplates,
    selectedCardTemplates: derived.selectedCardTemplates,
    selectedHomeCard: derived.selectedHomeCard,
    selectedTemplateId: shell.selectedTemplateId,
    setCreateRepoOpen: shell.setCreateRepoOpen,
    setDeveloperHomeOpen: shell.setDeveloperHomeOpen,
    setMode: shell.setMode,
    setNewRepoName: shell.setNewRepoName,
    setNewRepositoryTemplateOpen: shell.setNewRepositoryTemplateOpen,
    setNewRepositoryWizardTemplate: shell.setNewRepositoryWizardTemplate,
    setNotice: shell.setNotice,
    setRepos: repository.setRepos,
    setWorkspaceProposals: repository.setWorkspaceProposals,
    setRepo: repository.setRepo,
    setRepoId: repository.setRepoId,
    setSelectedHomeCardId: shell.setSelectedHomeCardId,
    setSelectedTemplateId: shell.setSelectedTemplateId,
    onSelect
  });
  const navigation = useCodeRepositoryNavigation({
    catalogProjectId: repository.catalogProjectId,
    clearFileSearchResults: fileSearch.clearResults,
    codeHomeCardIdFromSelection,
    codeRepositoryOpenIntentFromSelection,
    handledCreateIntentId: shell.handledCreateIntentId,
    handledRepositoryIntentId: shell.handledRepositoryIntentId,
    i18n: state.controllerState.i18n,
    loadRepo: repository.loadRepo,
    projectContext: state.projectContext,
    repo: repository.repo,
    repoId: repository.repoId,
    repos: repository.repos,
    repositoryTemplates: repository.repositoryTemplates,
    selection,
    setActiveFile: editor.setActiveFile,
    setBranchComparison: branchControls.setBranchComparison,
    setDeveloperHomeOpen: shell.setDeveloperHomeOpen,
    setDeveloperHomeView: shell.setDeveloperHomeView,
    setEditorContent: editor.setEditorContent,
    setFileBuffers: editor.setFileBuffers,
    setFileSearchQuery: shell.setFileSearchQuery,
    setHandledCreateIntentId: shell.setHandledCreateIntentId,
    setHandledRepositoryIntentId: shell.setHandledRepositoryIntentId,
    setMode: shell.setMode,
    setNewFilePath: files.fileOperationState.setNewFilePath,
    setNotice: shell.setNotice,
    setOpenTabs: editor.setOpenTabs,
    setOriginalContent: editor.setOriginalContent,
    setRepoId: repository.setRepoId,
    setSelectedHomeCardId: shell.setSelectedHomeCardId,
    setShowCreateFile: files.fileOperationState.setShowCreateFile,
    startRepositoryCreate: homeActions.handleStartRepositoryCreate
  });

  return {
    controllerHomeActions: {
      closeRepositoryCreateDialog: homeActions.closeRepositoryCreateDialog,
      createRepositoryFromTemplate: homeActions.createRepositoryFromTemplate,
      creatingRepository: homeActions.creatingRepository,
      deletingRepository: homeActions.deletingRepository,
      handleDeleteRepository: homeActions.handleDeleteRepository,
      handleCreateRepository: homeActions.handleCreateRepository,
      handleOpenRepositoryFromHome: homeActions.handleOpenRepositoryFromHome,
      handleUpdateRepository: homeActions.handleUpdateRepository,
      handleDownloadSource: navigation.handleDownloadSource
    }
  };
}

export type CodeRepositoriesHomeControllerActions = ReturnType<typeof useCodeRepositoriesHomeControllerActions>;

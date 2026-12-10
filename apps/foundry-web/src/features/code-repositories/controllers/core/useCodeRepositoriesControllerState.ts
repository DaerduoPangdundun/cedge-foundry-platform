import { useI18n } from "../../../../i18n/context";
import { runtimeAssetPackName } from "../../../../shared/runtime-ui";
import type { CodeRepositoriesProps } from "./codeRepositoriesControllerContract";
import { useCodeBranchControls } from "../versionControl/useCodeBranchControls";
import { useCodeCommitSelection } from "../versionControl/useCodeCommitSelection";
import { useCodeDataConnectionRegistry } from "../../integrations/data-connection/useCodeDataConnectionRegistry";
import { useCodeEditorFileState } from "../files/useCodeEditorFileState";
import { useCodeFileSearch } from "../files/useCodeFileSearch";
import { useCodeLibraryActions } from "../../integrations/libraries/useCodeLibraryActions";
import { useCodeRepositoryData } from "../repository/useCodeRepositoryData";
import { useCodeRepositoryDerivedState } from "./useCodeRepositoryDerivedState";
import { useCodeRepositoryShellState } from "./useCodeRepositoryShellState";

type CodeRepositoriesControllerStateProps = Omit<CodeRepositoriesProps, "onNavigate">;

export function useCodeRepositoriesControllerState({
  authSession,
  projectContext,
  query,
  runtime,
  selection,
  theme,
  onOpenWorkflowLineage,
  onSelect
}: CodeRepositoriesControllerStateProps) {
  const i18n = useI18n();
  
  const shell = useCodeRepositoryShellState();
  const editor = useCodeEditorFileState({
    getCurrentRepoId: () => repository.repoId,
    projectContext,
    onSelect
  });
  const repository = useCodeRepositoryData({
    activeFile: editor.activeFile,
    i18n,
    projectContext,
    onLoadWorkspaceStart: () => shell.setDeveloperHomeOpen(true),
    onDiffPathReset: () => shell.setDiffPath(null),
    onNotice: shell.setNotice,
    onOpenInitialFile: editor.openFile
  });
  const library = useCodeLibraryActions({
    i18n,
    projectContext,
    repo: repository.repo,
    repoId: repository.repoId,
    refreshChecksAndChanges: repository.refreshChecksAndChanges,
    setNotice: shell.setNotice
  });
  const branchControls = useCodeBranchControls(repository.branches);
  const commitSelection = useCodeCommitSelection(repository.changes);
  const dataConnections = useCodeDataConnectionRegistry({
    codeActivityView: shell.codeActivityView,
    projectContext,
    onNotice: shell.setNotice
  });
  const derived = useCodeRepositoryDerivedState({
    activeFile: editor.activeFile,
    branches: repository.branches,
    builds: repository.builds,
    changes: repository.changes,
    checks: repository.checks,
    dataConnectionRegistry: dataConnections.dataConnectionRegistry,
    developerHomeQuery: shell.developerHomeQuery,
    editorContent: editor.editorContent,
    fileBuffers: editor.fileBuffers,
    installedLibraryIds: library.installedLibraryIds,
    npmDependencies: library.dependencies,
    lineage: repository.lineage,
    originalContent: editor.originalContent,
    projectContext,
    query,
    repos: repository.repos,
    repositoryTemplates: repository.repositoryTemplates,
    selectedCommitPaths: commitSelection.selectedCommitPaths,
    selectedHomeCardId: shell.selectedHomeCardId,
    selectedImportedSourceId: dataConnections.selectedImportedSourceId,
    selectedLibraryId: library.selectedLibraryId,
    selection
  });
  const fileSearch = useCodeFileSearch({
    projectContext,
    repoId: repository.repoId,
    query: shell.fileSearchQuery,
    onNotice: shell.setNotice
  });

  const controllerState = {
    codeActivityView: shell.codeActivityView,
    currentUserId: authSession?.user?.userId ?? authSession?.principal?.id ?? null,
    currentUserGroups: [...new Set([
      ...(authSession?.user?.groups ?? []),
      ...(authSession?.principal?.groups ?? [])
    ])],
    createRepoOpen: shell.createRepoOpen,
    developerHomeOpen: shell.developerHomeOpen,
    developerHomeQuery: shell.developerHomeQuery,
    developerHomeView: shell.developerHomeView,
    diffPath: shell.diffPath,
    fileSearchQuery: shell.fileSearchQuery,
    mode: shell.mode,
    newRepoName: shell.newRepoName,
    newRepositoryTemplateOpen: shell.newRepositoryTemplateOpen,
    newRepositoryWizardTemplate: shell.newRepositoryWizardTemplate,
    notice: shell.notice,
    selectedTemplateId: shell.selectedTemplateId,
    setCodeActivityView: shell.setCodeActivityView,
    setDeveloperHomeQuery: shell.setDeveloperHomeQuery,
    setDeveloperHomeView: shell.setDeveloperHomeView,
    setDiffPath: shell.setDiffPath,
    setFileSearchQuery: shell.setFileSearchQuery,
    setMode: shell.setMode,
    setNotice: shell.setNotice,
    setNewRepoName: shell.setNewRepoName,
    setNewRepositoryTemplateOpen: shell.setNewRepositoryTemplateOpen,
    setNewRepositoryWizardTemplate: shell.setNewRepositoryWizardTemplate,
    setSelectedTemplateId: shell.setSelectedTemplateId,
    activeFile: editor.activeFile,
    closeFileTab: editor.closeFileTab,
    editorContent: editor.editorContent,
    fileBuffers: editor.fileBuffers,
    handleEditorChange: editor.handleEditorChange,
    openFile: editor.openFile,
    openTabs: editor.openTabs,
    handleInstallLibrary: library.handleInstallLibrary,
    installingLibraryId: library.installingLibraryId,
    libraryQuery: library.libraryQuery,
    libraryTaskLogs: library.libraryTaskLogs,
    libraryTaskRunnerId: library.libraryTaskRunnerId,
    selectedLibraryId: library.selectedLibraryId,
    setLibraryQuery: library.setLibraryQuery,
    setSelectedLibraryId: library.setSelectedLibraryId,
    branches: repository.branches,
    builds: repository.builds,
    changes: repository.changes,
    checks: repository.checks,
    commits: repository.commits,
    commitMessageRequired: repository.repo?.settings?.autoGenerateCommitMessages === false,
    diff: repository.diff,
    lineage: repository.lineage,
    loadDirectoryChildren: repository.loadDirectoryChildren,
    loading: repository.loading,
    loadingTreePaths: repository.loadingTreePaths,
    loadRepo: repository.loadRepo,
    preview: repository.preview,
    proposals: repository.proposals,
    repo: repository.repo,
    repoId: repository.repoId,
    repos: repository.repos,
    repositoryTemplates: repository.repositoryTemplates,
    tree: repository.tree,
    workspace: repository.workspace,
    workspaceProposals: repository.workspaceProposals,
    branchCompareBase: branchControls.branchCompareBase,
    branchCompareHead: branchControls.branchCompareHead,
    branchComparison: branchControls.branchComparison,
    mergeMessage: branchControls.mergeMessage,
    newBranchName: branchControls.newBranchName,
    setBranchCompareBase: branchControls.setBranchCompareBase,
    setBranchCompareHead: branchControls.setBranchCompareHead,
    setMergeMessage: branchControls.setMergeMessage,
    setNewBranchName: branchControls.setNewBranchName,
    selectedCommitPaths: commitSelection.selectedCommitPaths,
    toggleAllCommitPaths: commitSelection.toggleAllCommitPaths,
    toggleCommitPath: commitSelection.toggleCommitPath,
    dataConnectionLoading: dataConnections.dataConnectionLoading,
    selectedImportedSourceId: dataConnections.selectedImportedSourceId,
    setSelectedImportedSourceId: dataConnections.setSelectedImportedSourceId,
    ...derived,
    fileSearchResults: fileSearch.results,
    searchingFiles: fileSearch.searching,
    fileSearchTruncated: fileSearch.truncated,
    i18n,
    projectContext,
    query,
    theme,
    onOpenWorkflowLineage,
    onSelect
  };

  return {
    controllerState,
    shell,
    editor,
    library,
    repository,
    branchControls,
    commitSelection,
    dataConnections,
    derived,
    fileSearch,
    projectContext,
    selection,
    onSelect
  };
}

export type CodeRepositoriesControllerState = ReturnType<typeof useCodeRepositoriesControllerState>;

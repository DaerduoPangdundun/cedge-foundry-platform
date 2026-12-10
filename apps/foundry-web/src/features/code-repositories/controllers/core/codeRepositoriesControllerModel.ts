import type { useCodeRepositoriesControllerState } from "./useCodeRepositoriesControllerState";
import type { useCodeRepositoriesControllerActions } from "./useCodeRepositoriesControllerActions";

type ControllerRecord = Record<string, unknown>;
type CodeRepositoryControllerInput = ReturnType<typeof useCodeRepositoriesControllerState>["controllerState"]
  & ReturnType<typeof useCodeRepositoriesControllerActions>["controllerActions"];

function selectControllerFields<
  T extends ControllerRecord,
  const K extends readonly (keyof T)[]
>(controller: T, keys: K): Pick<T, K[number]> {
  return Object.fromEntries(keys.map((key) => [key, controller[key]])) as Pick<T, K[number]>;
}

/**
 * Converts the internal orchestration graph into narrow, surface-owned models.
 * Views receive only the contract for the surface they compose instead of the
 * complete repository controller.
 */
export function createCodeRepositoriesControllerModel(controller: CodeRepositoryControllerInput) {
  return {
    home: selectControllerFields(controller, [
      "closeRepositoryCreateDialog",
      "createRepoOpen",
      "createRepositoryFromTemplate",
      "creatingRepository",
      "currentUserId",
      "developerHomeOpen",
      "developerHomeQuery",
      "developerHomeView",
      "handleCreateRepository",
      "handleOpenRepositoryFromHome",
      "i18n",
      "loading",
      "newRepoName",
      "notice",
      "projectContext",
      "repositoryTemplates",
      "selectedCardTemplates",
      "selectedHomeCard",
      "selectedTemplateId",
      "setDeveloperHomeQuery",
      "setDeveloperHomeView",
      "setNewRepoName",
      "setSelectedTemplateId",
      "visibleHomeRepos",
      "workspaceProposals"
    ] as const),
    workspace: {
      shell: selectControllerFields(controller, [
        "dirtyOpenTabCount",
        "failedChecks",
        "handleBuild",
        "handlePreview",
        "handleRunChecks",
        "i18n",
        "mode",
        "openFile",
        "setCodeActivityView",
        "setMode",
        "setNotice",
        "warningChecks"
      ] as const),
      chrome: selectControllerFields(controller, [
        "branches",
        "breadcrumbSegments",
        "building",
        "committing",
        "currentBranch",
        "handleBranchChange",
        "handleBuild",
        "handleDataLineage",
        "handleDownloadSource",
        "handlePreview",
        "handleProposeChanges",
        "handleRunChecks",
        "lineage",
        "mode",
        "onOpenWorkflowLineage",
        "projectContext",
        "repo",
        "repoId",
        "saving",
        "setCodeActivityView",
        "setMode",
        "workingTreeDirty",
        "workspace"
      ] as const),
      dialogs: selectControllerFields(controller, [
        "closeFileOperationDialogs",
        "creatingFile",
        "deleteDialogPath",
        "deletingFile",
        "handleCreateFileFromTemplate",
        "handleDeleteActiveFile",
        "handleRenameActiveFile",
        "i18n",
        "loading",
        "newRepositoryTemplateOpen",
        "newRepositoryWizardTemplate",
        "notice",
        "renameDialogPath",
        "renameDialogValue",
        "renamingFile",
        "setNewRepositoryTemplateOpen",
        "setNewRepositoryWizardTemplate",
        "setRenameDialogValue",
        "tree"
      ] as const),
      ide: {
        navigation: selectControllerFields(controller, [
          "codeActivityView", "i18n", "setCodeActivityView", "setMode"
        ] as const),
        explorer: selectControllerFields(controller, [
          "activeFile", "creatingFile", "fileSearchQuery", "fileSearchResults",
          "fileSearchTruncated", "handleCreateFile", "handleCreateFolder", "handleUploadFile",
          "loadDirectoryChildren", "loadingTreePaths", "newFilePath", "openDeleteDialog",
          "openFile", "openRenameDialog", "searchingFiles", "setFileSearchQuery",
          "setNewFilePath", "setShowCreateFile", "showCreateFile", "tree"
        ] as const),
        libraries: selectControllerFields(controller, [
          "codeActivityView", "handleInstallLibrary", "i18n", "installingLibraryId",
          "libraryPackages", "libraryQuery", "libraryTaskLogs", "libraryTaskRunnerId", "selectedImportedSource",
          "selectedLibrary", "selectedLibraryId", "setLibraryQuery", "setSelectedLibraryId"
        ] as const),
        search: selectControllerFields(controller, [
          "fileSearchQuery", "fileSearchResults", "fileSearchTruncated", "i18n",
          "openFile", "searchingFiles", "setFileSearchQuery"
        ] as const),
        sourceControl: selectControllerFields(controller, [
          "activeFile", "allChangeFilesSelected", "changeFilePaths", "changes",
          "commitBlockedByProtection", "commitDisabled", "commitMessage",
          "commitMessageRequired", "committing", "dirtyBufferPaths", "handleCommit",
          "handleSelectChangeFile", "i18n", "openFile", "setCommitMessage",
          "sourceControlFileRows", "toggleAllCommitPaths", "toggleCommitPath",
          "workingTreeDirty"
        ] as const),
        externalSystems: selectControllerFields(controller, [
          "dataConnectionLoading", "i18n", "importedSources", "selectedImportedSourceId",
          "setSelectedImportedSourceId"
        ] as const),
        resourceImports: selectControllerFields(controller, [
          "navigateToSection", "openFile", "projectContext", "repoId"
        ] as const),
        editor: selectControllerFields(controller, [
          "activeFile", "activeFileChanged", "closeFileTab",
          "deletingFile", "discardingFile", "editorContent", "editorDirty", "fileBuffers",
          "handleDiscardActiveFile", "handleEditorChange", "handleRunChecks", "handleSaveFile",
          "openDeleteDialog", "openFile", "openRenameDialog", "openTabs", "projectContext",
          "renamingFile", "repoId", "saving", "theme"
        ] as const),
        checks: selectControllerFields(controller, [
          "checks", "checksRunnerBuild", "checksRunnerPreview", "checksRunnerStatus",
          "checksRunnerSummary", "checksRunnerTab", "currentBranch",
          "i18n", "repo", "setChecksRunnerTab", "setMode"
        ] as const)
      },
      modes: {
        active: selectControllerFields(controller, ["mode"] as const),
        branches: selectControllerFields(controller, [
          "branchCompareBase", "branchCompareHead", "branchComparison", "branches", "checks",
          "comparingBranch", "creatingBranch", "currentBranch",
          "deletingBranch", "handleBranchChange", "handleCompareBranches", "handleCreateBranch",
          "handleDeleteBranch", "handleMergeBranch", "handleOpenProposal", "handleProposeChanges",
          "i18n", "loadRepo", "mergeMessage", "mergingBranch", "newBranchName", "onSelect",
          "projectContext", "proposals", "repo", "repoId", "setBranchCompareBase",
          "setBranchCompareHead", "setDiffPath", "setMergeMessage", "setMode",
          "setNewBranchName", "workingTreeDirty"
        ] as const),
        checks: selectControllerFields(controller, [
          "branches", "building", "builds", "checks", "currentBranch", "failedChecks",
          "handleBranchChange", "handleBuild", "handlePreview", "handleRunChecks", "onSelect", "preview", "warningChecks"
        ] as const),
        pullRequests: selectControllerFields(controller, [
          "branches", "changes", "checks", "currentBranch",
          "handleProposalComment", "handleProposalMerge", "handleProposalReview",
          "handleProposeChanges", "onSelect", "projectContext", "proposal", "proposals",
          "repo", "repoId"
        ] as const),
        settings: selectControllerFields(controller, [
          "branches", "currentBranch", "currentUserGroups", "currentUserId",
          "deletingRepository", "handleDeleteRepository", "handleUpdateRepository", "repo", "repoId"
        ] as const),
        lineage: selectControllerFields(controller, [
          "building", "handleBuild", "lineage", "openFile"
        ] as const),
        activity: selectControllerFields(controller, [
          "activeBuild", "activeFile", "allChangeFilesSelected", "changeFilePaths", "changes",
          "commitDisabled", "commitMessage", "commitMessageRequired", "commitTargetPaths",
          "commits", "committing", "deletingRepository", "diff", "diffPath", "dirtyBufferPaths",
          "filteredBuilds", "handleCommit", "handleDeleteRepository", "handlePreview",
          "handleSelectChangeFile", "handleShowAllDiff", "i18n", "lineage", "onSelect",
          "openFile", "outputDatasets", "preview", "proposal", "proposals", "repo", "repoId",
          "selectedChangeCount", "selectedCommitPaths", "setCommitMessage", "toggleAllCommitPaths",
          "toggleCommitPath"
        ] as const)
      }
    }
  };
}

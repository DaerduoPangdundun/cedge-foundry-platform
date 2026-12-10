import { lazy, Suspense } from "react";
import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import { CodeWorkspaceLoadingFallback } from "./CodeWorkspaceLoadingFallback";

const LazyCodeRepositoryIdeView = lazy(async () => {
  const module = await import("./CodeRepositoryIdeView");
  return { default: module.CodeRepositoryIdeView };
});

export function CodeRepositoryCodeWorkspace({
  controller
}: {
  controller: CodeRepositoriesController["workspace"]["ide"];
}) {
  const { navigation, explorer, libraries, sourceControl, externalSystems, resourceImports, editor, checks: checksModel } = controller;
  const { codeActivityView, i18n, setCodeActivityView, setMode } = navigation;
  const {
    activeFile, creatingFile, fileSearchQuery, fileSearchResults, fileSearchTruncated,
    handleCreateFile, handleCreateFolder, handleUploadFile, loadDirectoryChildren, loadingTreePaths,
    newFilePath, openDeleteDialog, openFile, openRenameDialog, searchingFiles,
    setFileSearchQuery, setNewFilePath, setShowCreateFile, showCreateFile, tree
  } = explorer;
  const {
    handleInstallLibrary, installingLibraryId, libraryPackages, libraryQuery,
    libraryTaskLogs, libraryTaskRunnerId, selectedImportedSource, selectedLibrary, selectedLibraryId,
    setLibraryQuery, setSelectedLibraryId
  } = libraries;
  const {
    allChangeFilesSelected, changeFilePaths, changes, commitBlockedByProtection,
    commitDisabled, commitMessage, commitMessageRequired, committing, dirtyBufferPaths,
    handleCommit, handleSelectChangeFile, setCommitMessage, sourceControlFileRows,
    toggleAllCommitPaths, toggleCommitPath, workingTreeDirty
  } = sourceControl;
  const {
    dataConnectionLoading, importedSources, selectedImportedSourceId, setSelectedImportedSourceId
  } = externalSystems;
  const { navigateToSection, projectContext, repoId } = resourceImports;
  const {
    activeFileChanged, closeFileTab, deletingFile, discardingFile, editorContent,
    editorDirty, fileBuffers, handleDiscardActiveFile, handleEditorChange, handleRunChecks,
    handleSaveFile, openTabs, renamingFile, saving, theme
  } = editor;
  const {
    checks, checksRunnerBuild, checksRunnerPreview, checksRunnerStatus, checksRunnerSummary,
    checksRunnerTab, currentBranch, repo, setChecksRunnerTab
  } = checksModel;

  return (
    <Suspense fallback={<CodeWorkspaceLoadingFallback />}>
      <LazyCodeRepositoryIdeView
        activeView={codeActivityView}
        activityRailProps={{
          activeView: codeActivityView,
          i18n,
          onModeChange: setMode,
          onViewChange: setCodeActivityView
        }}
        explorerProps={{
          activePath: activeFile?.path,
          creatingFile,
          fileSearchQuery,
          fileSearchResults,
          fileSearchTruncated,
          loadingTreePaths,
          newFilePath,
          searchingFiles,
          showCreateFile,
          tree,
          onCreateFile: () => void handleCreateFile(),
          onCreateFolder: () => void handleCreateFolder(),
          onDeleteFile: openDeleteDialog,
          onDeleteDirectory: (path) => openDeleteDialog(path + "/"),
          onLoadDirectory: (item) => loadDirectoryChildren(item),
          onNewFilePathChange: setNewFilePath,
          onOpenFile: (path) => void openFile(path),
          onRenameFile: openRenameDialog,
          onRenameDirectory: (path) => openRenameDialog(path + "/"),
          onSearchQueryChange: setFileSearchQuery,
          onToggleCreateFile: () => setShowCreateFile((value) => !value),
          onUploadFile: (file) => void handleUploadFile(file)
        }}
        librariesPanelProps={{
          i18n,
          libraries: libraryPackages,
          query: libraryQuery,
          selectedLibraryId,
          onQueryChange: setLibraryQuery,
          onSelectLibrary: setSelectedLibraryId
        }}
        searchPanelProps={{
          i18n,
          query: fileSearchQuery,
          results: fileSearchResults,
          searching: searchingFiles,
          truncated: fileSearchTruncated,
          onOpenFile: (path) => void openFile(path),
          onQueryChange: setFileSearchQuery
        }}
        sourceControlPanelProps={{
          activeFilePath: activeFile?.path,
          allChangeFilesSelected,
          changeFileCount: changeFilePaths.length,
          commitDisabled: commitDisabled || (commitMessageRequired && !commitMessage.trim()),
          commitBlockedByProtection,
          commitMessage,
          committing,
          dirtyBufferCount: dirtyBufferPaths.length,
          files: sourceControlFileRows,
          i18n,
          workingTreeDirty,
          onCommit: () => void handleCommit(),
          onCommitMessageChange: setCommitMessage,
          onOpenFile: (path) => {
            const changedFile = changes?.files.find((item) => item.path === path);
            if (changedFile) {
              void handleSelectChangeFile(changedFile);
            } else {
              void openFile(path);
            }
          },
          onSelectAll: toggleAllCommitPaths,
          onSelectFile: toggleCommitPath
        }}
        externalSystemsPanelProps={{
          i18n,
          loading: dataConnectionLoading,
          onSelectSource: (source) => setSelectedImportedSourceId(source?.id ?? null),
          selectedSourceId: selectedImportedSourceId,
          sources: importedSources
        }}
        resourceImportsPanelProps={{
          projectContext,
          repoId,
          onNavigate: navigateToSection,
          onOpenFile: (path) => void openFile(path)
        }}
        libraryDetailProps={(codeActivityView === "libraries" || (codeActivityView === "externalSystems" && !selectedImportedSource)) && selectedLibrary ? {
          i18n,
          installing: installingLibraryId === selectedLibrary.id,
          library: selectedLibrary,
          taskLogs: libraryTaskLogs,
          taskStatus: installingLibraryId === selectedLibrary.id
            ? "installing"
            : libraryTaskRunnerId === selectedLibrary.id
              ? selectedLibrary.installed ? "complete" : "failed"
              : null,
          onInstall: () => void handleInstallLibrary(selectedLibrary)
        } : null}
        editorWorkspaceProps={{
          activeFile,
          activeFileChanged,
          deleting: deletingFile,
          discarding: discardingFile,
          editorContent,
          editorDirty,
          fileBuffers,
          openTabs,
          projectContext,
          repoId,
          renaming: renamingFile,
          saving,
          sourceAction: null,
          theme,
          onCloseTab: (path) => void closeFileTab(path),
          onDeleteFile: openDeleteDialog,
          onDiscardFile: () => void handleDiscardActiveFile(),
          onEditorChange: handleEditorChange,
          onOpenTab: (path) => void openFile(path),
          onRenameFile: openRenameDialog,
          onRunTest: (path, testName) => void handleRunChecks({ testPath: path, testName }),
          onSaveFile: () => void handleSaveFile()
        }}
        checksRunnerDockProps={checksRunnerStatus ? {
          branchLabel: currentBranch?.name ?? repo?.branch ?? "master",
          build: checksRunnerBuild,
          checks,
          i18n,
          preview: checksRunnerPreview,
          status: checksRunnerStatus,
          summary: checksRunnerSummary,
          tab: checksRunnerTab,
          onTabChange: setChecksRunnerTab,
          onViewDetails: () => setMode("checks")
        } : null}
      />
    </Suspense>
  );
}

import type { CodeRepositoriesControllerState } from "../core/useCodeRepositoriesControllerState";
import { useCodeFileCreateActions } from "./useCodeFileCreateActions";
import { useCodeFileMutationActions } from "./useCodeFileMutationActions";
import { useCodeFileOperationState } from "./useCodeFileOperationState";
import { useCodeFileSaveActions } from "./useCodeFileSaveActions";

export function useCodeRepositoriesFileControllerActions(state: CodeRepositoriesControllerState) {
  const {
    shell,
    editor,
    repository,
    derived,
    fileSearch,
    projectContext,
    onSelect
  } = state;
  const i18n = state.controllerState.i18n;
  const fileOperationState = useCodeFileOperationState({
    activeFilePath: editor.activeFile?.path,
    editorDirty: derived.editorDirty,
    onNotice: shell.setNotice
  });
  const fileCreateActions = useCodeFileCreateActions({
    clearFileSearchResults: fileSearch.clearResults,
    i18n,
    newFilePath: fileOperationState.newFilePath,
    openFile: editor.openFile,
    projectContext,
    refreshChecksAndChanges: repository.refreshChecksAndChanges,
    repoId: repository.repoId,
    setFileSearchQuery: shell.setFileSearchQuery,
    setLoadingTreePaths: repository.setLoadingTreePaths,
    setNewFilePath: fileOperationState.setNewFilePath,
    setNewRepositoryTemplateOpen: shell.setNewRepositoryTemplateOpen,
    setNewRepositoryWizardTemplate: shell.setNewRepositoryWizardTemplate,
    setNotice: shell.setNotice,
    setShowCreateFile: fileOperationState.setShowCreateFile,
    setTree: repository.setTree
  });
  const fileSaveActions = useCodeFileSaveActions({
    activeFile: editor.activeFile,
    editorContent: editor.editorContent,
    fileBuffers: editor.fileBuffers,
    i18n,
    originalContent: editor.originalContent,
    projectContext,
    refreshChecksAndChanges: repository.refreshChecksAndChanges,
    repoId: repository.repoId,
    setActiveFile: editor.setActiveFile,
    setEditorContent: editor.setEditorContent,
    setFileBuffers: editor.setFileBuffers,
    setLineage: repository.setLineage,
    setLoadingTreePaths: repository.setLoadingTreePaths,
    setNotice: shell.setNotice,
    setOriginalContent: editor.setOriginalContent,
    setTree: repository.setTree,
    onSelect
  });
  const fileMutationActions = useCodeFileMutationActions({
    activeFile: editor.activeFile,
    fileBuffers: editor.fileBuffers,
    clearFileSearchResults: fileSearch.clearResults,
    closeFileOperationDialogs: fileOperationState.closeFileOperationDialogs,
    deleteDialogPath: fileOperationState.deleteDialogPath,
    editorDirty: derived.editorDirty,
    openFile: editor.openFile,
    openTabs: editor.openTabs,
    projectContext,
    refreshChecksAndChanges: repository.refreshChecksAndChanges,
    renameDialogPath: fileOperationState.renameDialogPath,
    renameDialogValue: fileOperationState.renameDialogValue,
    repoId: repository.repoId,
    setActiveFile: editor.setActiveFile,
    setChanges: repository.setChanges,
    setDiffPath: shell.setDiffPath,
    setEditorContent: editor.setEditorContent,
    setFileBuffers: editor.setFileBuffers,
    setFileSearchQuery: shell.setFileSearchQuery,
    setLineage: repository.setLineage,
    setLoadingTreePaths: repository.setLoadingTreePaths,
    setNotice: shell.setNotice,
    setOpenTabs: editor.setOpenTabs,
    setOriginalContent: editor.setOriginalContent,
    setTree: repository.setTree,
    onSelect
  });

  return {
    fileOperationState,
    fileSaveActions,
    controllerFileActions: {
      closeFileOperationDialogs: fileOperationState.closeFileOperationDialogs,
      deleteDialogPath: fileOperationState.deleteDialogPath,
      newFilePath: fileOperationState.newFilePath,
      openDeleteDialog: fileOperationState.openDeleteDialog,
      openRenameDialog: fileOperationState.openRenameDialog,
      renameDialogPath: fileOperationState.renameDialogPath,
      renameDialogValue: fileOperationState.renameDialogValue,
      setNewFilePath: fileOperationState.setNewFilePath,
      setRenameDialogValue: fileOperationState.setRenameDialogValue,
      setShowCreateFile: fileOperationState.setShowCreateFile,
      showCreateFile: fileOperationState.showCreateFile,
      creatingFile: fileCreateActions.creatingFile,
      handleCreateFile: fileCreateActions.handleCreateFile,
      handleCreateFileFromTemplate: fileCreateActions.handleCreateFileFromTemplate,
      handleCreateFolder: fileCreateActions.handleCreateFolder,
      handleUploadFile: fileCreateActions.handleUploadFile,
      handleSaveFile: fileSaveActions.handleSaveFile,
      saving: fileSaveActions.saving,
      deletingFile: fileMutationActions.deletingFile,
      discardingFile: fileMutationActions.discardingFile,
      handleDeleteActiveFile: fileMutationActions.handleDeleteActiveFile,
      handleDiscardActiveFile: fileMutationActions.handleDiscardActiveFile,
      handleRenameActiveFile: fileMutationActions.handleRenameActiveFile,
      renamingFile: fileMutationActions.renamingFile
    }
  };
}

export type CodeRepositoriesFileControllerActions = ReturnType<typeof useCodeRepositoriesFileControllerActions>;

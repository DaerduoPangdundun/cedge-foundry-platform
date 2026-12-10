import { useState } from "react";

type UseCodeFileOperationStateOptions = {
  activeFilePath?: string;
  editorDirty: boolean;
  onNotice: (message: string) => void;
};

export function useCodeFileOperationState({ activeFilePath, editorDirty, onNotice }: UseCodeFileOperationStateOptions) {
  const [showCreateFile, setShowCreateFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState("");
  const [renameDialogPath, setRenameDialogPath] = useState("");
  const [renameDialogValue, setRenameDialogValue] = useState("");
  const [deleteDialogPath, setDeleteDialogPath] = useState("");

  function openRenameDialog(path = activeFilePath) {
    if (!path) return;
    if (activeFilePath === path && editorDirty) {
      onNotice("Save or discard unsaved edits before renaming this file.");
      return;
    }
    setRenameDialogPath(path);
    setRenameDialogValue(path.replace(/\/$/, ""));
  }

  function openDeleteDialog(path = activeFilePath) {
    if (!path) return;
    if (activeFilePath === path && editorDirty) {
      onNotice("Save or discard unsaved edits before deleting this file.");
      return;
    }
    setDeleteDialogPath(path);
  }

  function closeFileOperationDialogs() {
    setRenameDialogPath("");
    setRenameDialogValue("");
    setDeleteDialogPath("");
  }

  return {
    closeFileOperationDialogs,
    deleteDialogPath,
    newFilePath,
    openDeleteDialog,
    openRenameDialog,
    renameDialogPath,
    renameDialogValue,
    setDeleteDialogPath,
    setNewFilePath,
    setRenameDialogPath,
    setRenameDialogValue,
    setShowCreateFile,
    showCreateFile
  };
}

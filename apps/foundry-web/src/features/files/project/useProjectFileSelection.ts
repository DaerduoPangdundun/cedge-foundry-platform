import { type MouseEvent as ReactMouseEvent, useEffect, useMemo, useState } from "react";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import { projectResourceFromWorkspaceFile, type ProjectWorkspaceFile } from "../model/filesProjectModel";

type UseProjectFileSelectionOptions = {
  activeProject: FileExplorerRecord | null;
  isSqlStudioProject: boolean;
  onProjectDetailsOpenChange: (open: boolean) => void;
  onSelect: (selection: Selection) => void;
  projectFiles: ProjectWorkspaceFile[];
};

function projectFileSelection(file: ProjectWorkspaceFile): Exclude<Selection, null> {
  if (file.kind === "folder") {
    return { type: "projectFolder", id: file.id, payload: file.payload ?? file };
  }
  return {
    type: file.kind === "repository" ? "projectRepository" : `project${file.kind}`,
    id: file.kind === "repository" && typeof file.payload === "object" && file.payload && "repoId" in file.payload
      ? String((file.payload as { repoId?: unknown }).repoId ?? file.id)
      : file.id,
    payload: file.payload ?? file
  };
}

export function useProjectFileSelection({
  activeProject,
  isSqlStudioProject,
  onProjectDetailsOpenChange,
  onSelect,
  projectFiles
}: UseProjectFileSelectionOptions) {
  const [selectedProjectFileId, setSelectedProjectFileId] = useState<string | null>(null);
  const [selectedProjectFileIds, setSelectedProjectFileIds] = useState<Set<string>>(() => new Set());
  const [projectFileSelectionAnchorId, setProjectFileSelectionAnchorId] = useState<string | null>(null);
  const selectedProjectFiles = useMemo(
    () => projectFiles.filter((file) => selectedProjectFileIds.has(file.id)),
    [projectFiles, selectedProjectFileIds]
  );
  const selectedProjectFile = selectedProjectFileId
    ? projectFiles.find((file) => file.id === selectedProjectFileId) ?? null
    : null;

  function primaryIdForSelection(ids: Set<string>, preferredId: string | null): string | null {
    if (preferredId && ids.has(preferredId)) return preferredId;
    for (let index = projectFiles.length - 1; index >= 0; index -= 1) {
      const file = projectFiles[index];
      if (ids.has(file.id)) return file.id;
    }
    return null;
  }

  function projectFilesFromSelectionIds(ids: Set<string>): ProjectWorkspaceFile[] {
    return projectFiles.filter((file) => ids.has(file.id));
  }

  function setProjectFileSelectionState(ids: Iterable<string>, primaryId: string | null, anchorId = primaryId) {
    const nextIds = new Set(ids);
    const resolvedPrimaryId = primaryIdForSelection(nextIds, primaryId);
    setSelectedProjectFileIds(nextIds);
    setSelectedProjectFileId(resolvedPrimaryId);
    setProjectFileSelectionAnchorId(anchorId && nextIds.has(anchorId) ? anchorId : resolvedPrimaryId);
  }

  function clearProjectFileSelection() {
    setSelectedProjectFileIds(new Set());
    setSelectedProjectFileId(null);
    setProjectFileSelectionAnchorId(null);
  }

  function removeProjectFileSelectionIds(ids: Iterable<string>) {
    const removalIds = new Set(ids);
    if (!removalIds.size) return;
    const nextIds = new Set([...selectedProjectFileIds].filter((id) => !removalIds.has(id)));
    const preferredPrimaryId = selectedProjectFileId && !removalIds.has(selectedProjectFileId) ? selectedProjectFileId : null;
    const nextPrimaryId = primaryIdForSelection(nextIds, preferredPrimaryId);
    const nextAnchorId = projectFileSelectionAnchorId && !removalIds.has(projectFileSelectionAnchorId)
      ? projectFileSelectionAnchorId
      : nextPrimaryId;
    setProjectFileSelectionState(nextIds, nextPrimaryId, nextAnchorId);
  }

  function removeProjectFileSelectionId(id: string) {
    removeProjectFileSelectionIds([id]);
  }

  function notifyProjectFileSelection(files: ProjectWorkspaceFile[], primaryFile: ProjectWorkspaceFile | null) {
    if (!files.length) {
      onSelect(null);
      return;
    }
    if (files.length === 1 && primaryFile) {
      onSelect(projectFileSelection(primaryFile));
      return;
    }
    onSelect({
      type: "projectFiles",
      id: files.map((file) => file.id).join(","),
      payload: {
        files,
        primaryFile: primaryFile ?? files[files.length - 1],
        project: activeProject
      }
    });
  }

  function selectProjectFile(file: ProjectWorkspaceFile) {
    setProjectFileSelectionState([file.id], file.id);
    onSelect(projectFileSelection(file));
    if (!projectResourceFromWorkspaceFile(file) && !isSqlStudioProject) {
      onProjectDetailsOpenChange(false);
    }
  }

  function focusProjectFile(file: ProjectWorkspaceFile) {
    if (selectedProjectFileIds.has(file.id)) {
      setProjectFileSelectionState(selectedProjectFileIds, file.id, projectFileSelectionAnchorId);
      notifyProjectFileSelection(selectedProjectFiles, file);
    } else {
      selectProjectFile(file);
    }
  }

  function openProjectFolder(file: ProjectWorkspaceFile) {
    clearProjectFileSelection();
    onProjectDetailsOpenChange(false);
    onSelect({ type: "projectFolder", id: file.id, payload: file.payload ?? file });
  }

  function handleProjectFileClick(event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) {
    const additiveSelection = event.ctrlKey || event.metaKey;
    let nextSelectedIds: Set<string>;
    let nextAnchorId: string | null = file.id;

    if (event.shiftKey && projectFileSelectionAnchorId) {
      const anchorIndex = projectFiles.findIndex((item) => item.id === projectFileSelectionAnchorId);
      const fileIndex = projectFiles.findIndex((item) => item.id === file.id);
      if (anchorIndex >= 0 && fileIndex >= 0) {
        const [start, end] = anchorIndex < fileIndex ? [anchorIndex, fileIndex] : [fileIndex, anchorIndex];
        nextSelectedIds = additiveSelection ? new Set(selectedProjectFileIds) : new Set();
        for (const rangeFile of projectFiles.slice(start, end + 1)) {
          nextSelectedIds.add(rangeFile.id);
        }
        nextAnchorId = projectFileSelectionAnchorId;
      } else {
        nextSelectedIds = new Set([file.id]);
      }
    } else if (additiveSelection) {
      nextSelectedIds = new Set(selectedProjectFileIds);
      if (nextSelectedIds.has(file.id)) nextSelectedIds.delete(file.id);
      else nextSelectedIds.add(file.id);
      nextAnchorId = nextSelectedIds.size ? file.id : null;
    } else {
      nextSelectedIds = new Set([file.id]);
    }

    const nextPrimaryId = primaryIdForSelection(nextSelectedIds, nextSelectedIds.has(file.id) ? file.id : null);
    const nextPrimaryFile = nextPrimaryId ? projectFiles.find((item) => item.id === nextPrimaryId) ?? null : null;
    setProjectFileSelectionState(nextSelectedIds, nextPrimaryId, nextAnchorId);
    notifyProjectFileSelection(projectFilesFromSelectionIds(nextSelectedIds), nextPrimaryFile);
    if (!nextPrimaryFile || (!projectResourceFromWorkspaceFile(nextPrimaryFile) && !isSqlStudioProject)) {
      onProjectDetailsOpenChange(false);
    }
  }

  function projectFilesForAction(file: ProjectWorkspaceFile): ProjectWorkspaceFile[] {
    return selectedProjectFileIds.has(file.id) && selectedProjectFiles.length > 1 ? selectedProjectFiles : [file];
  }

  useEffect(() => {
    const visibleProjectFileIds = new Set(projectFiles.map((file) => file.id));
    const nextSelectedIds = new Set([...selectedProjectFileIds].filter((id) => visibleProjectFileIds.has(id)));
    const nextPrimaryId = primaryIdForSelection(nextSelectedIds, selectedProjectFileId);
    const nextAnchorId = projectFileSelectionAnchorId && nextSelectedIds.has(projectFileSelectionAnchorId)
      ? projectFileSelectionAnchorId
      : nextPrimaryId;
    const selectionChanged = nextSelectedIds.size !== selectedProjectFileIds.size
      || [...selectedProjectFileIds].some((id) => !nextSelectedIds.has(id));

    if (selectionChanged) setSelectedProjectFileIds(nextSelectedIds);
    if (nextPrimaryId !== selectedProjectFileId) setSelectedProjectFileId(nextPrimaryId);
    if (nextAnchorId !== projectFileSelectionAnchorId) setProjectFileSelectionAnchorId(nextAnchorId);
  }, [projectFiles, projectFileSelectionAnchorId, selectedProjectFileId, selectedProjectFileIds]);

  return {
    clearProjectFileSelection,
    focusProjectFile,
    handleProjectFileClick,
    openProjectFolder,
    projectFilesForAction,
    removeProjectFileSelectionId,
    removeProjectFileSelectionIds,
    selectProjectFileIds: setProjectFileSelectionState,
    selectProjectFile,
    selectedProjectFile,
    selectedProjectFileIds,
    selectedProjectFiles
  };
}

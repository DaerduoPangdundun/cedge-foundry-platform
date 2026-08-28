import { useCallback, useEffect, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { SectionId } from "../../../shared/types";

type ContourNewPathMenuItem = "datasets" | "paths" | "selectDataset" | "copiedPath" | null;

export type ContourResultingSetPathId = `resultingSet-${number}`;
export type ContourAnalysisPathId = "source" | ContourResultingSetPathId;

export type ContourResultingSetPath = {
  id: ContourResultingSetPathId;
  name: string;
  tags?: string[];
};

export function useContourWorkspacePathController({
  canEdit,
  datasetName,
  i18n,
  onClearTableData,
  onCloseBoardPickers,
  onCreateNewPath,
  onNavigate,
  onNotice,
  onResetJoinState,
  onSetEditModeMenuOpen,
  onSetSourceCardSelected
}: {
  canEdit: boolean;
  datasetName: string;
  i18n: I18nApi;
  onClearTableData: () => void;
  onCloseBoardPickers: () => void;
  onCreateNewPath: () => void;
  onNavigate: (section: SectionId) => void;
  onNotice: (notice: string | null) => void;
  onResetJoinState: () => void;
  onSetEditModeMenuOpen: (open: boolean) => void;
  onSetSourceCardSelected: (selected: boolean) => void;
}) {
  const [newPathMenuOpen, setNewPathMenuOpen] = useState(false);
  const [newPathHoveredMenuItem, setNewPathHoveredMenuItem] = useState<ContourNewPathMenuItem>(null);
  const [resultingSetPaths, setResultingSetPaths] = useState<ContourResultingSetPath[]>([]);
  const [nextResultingSetPathIndex, setNextResultingSetPathIndex] = useState(1);
  const [activeAnalysisPath, setActiveAnalysisPath] = useState<ContourAnalysisPathId>("source");
  const [pathTabPreviewOpen, setPathTabPreviewOpen] = useState(false);
  const [pathActionsMenuOpen, setPathActionsMenuOpen] = useState(false);
  const [pathTagMenuOpen, setPathTagMenuOpen] = useState(false);
  const [pathTagDraft, setPathTagDraft] = useState("");
  const [pathRenameEditing, setPathRenameEditing] = useState(false);
  const [pathRenameDraft, setPathRenameDraft] = useState("");
  const [copiedPathName, setCopiedPathName] = useState<string | null>(null);
  const newPathMenuRef = useRef<HTMLDivElement | null>(null);
  const pathTabPreviewRef = useRef<HTMLDivElement | null>(null);
  const pathRenameInputRef = useRef<HTMLInputElement | null>(null);
  const activeResultingSetPath = activeAnalysisPath === "source"
    ? null
    : resultingSetPaths.find((path) => path.id === activeAnalysisPath) ?? null;
  const activeResultingSetPathId = activeResultingSetPath?.id ?? resultingSetPaths[0]?.id ?? null;
  const resultingSetPathName = activeResultingSetPath?.name ?? `${datasetName} (resulting set)`;
  const resultingSetPathOpen = resultingSetPaths.length > 0;
  const nextResultingSetPathName = resultPathNameFromDataset(datasetName, nextResultingSetPathIndex);

  useEffect(() => {
    if (!newPathMenuOpen) return undefined;
    function handleDocumentMouseDown(event: MouseEvent) {
      if (!newPathMenuRef.current?.contains(event.target as Node)) {
        setNewPathMenuOpen(false);
      }
    }
    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setNewPathMenuOpen(false);
    }
    document.addEventListener("mousedown", handleDocumentMouseDown);
    document.addEventListener("keydown", handleDocumentKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleDocumentMouseDown);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [newPathMenuOpen]);

  useEffect(() => {
    if (!pathTabPreviewOpen && !pathActionsMenuOpen) return undefined;
    function handleDocumentMouseDown(event: MouseEvent) {
      if (!pathTabPreviewRef.current?.contains(event.target as Node)) {
        setPathTabPreviewOpen(false);
        setPathActionsMenuOpen(false);
        setPathTagMenuOpen(false);
        setPathTagDraft("");
      }
    }
    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPathTabPreviewOpen(false);
        setPathActionsMenuOpen(false);
        setPathTagMenuOpen(false);
        setPathTagDraft("");
      }
    }
    document.addEventListener("mousedown", handleDocumentMouseDown);
    document.addEventListener("keydown", handleDocumentKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleDocumentMouseDown);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [pathActionsMenuOpen, pathTabPreviewOpen]);

  const resetPathController = useCallback(() => {
    setNewPathMenuOpen(false);
    setNewPathHoveredMenuItem(null);
    setResultingSetPaths([]);
    setNextResultingSetPathIndex(1);
    setActiveAnalysisPath("source");
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setPathRenameDraft("");
    setCopiedPathName(null);
  }, []);

  const resetPathTransientState = useCallback(() => {
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setPathRenameDraft("");
  }, []);

  function closePathMenus() {
    setNewPathMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
  }

  function toggleNewPathMenu() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    onSetEditModeMenuOpen(false);
    onCloseBoardPickers();
    setNewPathMenuOpen((open) => {
      const nextOpen = !open;
      if (nextOpen) setNewPathHoveredMenuItem(null);
      return nextOpen;
    });
  }

  function createNewPathFromMenu() {
    onCreateNewPath();
  }

  function addResultingSetPath(name: string) {
    const id = `resultingSet-${nextResultingSetPathIndex}` as ContourResultingSetPathId;
    setNextResultingSetPathIndex((index) => index + 1);
    setResultingSetPaths((paths) => [...paths, { id, name }]);
    setActiveAnalysisPath(id);
    return id;
  }

  function openResultingSetPath(id: ContourResultingSetPathId) {
    setActiveAnalysisPath(id);
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setNewPathMenuOpen(false);
    setNewPathHoveredMenuItem(null);
    onSetSourceCardSelected(false);
    onClearTableData();
    onNotice(null);
  }

  function createResultingSetPathFromMenu() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    addResultingSetPath(`${datasetName} (resulting set)`);
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setNewPathMenuOpen(false);
    setNewPathHoveredMenuItem(null);
    onSetSourceCardSelected(false);
    onClearTableData();
    onNotice(null);
  }

  function createCopiedPathFromMenu() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!copiedPathName) return;
    const nextName = uniqueCopiedPathName(copiedPathName, resultingSetPaths.map((path) => path.name));
    addResultingSetPath(nextName);
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setNewPathMenuOpen(false);
    setNewPathHoveredMenuItem(null);
    onSetSourceCardSelected(false);
    onClearTableData();
    onNotice(i18n.t("contourAnalysis.copiedPathCreated", { name: nextName }));
  }

  function selectDatasetForNewPath() {
    setNewPathMenuOpen(false);
    onNavigate("files");
  }

  function selectSourcePath() {
    setActiveAnalysisPath("source");
    setPathTabPreviewOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    onSetSourceCardSelected(false);
  }

  function toggleResultingSetPathPreview() {
    if (pathRenameEditing) return;
    if (!activeResultingSetPathId) return;
    setActiveAnalysisPath(activeResultingSetPathId);
    setNewPathMenuOpen(false);
    setPathActionsMenuOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathTabPreviewOpen((open) => !open);
    onSetSourceCardSelected(false);
  }

  function toggleResultingSetPathActionsMenu() {
    if (pathRenameEditing) return;
    if (!activeResultingSetPathId) return;
    setActiveAnalysisPath(activeResultingSetPathId);
    setNewPathMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathActionsMenuOpen((open) => !open);
    onSetSourceCardSelected(false);
  }

  function startResultingSetPathRename() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!activeResultingSetPathId) return;
    setActiveAnalysisPath(activeResultingSetPathId);
    setPathActionsMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameDraft(resultingSetPathName);
    setPathRenameEditing(true);
    window.setTimeout(() => pathRenameInputRef.current?.select(), 0);
  }

  function commitResultingSetPathRename() {
    const nextName = pathRenameDraft.trim();
    setPathRenameEditing(false);
    if (!nextName || nextName === resultingSetPathName) return;
    if (activeAnalysisPath === "source") return;
    setResultingSetPaths((paths) =>
      paths.map((path) => path.id === activeAnalysisPath ? { ...path, name: nextName } : path)
    );
  }

  function cancelResultingSetPathRename() {
    setPathRenameDraft(resultingSetPathName);
    setPathRenameEditing(false);
  }

  function duplicateResultingSetPath() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    setPathActionsMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    addResultingSetPath(`${resultingSetPathName} copy`);
    onNotice(i18n.t("contourAnalysis.pathDuplicated", { name: `${resultingSetPathName} copy` }));
  }

  function startPathFromResult() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    setPathActionsMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setNewPathMenuOpen(false);
    setNewPathHoveredMenuItem(null);
    addResultingSetPath(nextResultingSetPathName);
    onSetSourceCardSelected(false);
    onClearTableData();
    onNotice(i18n.t("contourAnalysis.startedPathFromResult"));
  }

  function stagePathCopy(actionKey: "copyToNewAnalysis" | "copyToAnotherAnalysis") {
    setCopiedPathName(resultingSetPathName);
    setPathActionsMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    onNotice(i18n.t(`contourAnalysis.${actionKey}Staged`, { name: resultingSetPathName }));
  }

  function tagResultingSetPath() {
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen((open) => !open);
  }

  function addResultingSetPathTag() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const nextTag = pathTagDraft.trim();
    if (!nextTag || activeAnalysisPath === "source") return;
    setResultingSetPaths((paths) =>
      paths.map((path) => {
        if (path.id !== activeAnalysisPath) return path;
        const tags = path.tags ?? [];
        if (tags.some((tag) => tag.toLowerCase() === nextTag.toLowerCase())) return path;
        return { ...path, tags: [...tags, nextTag] };
      })
    );
    setPathTagDraft("");
  }

  function removeResultingSetPathTag(tagToRemove: string) {
    if (!canEdit || activeAnalysisPath === "source") return;
    setResultingSetPaths((paths) =>
      paths.map((path) => {
        if (path.id !== activeAnalysisPath) return path;
        const nextTags = (path.tags ?? []).filter((tag) => tag !== tagToRemove);
        return nextTags.length ? { ...path, tags: nextTags } : { id: path.id, name: path.name };
      })
    );
  }

  function deleteResultingSetPath() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const deletingPathId = activeAnalysisPath;
    setResultingSetPaths((paths) => {
      const remainingPaths = paths.filter((path) => path.id !== deletingPathId);
      const nextActivePath = remainingPaths[remainingPaths.length - 1]?.id ?? "source";
      setActiveAnalysisPath(nextActivePath);
      return remainingPaths;
    });
    setPathActionsMenuOpen(false);
    setPathTabPreviewOpen(false);
    setPathTagMenuOpen(false);
    setPathTagDraft("");
    setPathRenameEditing(false);
    setPathRenameDraft("");
    onResetJoinState();
    onClearTableData();
    onNotice(i18n.t("contourAnalysis.pathDeleted"));
  }

  return {
    activeAnalysisPath,
    addResultingSetPathTag,
    cancelResultingSetPathRename,
    closePathMenus,
    commitResultingSetPathRename,
    copiedPathName,
    createCopiedPathFromMenu,
    createNewPathFromMenu,
    createResultingSetPathFromMenu,
    deleteResultingSetPath,
    duplicateResultingSetPath,
    newPathHoveredMenuItem,
    newPathMenuOpen,
    newPathMenuRef,
    pathActionsMenuOpen,
    pathRenameDraft,
    pathRenameEditing,
    pathRenameInputRef,
    pathTagDraft,
    pathTagMenuOpen,
    pathTabPreviewOpen,
    pathTabPreviewRef,
    resetPathController,
    resetPathTransientState,
    resultingSetPathName,
    resultingSetPathOpen,
    resultingSetPaths,
    removeResultingSetPathTag,
    selectDatasetForNewPath,
    selectResultingSetPath: openResultingSetPath,
    selectSourcePath,
    setNewPathHoveredMenuItem,
    setPathRenameDraft,
    setPathTagDraft,
    stagePathCopy,
    startPathFromResult,
    startResultingSetPathRename,
    tagResultingSetPath,
    toggleNewPathMenu,
    toggleResultingSetPathActionsMenu,
    toggleResultingSetPathPreview
  };
}

function resultPathNameFromDataset(datasetName: string, index: number) {
  const trimmedName = datasetName.trim() || "result";
  return /\bresult$/i.test(trimmedName) ? `${trimmedName} ${index}` : `${trimmedName} result ${index}`;
}

function uniqueCopiedPathName(sourceName: string, existingNames: string[]) {
  const baseName = `${sourceName} copy`;
  const existing = new Set(existingNames);
  if (!existing.has(baseName)) return baseName;
  let index = 2;
  while (existing.has(`${baseName} ${index}`)) index += 1;
  return `${baseName} ${index}`;
}

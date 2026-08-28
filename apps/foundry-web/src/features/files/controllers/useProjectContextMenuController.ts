import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { SectionId, Selection } from "../../../shared/types";
import { workspaceProjectFilesPath } from "../../../shared/workspace-route-state";
import {
  isDatasetProjectFile,
  projectDatasetActionItems,
  type ProjectContextMenuState
} from "../catalog/filesExplorerCatalog";
import {
  projectResourceFromWorkspaceFile,
  repositoryFromProjectWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";

type UseProjectContextMenuControllerOptions = {
  focusProjectFile: (file: ProjectWorkspaceFile) => void;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onNoticeChange: (notice: string | null) => void;
  onSelect: (selection: Selection) => void;
};

export function useProjectContextMenuController({
  focusProjectFile,
  i18n,
  onNavigate,
  onNoticeChange,
  onSelect
}: UseProjectContextMenuControllerOptions) {
  const [projectContextMenu, setProjectContextMenu] = useState<ProjectContextMenuState>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!projectContextMenu) return;
    function closeMenu(event: Event) {
      if (contextMenuRef.current?.contains(event.target as Node)) return;
      setProjectContextMenu(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setProjectContextMenu(null);
    }
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [projectContextMenu]);

  function openProjectFileContextMenu(x: number, y: number, file: ProjectWorkspaceFile) {
    const menuWidth = isDatasetProjectFile(file) ? 540 : 260;
    setProjectContextMenu({
      file,
      x: Math.max(8, Math.min(x, window.innerWidth - menuWidth)),
      y: Math.max(8, Math.min(y, window.innerHeight - 260))
    });
  }

  function handleProjectFileContextMenu(event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) {
    event.preventDefault();
    event.stopPropagation();
    focusProjectFile(file);
    openProjectFileContextMenu(event.clientX, event.clientY, file);
  }

  function openProjectFileActionsMenu(event: ReactMouseEvent<HTMLElement>, file: ProjectWorkspaceFile) {
    event.preventDefault();
    event.stopPropagation();
    focusProjectFile(file);
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = isDatasetProjectFile(file) ? 540 : 260;
    setProjectContextMenu({
      file,
      x: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth)),
      y: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 260))
    });
  }

  function projectFileRid(file: ProjectWorkspaceFile): string {
    const resource = projectResourceFromWorkspaceFile(file);
    if (resource) return resource.resourceId;
    const repo = repositoryFromProjectWorkspaceFile(file);
    return repo?.repoId ?? file.id;
  }

  async function writeClipboardText(text: string): Promise<void> {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
  }

  async function copyProjectFileLink(file: ProjectWorkspaceFile) {
    setProjectContextMenu(null);
    const resource = projectResourceFromWorkspaceFile(file);
    const repository = repositoryFromProjectWorkspaceFile(file);
    const projectId = resource?.projectId
      ?? repository?.projectId
      ?? repository?.projectContext?.projectId;
    if (!projectId) return;
    const link = `${window.location.origin}${workspaceProjectFilesPath(
      window.location.href,
      projectId,
      file.id
    )}`;
    await writeClipboardText(link);
    onNoticeChange(i18n.t("files.copiedLink", { name: file.name }));
  }

  async function copyProjectFileRid(file: ProjectWorkspaceFile) {
    setProjectContextMenu(null);
    await writeClipboardText(projectFileRid(file));
    onNoticeChange(i18n.t("files.copiedRid", { name: file.name }));
  }

  function handleProjectDatasetContextAction(file: ProjectWorkspaceFile, item: typeof projectDatasetActionItems[number]) {
    setProjectContextMenu(null);
    const actionLabel = i18n.t(item.labelKey);
    if (item.id === "analyzeInContour") {
      const resource = projectResourceFromWorkspaceFile(file);
      if (resource?.resourceType === "upload-files") {
        const creationStartedAt = new Date().toISOString();
        onSelect({
          type: "contourAnalysisDataset",
          id: resource.resourceId,
          payload: {
            resource,
            creationStartedAt,
            requestedAt: creationStartedAt,
            source: "files-context-menu"
          }
        });
        onNavigate("analysis");
        return;
      }
    }
    onNoticeChange(i18n.t("files.context.actionSelected", { action: actionLabel, name: file.name }));
  }

  return {
    contextMenuRef,
    copyProjectFileLink,
    copyProjectFileRid,
    handleProjectDatasetContextAction,
    handleProjectFileContextMenu,
    openProjectFileActionsMenu,
    projectContextMenu,
    setProjectContextMenu
  };
}

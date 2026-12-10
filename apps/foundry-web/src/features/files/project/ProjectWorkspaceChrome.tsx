import { Icon } from "@blueprintjs/core";
import { useMemo, useRef, type ReactNode } from "react";
import {
  useProductContextActions,
  useProductContextCrumb
} from "../../../components/layout/ProductContextActions";
import type { FileExplorerRecord } from "../../../shared/types";
import type { InlineRenameSource, ProjectRenameTarget, ProjectWorkspaceViewMode } from "../catalog/filesExplorerCatalog";
import type { ProjectWorkspaceFile } from "../model/filesProjectModel";
import { ProjectFolderIcon } from "./ProjectFolderIcon";

export type ProjectWorkspaceText = {
  autosaved: string;
  coverPage: string;
  enterDescription: string;
  externalReferences: string;
  fileReferences: string;
  files: string;
  preview: string;
  projectWorkspace: string;
  references: string;
  trash: string;
};

type ProjectWorkspaceTopbarProps = {
  activeProject: FileExplorerRecord;
  activeProjectDisplayName: string;
  canManageActiveProject: boolean;
  currentFolderPath: ProjectWorkspaceFile[];
  inlineRenameRevision: string;
  onBackToFolder: (folderId: string | null) => void;
  renderInlineRenameControl: (
    target: ProjectRenameTarget,
    source: InlineRenameSource,
    value: string,
    className: string
  ) => ReactNode;
};

export function ProjectWorkspaceTopbar({
  activeProject,
  activeProjectDisplayName,
  canManageActiveProject,
  currentFolderPath,
  inlineRenameRevision,
  onBackToFolder,
  renderInlineRenameControl
}: ProjectWorkspaceTopbarProps) {
  const handlersRef = useRef({ onBackToFolder });
  handlersRef.current = { onBackToFolder };
  const renderInlineRenameControlRef = useRef(renderInlineRenameControl);
  renderInlineRenameControlRef.current = renderInlineRenameControl;
  const folderPathKey = currentFolderPath.map((folder) => `${folder.id}:${folder.name}`).join("\u001f");
  const crumb = useMemo(() => (
    <div className="project-path">
      <span className="project-path__segment project-path__segment--editable">
        {currentFolderPath.length ? (
          <button onClick={() => handlersRef.current.onBackToFolder(null)} type="button">
            <ProjectFolderIcon open size={16} />
            <strong>{activeProjectDisplayName}</strong>
          </button>
        ) : (
          <span className="project-path__current">
            <ProjectFolderIcon open size={16} />
            {canManageActiveProject ? renderInlineRenameControlRef.current(
                { kind: "project", id: activeProject.id, name: activeProjectDisplayName },
                "breadcrumb",
                activeProjectDisplayName,
                "project-path__editable-label"
              ) : <strong>{activeProjectDisplayName}</strong>}
          </span>
        )}
      </span>
      {currentFolderPath.map((folder, index) => {
        const isLast = index === currentFolderPath.length - 1;
        return (
          <span className="project-path__segment project-path__segment--editable" key={folder.id}>
            <Icon icon="chevron-right" />
            {isLast ? (
              <span className="project-path__current">
                <ProjectFolderIcon open size={16} />
                {renderInlineRenameControlRef.current(
                  { kind: "file", file: folder },
                  "breadcrumb",
                  folder.name,
                  "project-path__editable-label"
                )}
              </span>
            ) : (
              <button onClick={() => handlersRef.current.onBackToFolder(folder.id)} type="button">
                <ProjectFolderIcon size={16} />
                <span>{folder.name}</span>
              </button>
            )}
          </span>
        );
      })}
    </div>
  ), [activeProject.id, activeProjectDisplayName, canManageActiveProject, folderPathKey, inlineRenameRevision]);
  useProductContextCrumb(crumb);
  useProductContextActions(null);

  return null;
}

type ProjectWorkspaceSidebarProps = {
  activeProject: FileExplorerRecord;
  activeProjectDisplayName: string;
  activeView: ProjectWorkspaceViewMode;
  onOpenCover: () => void;
  onOpenAutosaved: () => void;
  onOpenExternalReferences: () => void;
  onOpenFileReferences: () => void;
  onOpenFiles: () => void;
  onOpenTrash: () => void;
  text: ProjectWorkspaceText;
};

export function ProjectWorkspaceSidebar({
  activeProject,
  activeProjectDisplayName,
  activeView,
  onOpenCover,
  onOpenAutosaved,
  onOpenExternalReferences,
  onOpenFileReferences,
  onOpenFiles,
  onOpenTrash,
  text
}: ProjectWorkspaceSidebarProps) {
  return (
    <aside className="project-workspace__sidebar">
      <p className="project-sidebar-description">{activeProject.description || text.enterDescription}</p>
      <nav className="project-side-nav" aria-label={activeProjectDisplayName}>
        <div className="project-side-section-label">{text.preview}</div>
        <button className={activeView === "cover" ? "active" : undefined} type="button" onClick={onOpenCover}>
          <Icon icon="manual" />
          <span>{text.coverPage}</span>
        </button>
        <div className="project-side-section-label">{text.projectWorkspace}</div>
        <button className={activeView === "files" ? "active" : undefined} type="button" onClick={onOpenFiles}>
          <ProjectFolderIcon open size={16} />
          <span>{text.files}</span>
        </button>
        <button className={activeView === "autosaved" ? "active" : undefined} type="button" onClick={onOpenAutosaved}>
          <Icon icon="document" />
          <span>{text.autosaved}</span>
        </button>
        <div className="project-side-group">
          <span>{text.references}</span>
          <Icon aria-hidden icon="info-sign" />
        </div>
        <button className={activeView === "fileReferences" ? "active subitem" : "subitem"} type="button" onClick={onOpenFileReferences}>
          <span>{text.fileReferences}</span>
        </button>
        <button className={activeView === "externalReferences" ? "active subitem" : "subitem"} type="button" onClick={onOpenExternalReferences}>
          <span>{text.externalReferences}</span>
        </button>
        <button className={activeView === "trash" ? "active" : undefined} type="button" onClick={onOpenTrash}>
          <Icon icon="trash" />
          <span>{text.trash}</span>
        </button>
      </nav>
    </aside>
  );
}

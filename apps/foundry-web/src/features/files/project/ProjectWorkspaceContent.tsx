import { Button, HTMLTable, Icon, Spinner, Tag } from "@blueprintjs/core";
import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from "react";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord } from "../../../shared/types";
import type {
  FilesCatalogSort,
  InlineRenameSource,
  NewResourceAnchor,
  ProjectRenameTarget
} from "../catalog/filesExplorerCatalog";
import { projectFileNameClassName } from "../catalog/filesExplorerCatalog";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import {
  canRestoreProjectResource,
  projectResourceFromWorkspaceFile,
  repositoryFromProjectWorkspaceFile,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import {
  PROJECT_FILE_RENDER_BATCH_SIZE,
  ProjectFilesFilterToolbar,
  ProjectWorkspaceFileIcon,
  ProjectWorkspaceFileName
} from "./ProjectWorkspaceFileTableShared";

export type ProjectWorkspaceContentText = {
  actions: string;
  emptyFolder: string;
  emptyTrash: string;
  files: string;
  lastUpdated: string;
  name: string;
  pinned: string;
  pinnedDescription: string;
  permanentlyDeleteResource: string;
  restoreResource: string;
  status: string;
  tags: string;
  trash: string;
};

type ProjectWorkspaceContentProps = {
  creatingResource: boolean;
  allowCreateResource?: boolean;
  contentTitle?: string;
  customCreateLabel?: string;
  emptyTitle?: string;
  currentFolder: ProjectWorkspaceFile | null;
  formatDate: (value?: string) => string;
  isSqlStudioProject: boolean;
  newResourceAnchor: NewResourceAnchor;
  newResourceOpen: boolean;
  projectFiles: ProjectWorkspaceFile[];
  query: string;
  resourcesLoading: boolean;
  resourcesHasMore: boolean;
  resourcesLoadingMore: boolean;
  renderFileActions: (file: ProjectWorkspaceFile) => ReactNode;
  renderInlineRenameControl: (
    target: ProjectRenameTarget,
    source: InlineRenameSource,
    value: string,
    className: string
  ) => ReactNode;
  renderNewResourceMenu: () => ReactNode;
  selectedFileIds: Set<string>;
  selectedProjectFile: ProjectWorkspaceFile | null;
  sort: FilesCatalogSort;
  text: ProjectWorkspaceContentText;
  usesExactProjectFileTimestamps: boolean;
  onFileClick: (event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) => void;
  onCustomCreate?: () => void;
  onFileContextMenu: (event: ReactMouseEvent<HTMLTableRowElement>, file: ProjectWorkspaceFile) => void;
  onFileOpen: (file: ProjectWorkspaceFile) => void;
  onFileSelect: (file: ProjectWorkspaceFile) => void;
  onLoadMoreResources: () => Promise<void>;
  onOpenFileActions: (event: ReactMouseEvent<HTMLElement>, file: ProjectWorkspaceFile) => void;
  onQueryChange: (query: string) => void;
  onSortChange: (sort: FilesCatalogSort) => void;
  onToggleNewResourceMenu: (anchor: NewResourceAnchor) => void;
};

type ProjectCoverPageContentProps = {
  activeProject: FileExplorerRecord;
  activeProjectDisplayName: string;
  canManageProject: boolean;
  renderProjectDescription: (project: FileExplorerRecord, className?: string) => ReactNode;
  text: {
    coverPage: string;
    enterDescription: string;
  };
};

export function ProjectCoverPageContent({
  activeProject,
  activeProjectDisplayName,
  canManageProject,
  renderProjectDescription,
  text
}: ProjectCoverPageContentProps) {
  const i18n = useI18n();
  return (
    <section className="project-workspace__content project-cover-page">
      <div className="project-content-toolbar">
        <h1 className="project-content-title">{text.coverPage}</h1>
      </div>
      <article className="project-cover-page__document" aria-label={text.coverPage}>
        <header>
          <Icon icon="manual" />
          <div>
            <span>{i18n.t("files.projectOverview")}</span>
            <h2>{activeProjectDisplayName}</h2>
          </div>
        </header>
        <div className="project-cover-page__body">
          {canManageProject
            ? renderProjectDescription(activeProject, "project-cover-page__description")
            : <p>{activeProject.description || text.enterDescription}</p>}
        </div>
      </article>
    </section>
  );
}

export function ProjectWorkspaceContent({
  creatingResource,
  allowCreateResource = true,
  contentTitle,
  customCreateLabel,
  emptyTitle,
  currentFolder,
  formatDate,
  isSqlStudioProject,
  newResourceAnchor,
  newResourceOpen,
  projectFiles,
  query,
  resourcesLoading,
  resourcesHasMore,
  resourcesLoadingMore,
  renderFileActions,
  renderInlineRenameControl,
  renderNewResourceMenu,
  selectedFileIds,
  selectedProjectFile,
  sort,
  text,
  usesExactProjectFileTimestamps,
  onFileClick,
  onCustomCreate,
  onFileContextMenu,
  onFileOpen,
  onFileSelect,
  onLoadMoreResources,
  onOpenFileActions,
  onQueryChange,
  onSortChange,
  onToggleNewResourceMenu
}: ProjectWorkspaceContentProps) {
  const i18n = useI18n();
  const pinnedFiles = currentFolder ? [] : projectFiles.filter((file) => file.pinned);
  const [visibleFileCount, setVisibleFileCount] = useState(PROJECT_FILE_RENDER_BATCH_SIZE);
  const firstProjectFile = projectFiles[0];
  const projectId = firstProjectFile
    ? projectResourceFromWorkspaceFile(firstProjectFile)?.projectId
      ?? repositoryFromProjectWorkspaceFile(firstProjectFile)?.projectContext?.projectId
    : undefined;
  useEffect(() => {
    setVisibleFileCount(PROJECT_FILE_RENDER_BATCH_SIZE);
  }, [currentFolder?.id, projectId, query, sort]);
  const visibleProjectFiles = projectFiles.slice(0, visibleFileCount);

  function handleFileKeyDown(
    event: ReactKeyboardEvent<HTMLTableRowElement>,
    file: ProjectWorkspaceFile
  ) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onFileOpen(file);
    }
    if (event.key === " ") {
      event.preventDefault();
      onFileSelect(file);
    }
  }

  return (
    <section className="project-workspace__content">
      {pinnedFiles.length ? (
        <section className="project-pinned-resources" aria-labelledby="project-pinned-resources-title">
          <header>
            <span>
              <Icon icon="pin" />
              <strong id="project-pinned-resources-title">{text.pinned}</strong>
              <small>{text.pinnedDescription}</small>
            </span>
            <Tag minimal>{i18n.t("files.itemCount", { count: pinnedFiles.length })}</Tag>
          </header>
          <div className="project-pinned-resources__grid">
            {pinnedFiles.map((file) => (
              <button key={file.id} onClick={() => onFileOpen(file)} type="button">
                <ProjectWorkspaceFileIcon file={file} />
                <span>
                  <ProjectWorkspaceFileName file={file} strong />
                  <small>{usesExactProjectFileTimestamps ? file.lastUpdated : formatDate(file.lastUpdated)}</small>
                </span>
                <Icon icon="chevron-right" />
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <div className="project-content-toolbar">
        <h1 className="project-content-title">
          {currentFolder
            ? renderInlineRenameControl(
              { kind: "file", file: currentFolder },
              "content-title",
              currentFolder.name,
              "project-content-title__editable"
            )
            : contentTitle ?? text.files}
        </h1>
        <div className="row-actions">
          <Button
            disabled={!selectedProjectFile && !currentFolder}
            minimal
            rightIcon="caret-down"
            onClick={(event) => {
              const target = selectedProjectFile ?? currentFolder;
              if (target) onOpenFileActions(event, target);
            }}
          >
            {text.actions}
          </Button>
          {allowCreateResource ? <div className="project-create-anchor">
            <Button
              aria-expanded={newResourceOpen && newResourceAnchor === "toolbar"}
              aria-haspopup="dialog"
              disabled={creatingResource}
              icon="add"
              intent="success"
              rightIcon="caret-down"
              onClick={() => onToggleNewResourceMenu("toolbar")}
            >
              {i18n.t("common.new")}
            </Button>
            {newResourceOpen && newResourceAnchor === "toolbar" ? renderNewResourceMenu() : null}
          </div> : customCreateLabel && onCustomCreate ? (
            <Button icon="add" intent="success" onClick={onCustomCreate}>
              {customCreateLabel}
            </Button>
          ) : null}
        </div>
      </div>
      <ProjectFilesFilterToolbar
        query={query}
        sort={sort}
        onQueryChange={onQueryChange}
        onSortChange={onSortChange}
      />
      <div className={[
        "project-files-table-shell",
        projectFiles.length ? "" : "project-files-table-shell--empty"
      ].filter(Boolean).join(" ")}>
        <HTMLTable className="project-files-table" striped={false}>
          <thead>
            <tr>
              <th>{text.name}</th>
              <th className="project-file-updated-cell">{text.lastUpdated}</th>
              <th className="project-file-tags-cell">{text.tags}</th>
              <th aria-label={i18n.t("files.actions")}></th>
            </tr>
          </thead>
          <tbody>
            {visibleProjectFiles.map((file) => (
              <tr
                aria-selected={selectedFileIds.has(file.id)}
                className={selectedFileIds.has(file.id) ? "selected" : undefined}
                key={file.id}
                tabIndex={0}
                onClick={(event) => onFileClick(event, file)}
                onContextMenu={(event) => onFileContextMenu(event, file)}
                onDoubleClick={() => onFileOpen(file)}
                onKeyDown={(event) => handleFileKeyDown(event, file)}
              >
                <td>
                  <div className={projectFileNameClassName(file)}>
                    <ProjectWorkspaceFileIcon file={file} />
                    <ProjectWorkspaceFileName file={file} />
                    {file.pinned ? <Icon className="project-file-row-pin" icon="pin" /> : null}
                    {isSqlStudioProject && file.id === "analytics_tables" ? (
                      <Icon className="sql-studio-project-row-star" icon="star-empty" />
                    ) : null}
                  </div>
                </td>
                <td className="project-file-updated-cell">
                  {usesExactProjectFileTimestamps ? file.lastUpdated : formatDate(file.lastUpdated)}
                </td>
                <td className="project-file-tags-cell">
                  <div className="project-tags-cell">
                    {file.tags?.slice(0, 2).map((tag) => (
                      <Tag key={tag} minimal title={tag}>{tag}</Tag>
                    ))}
                    {(file.tags?.length ?? 0) > 2 ? (
                      <Tag minimal title={file.tags?.slice(2).join(", ")}>+{(file.tags?.length ?? 0) - 2}</Tag>
                    ) : null}
                  </div>
                </td>
                <td>{isSqlStudioProject ? null : renderFileActions(file)}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
        {visibleProjectFiles.length < projectFiles.length || resourcesHasMore ? (
          <div className="project-files-load-more">
            <Button
              loading={resourcesLoadingMore}
              minimal
              onClick={() => {
                if (visibleProjectFiles.length < projectFiles.length) {
                  setVisibleFileCount((count) => count + PROJECT_FILE_RENDER_BATCH_SIZE);
                  return;
                }
                void onLoadMoreResources();
              }}
            >
              {visibleProjectFiles.length < projectFiles.length
                ? i18n.t("files.showMoreFiles", { count: Math.min(PROJECT_FILE_RENDER_BATCH_SIZE, projectFiles.length - visibleProjectFiles.length) })
                : i18n.t("files.loadMoreFiles")}
            </Button>
          </div>
        ) : null}
        {resourcesLoading && !projectFiles.length ? (
          <div
            aria-label={i18n.t("common.loading")}
            className="project-files-initial-loading"
            role="status"
          >
            <Spinner size={22} />
            <span>{i18n.t("common.loading")}</span>
          </div>
        ) : null}
        {!resourcesLoading && !projectFiles.length ? (
          <div className="project-folder-empty-state" aria-live="polite">
            <div className="project-folder-empty-state__content">
              <ProjectFolderIcon className="project-folder-empty-state__icon" size={56} />
              <strong>{query.trim() ? i18n.t("files.noItems") : emptyTitle ?? text.emptyFolder}</strong>
              {allowCreateResource ? <div className="project-create-anchor project-create-anchor--empty">
                <Button
                  aria-expanded={newResourceOpen && newResourceAnchor === "empty"}
                  aria-haspopup="dialog"
                  disabled={creatingResource}
                  icon="add"
                  intent="success"
                  rightIcon="caret-down"
                  onClick={() => onToggleNewResourceMenu("empty")}
                >
                  {i18n.t("common.new")}
                </Button>
                {newResourceOpen && newResourceAnchor === "empty" ? renderNewResourceMenu() : null}
              </div> : customCreateLabel && onCustomCreate ? (
                <Button icon="add" intent="success" onClick={onCustomCreate}>
                  {customCreateLabel}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

type ProjectTrashContentProps = {
  canManageResources: boolean;
  formatDate: (value?: string) => string;
  projectFiles: ProjectWorkspaceFile[];
  query: string;
  resourcesHasMore: boolean;
  resourcesLoading: boolean;
  resourcesLoadingMore: boolean;
  restoringRepositoryId: string | null;
  restoringResourceId: string | null;
  sort: FilesCatalogSort;
  text: ProjectWorkspaceContentText;
  onDeleteResource: (file: ProjectWorkspaceFile) => void;
  onLoadMoreResources: () => Promise<void>;
  onQueryChange: (query: string) => void;
  onRestoreResource: (file: ProjectWorkspaceFile) => void;
  onSortChange: (sort: FilesCatalogSort) => void;
};

export function ProjectTrashContent({
  canManageResources,
  formatDate,
  projectFiles,
  query,
  resourcesHasMore,
  resourcesLoading,
  resourcesLoadingMore,
  restoringRepositoryId,
  restoringResourceId,
  sort,
  text,
  onDeleteResource,
  onLoadMoreResources,
  onQueryChange,
  onRestoreResource,
  onSortChange
}: ProjectTrashContentProps) {
  const i18n = useI18n();
  const [visibleFileCount, setVisibleFileCount] = useState(PROJECT_FILE_RENDER_BATCH_SIZE);
  useEffect(() => {
    setVisibleFileCount(PROJECT_FILE_RENDER_BATCH_SIZE);
  }, [query, sort]);
  const visibleProjectFiles = projectFiles.slice(0, visibleFileCount);

  return (
    <section className="project-workspace__content">
      <div className="project-content-toolbar">
        <h1 className="project-content-title">{text.trash}</h1>
      </div>
      <ProjectFilesFilterToolbar
        query={query}
        sort={sort}
        onQueryChange={onQueryChange}
        onSortChange={onSortChange}
      />
      <div className={[
        "project-files-table-shell",
        projectFiles.length ? "" : "project-files-table-shell--empty"
      ].filter(Boolean).join(" ")}>
        <HTMLTable className="project-files-table project-files-table--trash" striped={false}>
          <thead>
            <tr>
              <th>{text.name}</th>
              <th className="project-file-updated-cell">{text.lastUpdated}</th>
              <th>{text.status}</th>
              <th aria-label={i18n.t("files.actions")}></th>
            </tr>
          </thead>
          <tbody>
            {visibleProjectFiles.map((file) => {
              const resource = projectResourceFromWorkspaceFile(file);
              const repo = repositoryFromProjectWorkspaceFile(file);
              const canRestoreResource = resource ? canRestoreProjectResource(resource) : false;
              const canRestoreFile = Boolean(repo || canRestoreResource);
              const hasRemovedFilePayload = Boolean(resource?.resourceType === "upload-files" && !canRestoreResource);
              const isRestoring = Boolean(
                (resource && restoringResourceId === resource.resourceId)
                || (repo && restoringRepositoryId === repo.repoId)
              );
              return (
                <tr key={file.id}>
                  <td>
                    <div className={projectFileNameClassName(file)}>
                      <ProjectWorkspaceFileIcon file={file} />
                      <ProjectWorkspaceFileName file={file} />
                    </div>
                  </td>
                  <td className="project-file-updated-cell">{formatDate(file.lastUpdated)}</td>
                  <td>
                    <Tag intent={hasRemovedFilePayload ? "warning" : undefined} minimal>
                      {i18n.t(hasRemovedFilePayload ? "files.restoreUnavailable" : "files.resourceStatus.inTrash")}
                    </Tag>
                  </td>
                  <td className="project-trash-actions-cell">
                    <div className="project-trash-row-actions">
                      {canRestoreFile && canManageResources ? (
                        <Button
                          disabled={Boolean(restoringResourceId || restoringRepositoryId)}
                          icon="undo"
                          loading={isRestoring}
                          minimal
                          small
                          onClick={() => onRestoreResource(file)}
                        >
                          {text.restoreResource}
                        </Button>
                      ) : null}
                      {canManageResources ? (
                        <Button
                          aria-label={text.permanentlyDeleteResource}
                          disabled={Boolean(restoringResourceId || restoringRepositoryId)}
                          icon="trash"
                          intent="danger"
                          minimal
                          small
                          title={text.permanentlyDeleteResource}
                          onClick={() => onDeleteResource(file)}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </HTMLTable>
        {visibleProjectFiles.length < projectFiles.length || resourcesHasMore ? (
          <div className="project-files-load-more">
            <Button
              loading={resourcesLoadingMore}
              minimal
              onClick={() => {
                if (visibleProjectFiles.length < projectFiles.length) {
                  setVisibleFileCount((count) => count + PROJECT_FILE_RENDER_BATCH_SIZE);
                  return;
                }
                void onLoadMoreResources();
              }}
            >
              {visibleProjectFiles.length < projectFiles.length
                ? i18n.t("files.showMoreFiles", { count: Math.min(PROJECT_FILE_RENDER_BATCH_SIZE, projectFiles.length - visibleProjectFiles.length) })
                : i18n.t("files.loadMoreFiles")}
            </Button>
          </div>
        ) : null}
        {resourcesLoading && !projectFiles.length ? (
          <div
            aria-label={i18n.t("common.loading")}
            className="project-files-initial-loading"
            role="status"
          >
            <Spinner size={22} />
            <span>{i18n.t("common.loading")}</span>
          </div>
        ) : null}
        {!resourcesLoading && !projectFiles.length ? (
          <div className="project-folder-empty-state" aria-live="polite">
            <div className="project-folder-empty-state__content">
              <Icon icon="trash" />
              <strong>{query.trim() ? i18n.t("files.noItems") : text.emptyTrash}</strong>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

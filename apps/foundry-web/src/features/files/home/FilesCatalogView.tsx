import { Button, HTMLTable, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { EmptyState } from "../../../components/common";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord, FilesTab, FoundryCodeRepo } from "../../../shared/types";
import {
  filesTabIcon,
  projectRoleLabelKey,
  type FilesCatalogMode,
  type FilesCatalogSort
} from "../catalog/filesExplorerCatalog";
import { ProjectNewProjectDialog } from "../project/ProjectNewProjectDialog";

type FilesCatalogViewProps = {
  activeTab: FilesTab;
  activeTabLabel: string;
  browserSkeletonRowCount: number;
  browserVisibleRows: FileExplorerRecord[];
  catalogMode: FilesCatalogMode;
  creatingProject: boolean;
  formatBrowseLastModified: (record: FileExplorerRecord) => string;
  formatLastViewed: (value?: string) => string;
  isProjectsBrowseCatalog: boolean;
  isTrashBrowseCatalog: boolean;
  loading: boolean;
  localQuery: string;
  newProjectDescription: string;
  newProjectName: string;
  newProjectOpen: boolean;
  notice: string | null;
  onCloseNewProjectDialog: () => void;
  onLocalQueryChange: (value: string) => void;
  onNewProjectDescriptionChange: (description: string) => void;
  onNewProjectNameChange: (name: string) => void;
  onOpenCatalogTab: (tabId: FilesTab) => void;
  onOpenExploreCatalog: () => void;
  onOpenNewProjectDialog: () => void;
  onOpenRecord: (record: FileExplorerRecord) => void;
  onProjectFilterChange: (filter: "recents" | "favorites") => void;
  onSortModeChange: (sort: FilesCatalogSort) => void;
  onSubmitNewProject: (event: FormEvent<HTMLFormElement>) => void;
  onTagFilterChange: (tag: string) => void;
  onToggleFavorite: (record: FileExplorerRecord) => void;
  projectFilter: "recents" | "favorites";
  renderProjectActions: (project: FileExplorerRecord) => ReactNode;
  renderProjectDescription: (project: FileExplorerRecord) => ReactNode;
  renderProjectName: (project: FileExplorerRecord) => ReactNode;
  renderRepositoryActions: (repo: FoundryCodeRepo | null) => ReactNode;
  sortMode: FilesCatalogSort;
  tagFilter: string;
  tagOptions: string[];
  tabs: Array<{ id: FilesTab; label: string; count: number }>;
  visibleRows: FileExplorerRecord[];
};

export function FilesCatalogView({
  activeTab,
  activeTabLabel,
  browserSkeletonRowCount,
  browserVisibleRows,
  catalogMode,
  creatingProject,
  formatBrowseLastModified,
  formatLastViewed,
  isProjectsBrowseCatalog,
  isTrashBrowseCatalog,
  loading,
  localQuery,
  newProjectDescription,
  newProjectName,
  newProjectOpen,
  notice,
  onCloseNewProjectDialog,
  onLocalQueryChange,
  onNewProjectDescriptionChange,
  onNewProjectNameChange,
  onOpenCatalogTab,
  onOpenExploreCatalog,
  onOpenNewProjectDialog,
  onOpenRecord,
  onProjectFilterChange,
  onSortModeChange,
  onSubmitNewProject,
  onTagFilterChange,
  onToggleFavorite,
  projectFilter,
  renderProjectActions,
  renderProjectDescription,
  renderProjectName,
  renderRepositoryActions,
  sortMode,
  tagFilter,
  tagOptions,
  tabs,
  visibleRows
}: FilesCatalogViewProps) {
  const i18n = useI18n();
  const isExploreCatalog = catalogMode === "explore";
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const handlersRef = useRef({
    onOpenCatalogTab,
    onOpenExploreCatalog
  });
  handlersRef.current = {
    onOpenCatalogTab,
    onOpenExploreCatalog
  };
  const contextMenu = false;
  const contextActions = useMemo(() => (
    <div className="files-tabs files-tabs--topbar" role="tablist">
      {tabs.map((tab) => (
        <button aria-selected={!isExploreCatalog && activeTab === tab.id}
          className={!isExploreCatalog && activeTab === tab.id ? "active" : ""}
          key={tab.id} onClick={() => handlersRef.current.onOpenCatalogTab(tab.id)} role="tab" type="button">
          <Icon icon={filesTabIcon(tab.id) as never} /><span>{tab.label}</span>
        </button>
      ))}
    </div>
  ), [activeTab, i18n, isExploreCatalog, tabs]);

  useProductContextMenu(contextMenu);
  useProductContextCrumb(null);
  useProductContextActions(contextActions);
  const noticeTag = notice ? (
    <span className="files-notice-tag" role="status">
      <Icon icon="warning-sign" />
      <span>{notice}</span>
    </span>
  ) : null;

  useEffect(() => {
    const activeRows = isExploreCatalog ? visibleRows : browserVisibleRows;
    if (selectedRowId && !activeRows.some((row) => row.id === selectedRowId)) {
      setSelectedRowId(null);
    }
  }, [browserVisibleRows, isExploreCatalog, selectedRowId, visibleRows]);

  function canOpenRow(row: FileExplorerRecord) {
    return row.kind !== "project" || !isTrashBrowseCatalog;
  }

  function handleRowSelect(row: FileExplorerRecord) {
    setSelectedRowId(row.id);
  }

  function handleRowDoubleClick(row: FileExplorerRecord) {
    if (canOpenRow(row)) onOpenRecord(row);
  }

  function handleRowKeyDown(event: ReactKeyboardEvent<HTMLTableRowElement>, row: FileExplorerRecord) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" && canOpenRow(row)) {
      event.preventDefault();
      onOpenRecord(row);
    }
    if (event.key === " ") {
      event.preventDefault();
      handleRowSelect(row);
    }
  }

  return (
    <div className="files-home-shell">
      <div className={isExploreCatalog ? "files-page" : "files-page files-page--browse"}>
        {isExploreCatalog ? (
          <>
            <div className="files-hero">
              <h1>{i18n.t("files.exploreAll")}</h1>
              <InputGroup
                className="files-search"
                leftIcon="search"
                placeholder={i18n.t("files.searchPlaceholder")}
                value={localQuery}
                onChange={(event) => onLocalQueryChange(event.currentTarget.value)}
              />
            </div>

            <div className="files-list-header">
              <div className="files-project-tabs">
                <strong>{activeTab === "projects" ? i18n.t("files.yourProjects") : activeTabLabel}</strong>
                {activeTab === "projects" ? (
                  <>
                    <button className={projectFilter === "recents" ? "active" : ""} onClick={() => onProjectFilterChange("recents")} type="button">
                      {i18n.t("files.recents")}
                    </button>
                    <button className={projectFilter === "favorites" ? "active" : ""} onClick={() => onProjectFilterChange("favorites")} type="button">
                      {i18n.t("files.favorites")}
                    </button>
                  </>
                ) : null}
                {loading ? <Spinner size={14} /> : null}
                {noticeTag}
              </div>
              <div className="row-actions">
                <Button className="files-view-all-button" minimal onClick={() => onOpenCatalogTab("projects")}>
                  {i18n.t("files.viewAllProjects")}
                </Button>
                <Button className="files-new-project-button" icon="add" intent="success" onClick={onOpenNewProjectDialog}>
                  {i18n.t("files.newProject")}
                </Button>
              </div>
            </div>

            <div className="files-table-shell">
              <HTMLTable className="files-table" striped={false}>
                <thead>
                  <tr>
                    <th>{i18n.t("files.name")}</th>
                    
                    <th>{i18n.t("files.role")}</th>
                    <th>{i18n.t("files.lastViewed")}</th>
                    <th>{i18n.t("files.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <tr
                      aria-selected={selectedRowId === row.id}
                      className={selectedRowId === row.id ? "is-selected" : undefined}
                      key={row.id}
                      tabIndex={0}
                      onClick={() => handleRowSelect(row)}
                      onDoubleClick={() => handleRowDoubleClick(row)}
                      onKeyDown={(event) => handleRowKeyDown(event, row)}
                      onMouseDown={() => handleRowSelect(row)}
                    >
                      <td>
                        <div className="files-name-cell">
                          <Icon icon={row.icon as never} />
                          <span>
                            {row.kind === "project" ? renderProjectName(row) : <strong>{row.name}</strong>}
                            {row.kind === "project"
                              ? renderProjectDescription(row)
                              : <small>{row.description || i18n.t("files.noDescription")}</small>}
                          </span>
                          <button
                            aria-label={i18n.t(row.favorite ? "files.unfavorite" : "files.favorite")}
                            className={row.favorite ? "files-star active" : "files-star"}
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleFavorite(row);
                            }}
                            type="button"
                          >
                            <Icon icon={row.favorite ? "star" : "star-empty"} />
                          </button>
                          {row.localDraft ? <Tag minimal intent="warning">{i18n.t("status.draft")}</Tag> : null}
                          {row.stats?.slice(0, 3).map((stat) => <Tag key={stat} minimal>{stat}</Tag>)}
                        </div>
                      </td>
                      
                      <td>{i18n.t(projectRoleLabelKey(row.role))}</td>
                      <td>{formatLastViewed(row.lastViewed)}</td>
                      <td>
                        {row.kind === "repository"
                          ? renderRepositoryActions(row.payload as FoundryCodeRepo)
                          : row.kind === "project"
                            ? renderProjectActions(row)
                            : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
              {!visibleRows.length ? (
                <EmptyState title={i18n.t("files.noProjects")} description={i18n.t("files.noProjectsDescription")} />
              ) : null}
            </div>
          </>
        ) : (
          <section className="files-browser">
            <div className="files-browser__header">
              <div className="files-browser__title">
                <h1>{activeTabLabel}</h1>
                {noticeTag}
              </div>
              {isProjectsBrowseCatalog ? (
                <Button className="files-new-project-button" icon="add" intent="success" onClick={onOpenNewProjectDialog}>
                  {i18n.t("files.newProject")}
                </Button>
              ) : null}
            </div>

            <div className="files-browser__toolbar">
              <InputGroup
                className="files-browser-search"
                leftIcon="search"
                placeholder={i18n.t("files.searchProjectsPlaceholder")}
                value={localQuery}
                onChange={(event) => onLocalQueryChange(event.currentTarget.value)}
              />
              <div className="files-browser-filters" aria-label={i18n.t("files.filters")}>
                {tagOptions.length ? (
                  <select
                    aria-label={i18n.t("files.tags")}
                    value={tagFilter}
                    onChange={(event) => onTagFilterChange(event.currentTarget.value)}
                  >
                    <option value="all">{i18n.t("common.all")} · {i18n.t("files.tags")}</option>
                    {tagOptions.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                  </select>
                ) : null}
                <select
                  aria-label={i18n.t("files.lastModified")}
                  value={sortMode}
                  onChange={(event) => onSortModeChange(event.currentTarget.value as FilesCatalogSort)}
                >
                  <option value="updated-desc">{i18n.t("files.lastModified")} ↓</option>
                  <option value="updated-asc">{i18n.t("files.lastModified")} ↑</option>
                  <option value="name-asc">{i18n.t("files.name")} A–Z</option>
                  <option value="name-desc">{i18n.t("files.name")} Z–A</option>
                </select>
              </div>
            </div>

            <div className="files-table-shell files-table-shell--browser">
              <HTMLTable className="files-table files-browser-table" striped={false}>
                <thead>
                  <tr>
                    <th>{i18n.t("files.name")} <Icon icon="sort" /></th>
                    <th aria-label={i18n.t("files.views")}></th>
                    <th>{i18n.t("files.lastModified")} <Icon icon="sort" /></th>
                    <th>{i18n.t("files.tags")}</th>
                    
                    <th>{i18n.t("files.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {browserVisibleRows.map((row) => (
                    <tr
                      aria-selected={selectedRowId === row.id}
                      className={selectedRowId === row.id ? "is-selected" : undefined}
                      key={row.id}
                      tabIndex={0}
                      onClick={() => handleRowSelect(row)}
                      onDoubleClick={() => handleRowDoubleClick(row)}
                      onKeyDown={(event) => handleRowKeyDown(event, row)}
                      onMouseDown={() => handleRowSelect(row)}
                    >
                      <td>
                        <div className="files-browser-name-cell">
                          <Icon icon={row.icon as never} />
                          <span>
                            {row.kind === "project" ? renderProjectName(row) : <strong>{row.name}</strong>}
                            {row.kind === "project"
                              ? renderProjectDescription(row)
                              : <small>{row.description || i18n.t("files.noDescription")}</small>}
                          </span>
                          <button
                            aria-label={i18n.t(row.favorite ? "files.unfavorite" : "files.favorite")}
                            className={row.favorite ? "files-star active" : "files-star"}
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleFavorite(row);
                            }}
                            type="button"
                          >
                            <Icon icon={row.favorite ? "star" : "star-empty"} />
                          </button>
                        </div>
                      </td>
                      <td className="files-browser-count-cell" aria-label={i18n.t("common.notReported")}>—</td>
                      <td>{formatBrowseLastModified(row)}</td>
                      <td>{row.stats?.slice(0, 2).map((stat) => <Tag key={stat} minimal>{stat}</Tag>)}</td>
                      
                      <td className="files-browser-history-cell">
                        {row.kind === "repository"
                          ? renderRepositoryActions(row.payload as FoundryCodeRepo)
                          : row.kind === "project"
                            ? renderProjectActions(row)
                            : <Icon icon="history" />}
                      </td>
                    </tr>
                  ))}
                  {Array.from({ length: browserSkeletonRowCount }, (_, index) => (
                    <tr aria-hidden="true" className="files-browser-skeleton-row" key={`project-skeleton-${index}`}>
                      <td><span className="files-browser-skeleton files-browser-skeleton--name" /></td>
                      <td></td>
                      <td><span className="files-browser-skeleton files-browser-skeleton--modified" /></td>
                      <td><span className="files-browser-skeleton files-browser-skeleton--tags" /></td>
                      
                      <td></td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
              {!browserVisibleRows.length && browserSkeletonRowCount === 0 ? (
                <EmptyState
                  title={i18n.t(isTrashBrowseCatalog ? "files.emptyProjectTrash" : "files.noProjects")}
                  description={i18n.t(isTrashBrowseCatalog ? "files.emptyProjectTrashDescription" : "files.noProjectsDescription")}
                />
              ) : null}
            </div>
          </section>
        )}
      </div>

      {newProjectOpen ? (
        <ProjectNewProjectDialog
          busy={creatingProject}
          description={newProjectDescription}
          name={newProjectName}
          onClose={onCloseNewProjectDialog}
          onDescriptionChange={onNewProjectDescriptionChange}
          onNameChange={onNewProjectNameChange}
          onSubmit={onSubmitNewProject}
        />
      ) : null}
    </div>
  );
}

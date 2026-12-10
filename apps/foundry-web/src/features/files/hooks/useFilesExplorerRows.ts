import { useMemo } from "react";
import { type I18nApi } from "../../../i18n";
import { runtimeAssetPackName } from "../../../shared/runtime-ui";
import type {
  FileExplorerRecord,
  FilesTab,
  FoundryCodeRepo,
  FoundryData,
  PlatformProjectRecord
} from "../../../shared/types";
import { matchesQuery } from "../../../shared/utils";
import {
  dedupeFileExplorerRecordsById,
  isTrashVisibleProjectRecord,
  isUserVisibleProjectRecord,
  projectRecordFromFileRecord,
  projectRecordToFileRecord
} from "../model/filesProjectModel";
import { type FilesCatalogMode, type FilesCatalogSort } from "../catalog/filesExplorerCatalog";

type UseFilesExplorerRowsOptions = {
  activeTab: FilesTab;
  archivedProjects: PlatformProjectRecord[];
  catalogMode: FilesCatalogMode;
  data: FoundryData;
  favoriteIds: Set<string>;
  i18n: I18nApi;
  localQuery: string;
  persistedProjects: PlatformProjectRecord[];
  projectContext: FileExplorerRecord | null;
  projectFilter: "recents" | "favorites";
  query: string;
  repos: FoundryCodeRepo[];
  sortMode: FilesCatalogSort;
  tagFilter: string;
};

export function filterAndSortFileExplorerRows(
  rows: readonly FileExplorerRecord[],
  options: {
    projectFilter: "recents" | "favorites";
    query: string;
    sortMode: FilesCatalogSort;
    tagFilter: string;
    filterFavorites: boolean;
  }
): FileExplorerRecord[] {
  const filtered = rows.filter((row) =>
    (options.tagFilter === "all" || Boolean(row.stats?.includes(options.tagFilter)))
    && (!options.filterFavorites || options.projectFilter !== "favorites" || row.favorite)
    && matchesQuery(options.query, row)
  );
  if (options.sortMode === "name-asc") return filtered.sort((left, right) => left.name.localeCompare(right.name));
  if (options.sortMode === "name-desc") return filtered.sort((left, right) => right.name.localeCompare(left.name));
  const timedRows = filtered.map((row, index) => ({
    index,
    row,
    time: row.lastViewed ? Date.parse(row.lastViewed) || 0 : 0
  }));
  timedRows.sort((left, right) => (
    (options.sortMode === "updated-asc" ? left.time - right.time : right.time - left.time)
    || left.index - right.index
  ));
  return timedRows.map(({ row }) => row);
}

export function useFilesExplorerRows({
  activeTab,
  archivedProjects,
  catalogMode,
  data,
  favoriteIds,
  i18n,
  localQuery,
  persistedProjects,
  projectContext,
  projectFilter,
  query,
  repos,
  sortMode,
  tagFilter
}: UseFilesExplorerRowsOptions) {
  const projectRows = useMemo<FileExplorerRecord[]>(() => {
    const decorateProject = (project: FileExplorerRecord): FileExplorerRecord => ({
      ...project,
      favorite: favoriteIds.has(project.id)
    });
    return dedupeFileExplorerRecordsById([
      ...persistedProjects
        .filter(isUserVisibleProjectRecord)
        .map((project) => decorateProject(projectRecordToFileRecord(project)))
    ]);
  }, [favoriteIds, persistedProjects]);

  const catalogProjectRows = projectRows;

  const archivedProjectRows = useMemo<FileExplorerRecord[]>(() => (
    dedupeFileExplorerRecordsById(
      archivedProjects
        .filter(isTrashVisibleProjectRecord)
        .map((project) => ({
          ...projectRecordToFileRecord(project),
          favorite: favoriteIds.has(project.projectId)
        }))
    )
  ), [archivedProjects, favoriteIds]);

  const repositoryRows = useMemo<FileExplorerRecord[]>(() => repos.map((repo) => ({
    id: `repo-${repo.repoId}`,
    kind: "repository",
    name: repo.name,
    description: repo.description ?? repo.root,
    role: repo.managed ? "owner" : "member",
    lastViewed: repo.updatedAt,
    icon: "code",
    section: "code",
    stats: [
      repo.branch,
      repo.kind ?? repo.templateId ?? "repository",
      repo.languages.join(", ") || i18n.t("common.notReported"),
      repo.managed ? i18n.t("status.writeCapable") : i18n.t("status.readOnly")
    ],
    favorite: favoriteIds.has(`repo-${repo.repoId}`),
    payload: repo
  })), [ favoriteIds, i18n, repos]);

  const sharedRows = useMemo<FileExplorerRecord[]>(
    () => [
      ...projectRows.filter((project) => project.role === "member"),
      ...repositoryRows.filter((repo) => repo.role === "member")
    ],
    [projectRows, repositoryRows]
  );
  const ownedRepositoryRows = useMemo(() => repositoryRows.filter((repo) => repo.role === "owner"), [repositoryRows]);
  const rowsByTab = useMemo<Record<FilesTab, FileExplorerRecord[]>>(() => ({
    projects: catalogProjectRows,
    files: ownedRepositoryRows,
    shared: sharedRows,
    trash: archivedProjectRows
  }), [archivedProjectRows, catalogProjectRows, ownedRepositoryRows, sharedRows]);
  const searchText = [query, localQuery].filter(Boolean).join(" ");
  const isExploreCatalog = catalogMode === "explore";
  const isProjectsBrowseCatalog = catalogMode === "browse" && activeTab === "projects";
  const isTrashBrowseCatalog = catalogMode === "browse" && activeTab === "trash";
  const visibleRowSource = useMemo(() => activeTab === "projects"
    ? isExploreCatalog
      ? projectRows
      : rowsByTab.projects
    : rowsByTab[activeTab], [activeTab, isExploreCatalog, projectRows, rowsByTab]);
  const tagOptions = useMemo(() => Array.from(new Set(
    visibleRowSource.flatMap((row) => row.stats ?? []).filter(Boolean)
  )).sort((left, right) => left.localeCompare(right)), [visibleRowSource]);
  const visibleRows = useMemo(() => filterAndSortFileExplorerRows(visibleRowSource, {
    filterFavorites: activeTab === "projects",
    projectFilter,
    query: searchText,
    sortMode,
    tagFilter
  }), [activeTab, projectFilter, searchText, sortMode, tagFilter, visibleRowSource]);
  const tabs = useMemo<Array<{ id: FilesTab; label: string; count: number }>>(() => [
    { id: "projects", label: i18n.t("files.projects"), count: catalogProjectRows.length },
    { id: "shared", label: i18n.t("files.sharedWithYou"), count: sharedRows.length },
    { id: "trash", label: i18n.t("files.trash"), count: archivedProjectRows.length }
  ], [archivedProjectRows.length, catalogProjectRows.length, i18n, sharedRows.length]);
  const activeTabLabel = tabs.find((tab) => tab.id === activeTab)?.label ?? i18n.t("files.projects");
  const activeProject = projectContext ? catalogProjectRows.find((project) => project.id === projectContext.id) ?? projectContext : null;

  return {
    activePlatformProject: projectRecordFromFileRecord(activeProject),
    activeProject,
    activeProjectId: activeProject?.id,
    activeTabLabel,
    browserSkeletonRowCount: 0,
    browserVisibleRows: visibleRows,
    isTrashBrowseCatalog,
    isProjectsBrowseCatalog,
    tagOptions,
    tabs,
    visibleRows
  };
}

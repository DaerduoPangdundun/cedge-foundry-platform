import { useMemo } from "react";
import { type I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeRepo,
  PlatformProjectResourceRecord
} from "../../../shared/types";
import {
  projectRepositoriesToWorkspaceFiles,
  projectResourcesToWorkspaceFiles,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import {
  canManageProjectResources,
  type FilesCatalogSort
} from "../catalog/filesExplorerCatalog";
import { useProjectApplicationEntries } from "./useProjectApplicationEntries";

function workspaceFileUpdatedTime(file: ProjectWorkspaceFile): number {
  if (!file.lastUpdated) return 0;
  const time = Date.parse(file.lastUpdated);
  return Number.isFinite(time) ? time : 0;
}

export function filterAndSortProjectWorkspaceFiles(
  files: readonly ProjectWorkspaceFile[],
  query: string,
  sort: FilesCatalogSort
): ProjectWorkspaceFile[] {
  const terms = query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter(Boolean);
  const filtered = terms.length
    ? files.filter((file) => {
      const searchable = [
        file.name,
        file.kind,
        ...(file.tags ?? [])
      ].join("\u001f").toLocaleLowerCase();
      return terms.every((term) => searchable.includes(term));
    })
    : [...files];
  if (sort === "name-asc") {
    return filtered.sort((left, right) => left.name.localeCompare(right.name));
  }
  if (sort === "name-desc") {
    return filtered.sort((left, right) => right.name.localeCompare(left.name));
  }
  const timed = filtered.map((file, index) => ({
    file,
    index,
    updatedAt: workspaceFileUpdatedTime(file)
  }));
  timed.sort((left, right) => (
    (sort === "updated-asc"
      ? left.updatedAt - right.updatedAt
      : right.updatedAt - left.updatedAt)
    || left.index - right.index
  ));
  return timed.map(({ file }) => file);
}

type UseProjectWorkspaceFilesOptions = {
  activeProject: FileExplorerRecord | null;
  archivedProjectResources: Record<string, PlatformProjectResourceRecord[]>;
  archivedRepos: FoundryCodeRepo[];
  currentFolderId: string | null;
  i18n: I18nApi;
  projectResources: Record<string, PlatformProjectResourceRecord[]>;
  repos: FoundryCodeRepo[];
};

export function useProjectWorkspaceFiles({
  activeProject,
  archivedProjectResources,
  archivedRepos,
  currentFolderId,
  i18n,
  projectResources,
  repos
}: UseProjectWorkspaceFilesOptions) {
  const applicationEntries = useProjectApplicationEntries(activeProject?.id, activeProject ? projectResources[activeProject.id] ?? [] : []);
  const allProjectFiles = useMemo<ProjectWorkspaceFile[]>(() => {
    if (!activeProject) return [];
    const persistedProjectResources = projectResourcesToWorkspaceFiles(projectResources[activeProject.id] ?? [], i18n.t("status.draft"))
      .map(file => {
        const applicationEntry = applicationEntries.get(file.id);
        return applicationEntry ? { ...file, name: (file.payload as PlatformProjectResourceRecord).name, icon: "application", applicationEntry } : file;
      });
    const projectRepoResources = projectRepositoriesToWorkspaceFiles(activeProject, repos);
    return [...persistedProjectResources, ...projectRepoResources];
  }, [activeProject, i18n, projectResources, repos, applicationEntries]);

  const archivedProjectFiles = useMemo<ProjectWorkspaceFile[]>(() => {
    if (!activeProject) return [];
    return [
      ...projectResourcesToWorkspaceFiles(archivedProjectResources[activeProject.id] ?? [], i18n.t("status.draft")),
      ...projectRepositoriesToWorkspaceFiles(activeProject, archivedRepos)
    ].sort((left, right) => workspaceFileUpdatedTime(right) - workspaceFileUpdatedTime(left));
  }, [activeProject, archivedProjectResources, archivedRepos, i18n]);

  const projectFolderById = useMemo(() => {
    const folders = new Map<string, ProjectWorkspaceFile>();
    for (const file of allProjectFiles) {
      if (file.kind === "folder") folders.set(file.id, file);
    }
    return folders;
  }, [allProjectFiles]);
  const currentFolder = currentFolderId ? projectFolderById.get(currentFolderId) ?? null : null;
  const currentFolderPath = useMemo(() => {
    const path: ProjectWorkspaceFile[] = [];
    const seen = new Set<string>();
    let folder = currentFolder;
    while (folder && !seen.has(folder.id)) {
      path.unshift(folder);
      seen.add(folder.id);
      folder = folder.parentId ? projectFolderById.get(folder.parentId) ?? null : null;
    }
    return path;
  }, [currentFolder, projectFolderById]);
  const projectFiles = useMemo(
    () => allProjectFiles.filter((file) => (file.parentId ?? null) === currentFolderId),
    [allProjectFiles, currentFolderId]
  );

  return {
    activeProjectDisplayName: activeProject?.name ?? "",
    archivedProjectFiles,
    canManageActiveProjectResources: canManageProjectResources(activeProject),
    currentFolder,
    currentFolderPath,
    displayedProjectFiles: allProjectFiles,
    projectFolderById,
    projectFiles
  };
}

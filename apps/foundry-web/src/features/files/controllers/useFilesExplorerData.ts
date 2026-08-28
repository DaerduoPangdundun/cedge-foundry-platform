import { useEffect, useRef, useState } from "react";
import { apiGet } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  CodeRepositoriesResponse,
  FoundryCodeRepo,
  FoundryCodeWorkspaceResponse,
  PlatformProjectListResponse,
  PlatformProjectRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeListResponse
} from "../../../shared/types";
import {
  isUserVisibleProjectRecord,
  newResourceItems,
  newResourceItemsFromRegistry,
  type NewResourceItem
} from "../model/filesProjectModel";

type UseFilesExplorerDataOptions = {
  activeProjectId?: string | null;
  i18n: I18nApi;
  onProjectsLoaded?: (projects: PlatformProjectRecord[]) => void;
};

const FILES_PROJECT_RESOURCE_PAGE_LIMIT = 100;

export type ProjectResourceCollection = {
  placement: Exclude<PlatformProjectResourcePlacement, "files">;
  referenceKind?: "file" | "external";
};

export function projectResourceCollectionKey(
  projectId: string,
  collection: ProjectResourceCollection
): string {
  return `${projectId}\u0000${collection.placement}\u0000${collection.referenceKind ?? ""}`;
}

export function useFilesExplorerData({
  activeProjectId,
  i18n,
  onProjectsLoaded
}: UseFilesExplorerDataOptions) {
  const [workspace, setWorkspace] = useState<FoundryCodeWorkspaceResponse | null>(null);
  const [repos, setRepos] = useState<FoundryCodeRepo[]>([]);
  const [archivedRepos, setArchivedRepos] = useState<FoundryCodeRepo[]>([]);
  const [persistedProjects, setPersistedProjects] = useState<PlatformProjectRecord[]>([]);
  const [archivedProjects, setArchivedProjects] = useState<PlatformProjectRecord[]>([]);
  const [projectResources, setProjectResources] = useState<Record<string, PlatformProjectResourceRecord[]>>({});
  const [projectResourceLoading, setProjectResourceLoading] = useState<Record<string, boolean>>({});
  const [projectResourceNextCursor, setProjectResourceNextCursor] = useState<Record<string, string | null>>({});
  const [projectResourceLoadingMore, setProjectResourceLoadingMore] = useState<Record<string, boolean>>({});
  const [projectResourceCollections, setProjectResourceCollections] = useState<Record<string, PlatformProjectResourceRecord[]>>({});
  const [projectResourceCollectionLoading, setProjectResourceCollectionLoading] = useState<Record<string, boolean>>({});
  const [projectResourceCollectionNextCursor, setProjectResourceCollectionNextCursor] = useState<Record<string, string | null>>({});
  const [projectResourceCollectionLoadingMore, setProjectResourceCollectionLoadingMore] = useState<Record<string, boolean>>({});
  const [archivedProjectResources, setArchivedProjectResources] = useState<Record<string, PlatformProjectResourceRecord[]>>({});
  const [archivedProjectResourceLoading, setArchivedProjectResourceLoading] = useState<Record<string, boolean>>({});
  const [archivedProjectResourceLoadingMore, setArchivedProjectResourceLoadingMore] = useState<Record<string, boolean>>({});
  const [archivedProjectResourceNextCursor, setArchivedProjectResourceNextCursor] = useState<Record<string, string | null>>({});
  const [resourceTypeItems, setResourceTypeItems] = useState<NewResourceItem[]>(newResourceItems);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const projectResourceRequestsRef = useRef(new Map<string, Promise<void>>());
  const archivedProjectResourceRequestsRef = useRef(new Map<string, Promise<void>>());
  const repositoryRequestsRef = useRef(new Map<string, Promise<void>>());
  const loadedRepositoryProjectIdsRef = useRef(new Set<string>());
  const activeProjectIdRef = useRef(activeProjectId ?? null);
  activeProjectIdRef.current = activeProjectId ?? null;

  async function loadFilesWorkspace() {
    setLoading(true);
    setNotice(null);
    const reportSecondaryLoadFailure = (err: unknown) => {
      setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    };
    void apiGet<FoundryCodeWorkspaceResponse>("/api/code/workspaces")
      .then(setWorkspace)
      .catch(reportSecondaryLoadFailure);
    void apiGet<PlatformProjectListResponse>("/api/projects?status=archived")
      .then((result) => setArchivedProjects(result.items))
      .catch(reportSecondaryLoadFailure);
    void apiGet<PlatformProjectResourceTypeListResponse>("/api/projects/resource-types")
      .then((result) => setResourceTypeItems(newResourceItemsFromRegistry(result)))
      .catch(() => setResourceTypeItems(newResourceItems));
    try {
      const projectResult = await apiGet<PlatformProjectListResponse>("/api/projects");
      setPersistedProjects(projectResult.items);
      onProjectsLoaded?.(projectResult.items);
      // Repository discovery is project-scoped. Loading it for every project here
      // turns the catalog into an N+1 request fan-out as the organization grows.
      // The active project is loaded immediately; catalog rows prefetch on intent.
      const activeRepositoryProjectId = repositoryProjectIdForInitialLoad(
        activeProjectId,
        projectResult.items
      );
      if (activeRepositoryProjectId) {
        void loadProjectRepositories(activeRepositoryProjectId);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    } finally {
      setLoading(false);
    }
  }

  function loadProjectRepositories(projectId: string): Promise<void> {
    if (loadedRepositoryProjectIdsRef.current.has(projectId)) return Promise.resolve();
    const existing = repositoryRequestsRef.current.get(projectId);
    if (existing) return existing;
    const request = apiGet<CodeRepositoriesResponse>(
      withProjectIdQuery("/api/code/repos?includeArchived=true", projectId)
    ).then((result) => {
      const active = result.repos.filter((repo) => repo.status !== "archived");
      const archived = result.repos.filter((repo) => repo.status === "archived");
      setRepos((current) => [
        ...current.filter((repo) => (repo.projectId ?? repo.projectContext?.projectId) !== projectId),
        ...active
      ]);
      setArchivedRepos((current) => [
        ...current.filter((repo) => (repo.projectId ?? repo.projectContext?.projectId) !== projectId),
        ...archived
      ]);
      loadedRepositoryProjectIdsRef.current.add(projectId);
    }).catch((err) => {
      setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    }).finally(() => {
      repositoryRequestsRef.current.delete(projectId);
    });
    repositoryRequestsRef.current.set(projectId, request);
    return request;
  }

  async function refreshResourceTypeItems() {
    const resourceTypeResult = await apiGet<PlatformProjectResourceTypeListResponse>("/api/projects/resource-types").catch(() => null);
    setResourceTypeItems(newResourceItemsFromRegistry(resourceTypeResult));
  }

  function loadProjectResources(projectId: string): Promise<void> {
    const existing = projectResourceRequestsRef.current.get(projectId);
    if (existing) return existing;
    const request = (async () => {
      setProjectResourceLoading((current) => ({ ...current, [projectId]: true }));
      try {
        if (!projectResources[projectId]) {
          const page = await loadFilesProjectResourceDirectory(projectId);
          setProjectResources((current) => current[projectId]
            ? current
            : { ...current, [projectId]: page.items }
          );
          setProjectResourceNextCursor((current) => ({
            ...current,
            [projectId]: page.page.nextCursor ?? null
          }));
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setProjectResourceLoading((current) => ({ ...current, [projectId]: false }));
        projectResourceRequestsRef.current.delete(projectId);
      }
    })();
    projectResourceRequestsRef.current.set(projectId, request);
    return request;
  }

  function loadMoreProjectResources(projectId: string): Promise<void> {
    const cursor = projectResourceNextCursor[projectId];
    if (!cursor) return Promise.resolve();
    const existing = projectResourceRequestsRef.current.get(projectId);
    if (existing) return existing;
    const request = (async () => {
      setProjectResourceLoadingMore((current) => ({ ...current, [projectId]: true }));
      try {
        const page = await loadFilesProjectResourceDirectory(projectId, undefined, cursor);
        setProjectResources((current) => ({
          ...current,
          [projectId]: mergeProjectResourcePages(current[projectId] ?? [], page.items)
        }));
        setProjectResourceNextCursor((current) => ({
          ...current,
          [projectId]: page.page.nextCursor ?? null
        }));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setProjectResourceLoadingMore((current) => ({ ...current, [projectId]: false }));
        projectResourceRequestsRef.current.delete(projectId);
      }
    })();
    projectResourceRequestsRef.current.set(projectId, request);
    return request;
  }

  function loadProjectResourceCollection(
    projectId: string,
    collection: ProjectResourceCollection
  ): Promise<void> {
    const key = projectResourceCollectionKey(projectId, collection);
    if (projectResourceCollections[key]) return Promise.resolve();
    const existing = projectResourceRequestsRef.current.get(key);
    if (existing) return existing;
    const request = (async () => {
      setProjectResourceCollectionLoading((current) => ({ ...current, [key]: true }));
      try {
        const page = await loadFilesProjectResourceDirectory(
          projectId,
          undefined,
          undefined,
          collection.placement,
          collection.referenceKind
        );
        setProjectResourceCollections((current) => current[key]
          ? current
          : { ...current, [key]: page.items }
        );
        setProjectResourceCollectionNextCursor((current) => ({
          ...current,
          [key]: page.page.nextCursor ?? null
        }));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setProjectResourceCollectionLoading((current) => ({ ...current, [key]: false }));
        projectResourceRequestsRef.current.delete(key);
      }
    })();
    projectResourceRequestsRef.current.set(key, request);
    return request;
  }

  function loadMoreProjectResourceCollection(
    projectId: string,
    collection: ProjectResourceCollection
  ): Promise<void> {
    const key = projectResourceCollectionKey(projectId, collection);
    const cursor = projectResourceCollectionNextCursor[key];
    if (!cursor) return Promise.resolve();
    const existing = projectResourceRequestsRef.current.get(key);
    if (existing) return existing;
    const request = (async () => {
      setProjectResourceCollectionLoadingMore((current) => ({ ...current, [key]: true }));
      try {
        const page = await loadFilesProjectResourceDirectory(
          projectId,
          undefined,
          cursor,
          collection.placement,
          collection.referenceKind
        );
        setProjectResourceCollections((current) => ({
          ...current,
          [key]: mergeProjectResourcePages(current[key] ?? [], page.items)
        }));
        setProjectResourceCollectionNextCursor((current) => ({
          ...current,
          [key]: page.page.nextCursor ?? null
        }));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setProjectResourceCollectionLoadingMore((current) => ({ ...current, [key]: false }));
        projectResourceRequestsRef.current.delete(key);
      }
    })();
    projectResourceRequestsRef.current.set(key, request);
    return request;
  }

  function loadArchivedProjectResources(projectId: string): Promise<void> {
    if (archivedProjectResources[projectId]) return Promise.resolve();
    const existing = archivedProjectResourceRequestsRef.current.get(projectId);
    if (existing) return existing;
    const request = (async () => {
      setArchivedProjectResourceLoading((current) => ({ ...current, [projectId]: true }));
      try {
          const page = await loadFilesProjectResourceDirectory(projectId, "archived");
        setArchivedProjectResources((current) => current[projectId]
          ? current
          : { ...current, [projectId]: page.items }
        );
        setArchivedProjectResourceNextCursor((current) => ({
          ...current,
          [projectId]: page.page.nextCursor ?? null
        }));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setArchivedProjectResourceLoading((current) => ({ ...current, [projectId]: false }));
        archivedProjectResourceRequestsRef.current.delete(projectId);
      }
    })();
    archivedProjectResourceRequestsRef.current.set(projectId, request);
    return request;
  }

  function loadMoreArchivedProjectResources(projectId: string): Promise<void> {
    const cursor = archivedProjectResourceNextCursor[projectId];
    if (!cursor) return Promise.resolve();
    const existing = archivedProjectResourceRequestsRef.current.get(projectId);
    if (existing) return existing;
    const request = (async () => {
      setArchivedProjectResourceLoadingMore((current) => ({ ...current, [projectId]: true }));
      try {
        const page = await loadFilesProjectResourceDirectory(projectId, "archived", cursor);
        setArchivedProjectResources((current) => ({
          ...current,
          [projectId]: mergeProjectResourcePages(current[projectId] ?? [], page.items)
        }));
        setArchivedProjectResourceNextCursor((current) => ({
          ...current,
          [projectId]: page.page.nextCursor ?? null
        }));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      } finally {
        setArchivedProjectResourceLoadingMore((current) => ({ ...current, [projectId]: false }));
        archivedProjectResourceRequestsRef.current.delete(projectId);
      }
    })();
    archivedProjectResourceRequestsRef.current.set(projectId, request);
    return request;
  }

  function markProjectChanged(project: PlatformProjectRecord) {
    if (project.status === "archived") {
      setPersistedProjects((current) => current.filter((item) => item.projectId !== project.projectId));
      setArchivedProjects((current) => [
        project,
        ...current.filter((item) => item.projectId !== project.projectId)
      ]);
      return;
    }
    setPersistedProjects((current) => [project, ...current.filter((item) => item.projectId !== project.projectId)]);
    setArchivedProjects((current) => current.filter((item) => item.projectId !== project.projectId));
  }

  function markProjectResourceChanged(resource: PlatformProjectResourceRecord) {
    if (resource.status === "archived") {
      setProjectResources((current) => ({
        ...current,
        [resource.projectId]: (current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
      }));
      setArchivedProjectResources((current) => ({
        ...current,
        [resource.projectId]: [
          resource,
          ...(current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
        ]
      }));
      return;
    }
    setProjectResources((current) => ({
      ...current,
      [resource.projectId]: resource.placement === "autosaved" || resource.placement === "reference"
        ? (current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
        : [
            resource,
            ...(current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
          ]
    }));
    setProjectResourceCollections((current) => {
      const next = { ...current };
      Object.entries(current).forEach(([key, resources]) => {
        if (!key.startsWith(`${resource.projectId}\u0000`)) return;
        const [, placement, referenceKind] = key.split("\u0000");
        const belongs = resource.placement === placement
          && (!referenceKind || resource.reference?.kind === referenceKind);
        next[key] = belongs
          ? [resource, ...resources.filter((item) => item.resourceId !== resource.resourceId)]
          : resources.filter((item) => item.resourceId !== resource.resourceId);
      });
      return next;
    });
    setArchivedProjectResources((current) => ({
      ...current,
      [resource.projectId]: (current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
    }));
  }

  function initializeProjectResources(projectId: string) {
    setProjectResources((current) => ({ ...current, [projectId]: current[projectId] ?? [] }));
    setProjectResourceNextCursor((current) => ({ ...current, [projectId]: current[projectId] ?? null }));
    setArchivedProjectResources((current) => ({ ...current, [projectId]: current[projectId] ?? [] }));
  }

  function deleteProjectResourceFromLists(resource: PlatformProjectResourceRecord) {
    setProjectResources((current) => ({
      ...current,
      [resource.projectId]: (current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
    }));
    setArchivedProjectResources((current) => ({
      ...current,
      [resource.projectId]: (current[resource.projectId] ?? []).filter((item) => item.resourceId !== resource.resourceId)
    }));
    setProjectResourceCollections((current) => {
      const next = { ...current };
      Object.entries(current).forEach(([key, resources]) => {
        if (key.startsWith(`${resource.projectId}\u0000`)) {
          next[key] = resources.filter((item) => item.resourceId !== resource.resourceId);
        }
      });
      return next;
    });
  }

  function markRepositoryChanged(repo: FoundryCodeRepo) {
    if (repo.status === "archived") {
      setRepos((current) => current.filter((item) => item.repoId !== repo.repoId));
      setArchivedRepos((current) => [
        repo,
        ...current.filter((item) => item.repoId !== repo.repoId)
      ]);
      window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", { detail: { repoId: repo.repoId } }));
      return;
    }
    setRepos((current) => [
      repo,
      ...current.filter((item) => item.repoId !== repo.repoId)
    ]);
    setArchivedRepos((current) => current.filter((item) => item.repoId !== repo.repoId));
    window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", { detail: { repoId: repo.repoId } }));
  }

  function removeRepositoryFromList(repoId: string) {
    setRepos((current) => current.filter((item) => item.repoId !== repoId));
    setArchivedRepos((current) => current.filter((item) => item.repoId !== repoId));
    window.dispatchEvent(new CustomEvent("foundry-code-repositories-changed", { detail: { repoId } }));
  }

  useEffect(() => {
    void loadFilesWorkspace();
  }, []);

  useEffect(() => {
    const reloadRepositories = () => {
      const projectId = activeProjectIdRef.current;
      if (!projectId) return;
      loadedRepositoryProjectIdsRef.current.delete(projectId);
      void loadProjectRepositories(projectId);
    };
    window.addEventListener("foundry-code-repositories-changed", reloadRepositories);
    return () => window.removeEventListener("foundry-code-repositories-changed", reloadRepositories);
  }, []);

  useEffect(() => {
    if (!activeProjectId || projectResources[activeProjectId]) return;
    void loadProjectRepositories(activeProjectId);
    void loadProjectResources(activeProjectId);
  }, [activeProjectId, projectResources]);

  return {
    archivedProjectResources,
    archivedProjectResourceLoading,
    archivedProjectResourceLoadingMore,
    archivedProjectResourceNextCursor,
    archivedProjects,
    deleteProjectResourceFromLists,
    archivedRepos,
    initializeProjectResources,
    loading,
    loadArchivedProjectResources,
    loadMoreArchivedProjectResources,
    loadMoreProjectResources,
    markProjectChanged,
    markProjectResourceChanged,
    markRepositoryChanged,
    notice,
    persistedProjects,
    projectResources,
    projectResourceLoading,
    projectResourceLoadingMore,
    projectResourceNextCursor,
    projectResourceCollections,
    projectResourceCollectionLoading,
    projectResourceCollectionLoadingMore,
    projectResourceCollectionNextCursor,
    refreshResourceTypeItems,
    loadProjectResourceCollection,
    loadMoreProjectResourceCollection,
    removeRepositoryFromList,
    repos,
    resourceTypeItems,
    setNotice,
    workspace
  };
}

export async function loadFilesProjectResourceDirectory(
  projectId: string,
  status?: PlatformProjectResourceStatus,
  cursor?: string,
  placement: PlatformProjectResourcePlacement | null = "files",
  referenceKind?: "file" | "external"
): Promise<PlatformProjectResourceListResponse> {
  const params = new URLSearchParams({
    limit: String(FILES_PROJECT_RESOURCE_PAGE_LIMIT),
    view: "directory"
  });
  if (status) params.set("status", status);
  if (cursor) params.set("cursor", cursor);
  if (placement) params.set("placement", placement);
  if (referenceKind) params.set("referenceKind", referenceKind);
  return apiGet<PlatformProjectResourceListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources?${params.toString()}`
  );
}

export function mergeProjectResourcePages(
  current: readonly PlatformProjectResourceRecord[],
  next: readonly PlatformProjectResourceRecord[]
): PlatformProjectResourceRecord[] {
  const byId = new Map(current.map((resource) => [resource.resourceId, resource]));
  for (const resource of next) byId.set(resource.resourceId, resource);
  return Array.from(byId.values());
}

export function repositoryProjectIdForInitialLoad(
  activeProjectId: string | null | undefined,
  projects: readonly PlatformProjectRecord[]
): string | null {
  if (!activeProjectId) return null;
  return projects.some((project) => (
    project.projectId === activeProjectId && isUserVisibleProjectRecord(project)
  ))
    ? activeProjectId
    : null;
}

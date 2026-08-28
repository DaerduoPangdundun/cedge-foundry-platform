import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "../../../shared/types";
import {
  listLongTurnProjectResourceFiles,
  listLongTurnProjectResources
} from "../../control-panel/long-turn-memory/client";

const RESOURCE_PAGE_SIZE = 20;
const FILE_PAGE_SIZE = 100;
const FILE_REQUEST_CONCURRENCY = 4;
const INITIAL_FILE_RESOURCE_LIMIT = 4;

export interface ProjectKnowledgeResourceFiles {
  resource: PlatformProjectResourceRecord;
  files: PlatformProjectResourceFileRecord[];
  error: string | null;
  loading: boolean;
  filesLoaded: boolean;
  nextCursor?: string;
}

export interface ProjectKnowledgeFilesState {
  resources: ProjectKnowledgeResourceFiles[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  reload: () => void;
}

export function useProjectKnowledgeFiles(projectId: string): ProjectKnowledgeFilesState {
  const [resources, setResources] = useState<ProjectKnowledgeResourceFiles[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [reloadToken, setReloadToken] = useState(0);
  const generationRef = useRef(0);
  const controllersRef = useRef(new Set<AbortController>());

  const loadPage = useCallback(async (
    cursor: string | undefined,
    append: boolean,
    generation: number
  ): Promise<void> => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await listLongTurnProjectResources(
        projectId,
        RESOURCE_PAGE_SIZE,
        cursor,
        controller.signal
      );
      if (generation !== generationRef.current) return;
      let fileResourceCount = 0;
      const page = response.items
        .filter((resource) => resource.status !== "archived" && resource.status !== "deleted")
        .map((resource) => {
          const hasFiles = projectResourceHasFiles(resource);
          const hydrateInitially = hasFiles && fileResourceCount < INITIAL_FILE_RESOURCE_LIMIT;
          if (hasFiles) fileResourceCount += 1;
          return {
            resource,
            files: [],
            error: null,
            loading: hydrateInitially,
            filesLoaded: !hasFiles
          } satisfies ProjectKnowledgeResourceFiles;
        });
      setResources((current) => append ? mergeResourceGroups(current, page) : page);
      setNextCursor(response.page.nextCursor ?? undefined);
      setLoading(false);
      await loadResourceFilesWithConcurrency({
        controller,
        generation,
        generationRef,
        page: page.filter((group) => group.loading),
        projectId,
        update: (resourceId, patch) => {
          setResources((current) => current.map((group) => (
            group.resource.resourceId === resourceId ? { ...group, ...patch } : group
          )));
        }
      });
    } catch (loadError) {
      if (!isAbortError(loadError) && generation === generationRef.current) {
        if (!append) setResources([]);
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    } finally {
      controllersRef.current.delete(controller);
      if (generation === generationRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    abortActiveRequests(controllersRef.current);
    setResources([]);
    setNextCursor(undefined);
    setError(null);
    if (!projectId) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    void loadPage(undefined, false, generation);
    return () => {
      generationRef.current += 1;
      abortActiveRequests(controllersRef.current);
    };
  }, [loadPage, projectId, reloadToken]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (!projectId || loading || loadingMore) return;
    const pendingGroups = resources
      .filter((group) => projectResourceHasFiles(group.resource) && !group.filesLoaded)
      .slice(0, INITIAL_FILE_RESOURCE_LIMIT);
    if (pendingGroups.length) {
      const controller = new AbortController();
      const generation = generationRef.current;
      const pendingIds = new Set(pendingGroups.map((group) => group.resource.resourceId));
      controllersRef.current.add(controller);
      setLoadingMore(true);
      setResources((current) => current.map((group) => (
        pendingIds.has(group.resource.resourceId) ? { ...group, loading: true } : group
      )));
      try {
        await loadResourceFilesWithConcurrency({
          controller,
          generation,
          generationRef,
          page: pendingGroups,
          projectId,
          update: (resourceId, patch) => {
            setResources((current) => current.map((group) => (
              group.resource.resourceId === resourceId ? { ...group, ...patch } : group
            )));
          }
        });
      } finally {
        controllersRef.current.delete(controller);
        if (generation === generationRef.current) setLoadingMore(false);
      }
      return;
    }
    if (nextCursor) {
      await loadPage(nextCursor, true, generationRef.current);
      return;
    }
    const incompleteGroups = resources.filter((group) => Boolean(group.nextCursor));
    if (!incompleteGroups.length) return;
    const controller = new AbortController();
    const generation = generationRef.current;
    controllersRef.current.add(controller);
    setLoadingMore(true);
    setResources((current) => current.map((group) => (
      group.nextCursor ? { ...group, loading: true } : group
    )));
    try {
      await loadResourceFilesWithConcurrency({
        controller,
        generation,
        generationRef,
        page: incompleteGroups,
        projectId,
        update: (resourceId, patch) => {
          setResources((current) => current.map((group) => (
            group.resource.resourceId === resourceId ? { ...group, ...patch } : group
          )));
        }
      });
    } finally {
      controllersRef.current.delete(controller);
      if (generation === generationRef.current) setLoadingMore(false);
    }
  }, [loadPage, loading, loadingMore, nextCursor, projectId, resources]);

  return {
    resources,
    loading,
    loadingMore,
    error,
    hasMore: Boolean(nextCursor) || resources.some((group) => !group.filesLoaded || Boolean(group.nextCursor)),
    loadMore,
    reload: () => setReloadToken((value) => value + 1)
  };
}

async function loadResourceFilesWithConcurrency(input: {
  controller: AbortController;
  generation: number;
  generationRef: { current: number };
  page: ProjectKnowledgeResourceFiles[];
  projectId: string;
  update: (
    resourceId: string,
    patch: Pick<ProjectKnowledgeResourceFiles, "files" | "error" | "loading" | "filesLoaded" | "nextCursor">
  ) => void;
}): Promise<void> {
  const fileGroups = input.page.filter((group) => projectResourceHasFiles(group.resource));
  let nextIndex = 0;
  const worker = async (): Promise<void> => {
    while (nextIndex < fileGroups.length && !input.controller.signal.aborted) {
      const group = fileGroups[nextIndex++];
      if (!group) return;
      await loadResourceFilePage(input, group);
    }
  };
  await Promise.all(Array.from(
    { length: Math.min(FILE_REQUEST_CONCURRENCY, fileGroups.length) },
    () => worker()
  ));
}

async function loadResourceFilePage(
  input: Parameters<typeof loadResourceFilesWithConcurrency>[0],
  group: ProjectKnowledgeResourceFiles
): Promise<void> {
  try {
    const response = await listLongTurnProjectResourceFiles(
      input.projectId,
      group.resource.resourceId,
      FILE_PAGE_SIZE,
      group.nextCursor,
      input.controller.signal
    );
    if (input.generation !== input.generationRef.current) return;
    input.update(group.resource.resourceId, {
      files: mergeResourceFiles(group.files, response.items),
      error: null,
      loading: false,
      filesLoaded: true,
      nextCursor: response.page.nextCursor ?? undefined
    });
  } catch (loadError) {
    if (isAbortError(loadError) || input.generation !== input.generationRef.current) return;
    input.update(group.resource.resourceId, {
      files: group.files,
      error: loadError instanceof Error ? loadError.message : String(loadError),
      loading: false,
      filesLoaded: true,
      nextCursor: group.nextCursor
    });
  }
}

function projectResourceHasFiles(resource: PlatformProjectResourceRecord): boolean {
  const fileCount = resource.fileCount ?? resource.fileNames?.length ?? resource.files?.length ?? 0;
  if (fileCount <= 0) return false;
  const fileNames = resource.fileNames ?? [];
  if (fileNames.length && fileNames.length >= fileCount) {
    return fileNames.some((fileName) => /\.(docx|pptx|xlsx)$/iu.test(fileName.trim()));
  }
  return true;
}

function mergeResourceFiles(
  current: PlatformProjectResourceFileRecord[],
  page: PlatformProjectResourceFileRecord[]
): PlatformProjectResourceFileRecord[] {
  const byId = new Map(current.map((file) => [file.fileId, file]));
  for (const file of page) byId.set(file.fileId, file);
  return Array.from(byId.values());
}

function mergeResourceGroups(
  current: ProjectKnowledgeResourceFiles[],
  page: ProjectKnowledgeResourceFiles[]
): ProjectKnowledgeResourceFiles[] {
  const pageIds = new Set(page.map((group) => group.resource.resourceId));
  return [...current.filter((group) => !pageIds.has(group.resource.resourceId)), ...page];
}

function abortActiveRequests(controllers: Set<AbortController>): void {
  for (const controller of controllers) controller.abort();
  controllers.clear();
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && error.name === "AbortError");
}

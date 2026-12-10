import { useEffect, useRef, useState } from "react";
import type { OntologyVersionResource, OntologyVersionsResponse } from "#shared/ontology";
import { apiGet } from "../../../shared/api";

type HistoryRequest = {
  projectId: string | null;
  kind?: OntologyVersionResource["kind"];
  resourceId?: string;
  query?: string;
  refreshKey?: string;
};

type HistoryPage = {
  key: string;
  response?: OntologyVersionsResponse;
  error?: unknown;
  loadingMore?: boolean;
};

const PAGE_SIZE = "20";

export function useOntologyVersionHistory({ projectId, kind, resourceId, query, refreshKey }: HistoryRequest) {
  const [page, setPage] = useState<HistoryPage>();
  const [attempt, setAttempt] = useState(0);
  const request = useRef<{ key: string; controller: AbortController } | null>(null);
  const pendingAppend = useRef<AbortController | null>(null);
  const search = query?.trim() ?? "";
  const params = new URLSearchParams({ projectId: projectId ?? "", limit: PAGE_SIZE });
  if (kind && resourceId) {
    params.set("ontologyResourceKind", kind);
    params.set("ontologyResourceId", resourceId);
  }
  if (search) params.set("query", search);
  const url = `/api/ontology/versions?${params}`;
  const key = JSON.stringify([url, refreshKey, attempt]);
  const current = page?.key === key ? page : undefined;

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    request.current = { key, controller };
    setPage(undefined);
    const start = () => {
      void apiGet<OntologyVersionsResponse>(url, { signal: controller.signal }).then((response) => {
        if (!controller.signal.aborted) setPage({ key, response });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setPage({ key, error });
      });
    };
    const timeout = search ? window.setTimeout(start, 250) : undefined;
    if (!search) start();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [key, projectId, search, url]);

  async function loadMore() {
    const response = current?.response;
    const cursor = response?.nextCursor;
    const controller = request.current?.key === key ? request.current.controller : undefined;
    if (!response || !cursor || !controller || controller.signal.aborted || pendingAppend.current === controller) return;
    pendingAppend.current = controller;
    setPage({ key, response, loadingMore: true });
    try {
      const next = await apiGet<OntologyVersionsResponse>(
        `${url}&cursor=${encodeURIComponent(cursor)}`, { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      const loaded = new Set(response.versions.map((version) => version.versionId));
      setPage({ key, response: {
        ...response,
        versions: [...response.versions, ...next.versions.filter((version) => !loaded.has(version.versionId))],
        nextCursor: next.nextCursor
      } });
    } catch (error) {
      if (!controller.signal.aborted) setPage({ key, response, error });
    } finally {
      if (pendingAppend.current === controller) pendingAppend.current = null;
    }
  }

  return {
    response: current?.response,
    error: current?.error,
    loading: Boolean(projectId && !current),
    loadingMore: Boolean(current?.loadingMore),
    loadMore,
    retry: () => setAttempt((previous) => previous + 1)
  };
}

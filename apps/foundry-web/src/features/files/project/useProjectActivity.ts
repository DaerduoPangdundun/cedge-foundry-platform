import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "../../../shared/api";
import type {
  PlatformProjectActivityItem,
  PlatformProjectActivityResponse
} from "../../../shared/types";

export function useProjectActivity(projectId: string) {
  const requestSequence = useRef(0);
  const [events, setEvents] = useState<PlatformProjectActivityItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cursor?: string) => {
    const requestId = ++requestSequence.current;
    cursor ? setLoadingMore(true) : setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "50" });
      if (cursor) query.set("cursor", cursor);
      const response = await apiGet<PlatformProjectActivityResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/activity?${query.toString()}`
      );
      if (requestId !== requestSequence.current) return;
      setEvents((current) => cursor ? [...current, ...response.items] : response.items);
      setNextCursor(response.page.nextCursor ?? null);
    } catch (caught) {
      if (requestId !== requestSequence.current) return;
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    setEvents([]);
    setNextCursor(null);
    void load();
    return () => {
      requestSequence.current += 1;
    };
  }, [load]);

  return {
    error,
    events,
    hasMore: Boolean(nextCursor),
    loading,
    loadingMore,
    loadMore: () => nextCursor ? load(nextCursor) : Promise.resolve(),
    refresh: () => load()
  };
}

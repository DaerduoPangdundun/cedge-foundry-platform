import { useEffect, useState } from "react";
import { apiGet } from "../../shared/api";
import type { PlatformProjectResourceListResponse, PlatformProjectResourceRecord } from "../../shared/types";

export function useOverviewRecentResources(projectId?: string, identityScope = "") {
  const scopeKey = JSON.stringify([identityScope, projectId]);
  const [state, setState] = useState<{
    projectId?: string;
    scopeKey?: string;
    items: PlatformProjectResourceRecord[];
    loading: boolean;
    error: boolean;
  }>({ items: [], loading: Boolean(projectId), error: false });
  useEffect(() => {
    if (!projectId) { setState({ items: [], loading: false, error: false }); return; }
    const controller = new AbortController();
    setState({ projectId, scopeKey, items: [], loading: true, error: false });
    void apiGet<PlatformProjectResourceListResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources?limit=12&view=directory`,
      { signal: controller.signal }
    ).then((page) => {
      if (controller.signal.aborted) return;
      setState({ projectId, scopeKey, items: page.items.filter((item) => item.projectId === projectId
        && item.status !== "archived" && item.status !== "deleted"), loading: false, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ projectId, scopeKey, items: [], loading: false, error: true });
    });
    return () => controller.abort();
  }, [projectId, scopeKey]);
  return state.scopeKey === scopeKey ? state : { items: [], loading: Boolean(projectId), error: false };
}

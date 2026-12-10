import { useEffect, useState } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import { loadWorkshopPublishedApps } from "../../workshop/clients/workshopClient";

export function useWorkflowLineageWorkshopLanding(
  projectId: string | null,
  enabled: boolean
): {
  apps: PlatformApplicationSummary[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    projectId: string; attempt: number; apps: PlatformApplicationSummary[]; failed: boolean;
  } | null>(null);
  const active = Boolean(enabled && projectId);
  const current = active && result?.projectId === projectId && result.attempt === attempt ? result : null;

  useEffect(() => {
    if (!enabled || !projectId) {
      setResult(null);
      return;
    }
    let cancelled = false;
    void loadWorkshopPublishedApps(projectId)
      .then((response) => {
        if (cancelled) return;
        setResult({ projectId, attempt, failed: false, apps: response.apps
          .filter((app) => app.producer === "workshop" && app.projectId === projectId)
          .sort((left, right) => (
            (right.updatedAt ?? right.publishedAt).localeCompare(left.updatedAt ?? left.publishedAt)
            || left.title.localeCompare(right.title)
          )) });
      })
      .catch(() => {
        if (!cancelled) setResult({ projectId, attempt, apps: [], failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, projectId, attempt]);

  return { apps: current?.apps ?? [], loading: active && !current, failed: current?.failed ?? false, retry: () => setAttempt(value => value + 1) };
}

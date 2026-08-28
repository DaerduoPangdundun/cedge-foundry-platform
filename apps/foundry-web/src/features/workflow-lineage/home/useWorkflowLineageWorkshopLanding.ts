import { useEffect, useState } from "react";
import type { PlatformApplicationSummary } from "#shared/applications";
import { loadWorkshopPublishedApps } from "../../workshop/clients/workshopClient";

export function useWorkflowLineageWorkshopLanding(
  projectId: string | null,
  enabled: boolean
): {
  apps: PlatformApplicationSummary[];
  loading: boolean;
} {
  const [apps, setApps] = useState<PlatformApplicationSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !projectId) {
      setApps([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void loadWorkshopPublishedApps(projectId)
      .then((response) => {
        if (cancelled) return;
        setApps(response.apps
          .filter((app) => app.producer === "workshop" && app.projectId === projectId)
          .sort((left, right) => (
            (right.updatedAt ?? right.publishedAt).localeCompare(left.updatedAt ?? left.publishedAt)
            || left.title.localeCompare(right.title)
          )));
      })
      .catch(() => {
        if (!cancelled) setApps([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, projectId]);

  return { apps, loading };
}

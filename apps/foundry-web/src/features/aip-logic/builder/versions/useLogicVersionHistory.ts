import { useEffect, useState } from "react";
import { apiGet } from "../../../../shared/api";
import { withProjectIdQuery } from "../../../../shared/project-query";
import type { LogicFunctionVersionRecord, LogicFunctionVersionsResponse } from "../../../../shared/types";

export function useLogicVersionHistory({
  enabled,
  functionId,
  projectId
}: {
  enabled: boolean;
  functionId: string;
  projectId: string | null;
}): {
  versions: LogicFunctionVersionRecord[];
  loading: boolean;
  error: string | null;
  reload: () => void;
} {
  const [versions, setVersions] = useState<LogicFunctionVersionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!enabled || !functionId || !projectId) {
      setVersions([]);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const path = withProjectIdQuery(
      `/api/logic/functions/${encodeURIComponent(functionId)}/versions`,
      projectId
    );
    void apiGet<LogicFunctionVersionsResponse>(path)
      .then((response) => {
        if (!cancelled) setVersions(response.versions);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setVersions([]);
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, functionId, projectId, reloadToken]);

  return { versions, loading, error, reload: () => setReloadToken((value) => value + 1) };
}

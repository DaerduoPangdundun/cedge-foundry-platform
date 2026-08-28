import { useCallback, useEffect, useState } from "react";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { loadAnalysisProjectResources } from "../services/analysisService";

export function useAnalysisProjectResources({
  enabled = true,
  onError,
  projectId
}: {
  enabled?: boolean;
  onError?: () => void;
  projectId?: string;
}) {
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const refreshResources = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  useEffect(() => {
    if (!enabled || !projectId) {
      setResources([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    loadAnalysisProjectResources(projectId, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setResources(response.items ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResources([]);
          onError?.();
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [enabled, onError, projectId, refreshToken]);

  return {
    loading,
    refreshResources,
    resources,
    setResources
  };
}

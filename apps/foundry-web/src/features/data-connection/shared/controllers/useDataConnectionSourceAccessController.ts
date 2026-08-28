import type { DataConnectionSourceAccessRecord } from "#shared/data-connection";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadDataConnectionSourceAccesses,
  recordDataConnectionSourceAccess
} from "../services/dataConnectionClient";

export function useDataConnectionSourceAccessController(projectId: string | null) {
  const requestGeneration = useRef(0);
  const [accesses, setAccesses] = useState<DataConnectionSourceAccessRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(projectId));

  useEffect(() => {
    const generation = ++requestGeneration.current;
    setAccesses([]);
    setError(null);
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadDataConnectionSourceAccesses(projectId)
      .then((response) => {
        if (requestGeneration.current !== generation) return;
        setAccesses(response.accesses);
      })
      .catch((requestError: unknown) => {
        if (requestGeneration.current !== generation) return;
        setError(sourceAccessErrorMessage(requestError));
      })
      .finally(() => {
        if (requestGeneration.current === generation) setLoading(false);
      });
  }, [projectId]);

  const recordAccess = useCallback((sourceId: string) => {
    if (!projectId) {
      setError("Data Connection source access requires a project context.");
      return;
    }
    void recordDataConnectionSourceAccess(projectId, sourceId)
      .then((response) => {
        setAccesses((current) => [
          response.access,
          ...current.filter((access) => access.sourceId !== response.access.sourceId)
        ]);
        setError(null);
      })
      .catch((requestError: unknown) => setError(sourceAccessErrorMessage(requestError)));
  }, [projectId]);

  return {
    accesses,
    error,
    loading,
    clearError: () => setError(null),
    recordAccess
  };
}

function sourceAccessErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : "Data Connection source access request failed.";
}

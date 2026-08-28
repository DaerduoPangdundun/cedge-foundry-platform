import { useEffect, useState } from "react";
import {
  mapSearchAroundFunctionCandidates,
  type MapSearchAroundFunctionCandidate
} from "../../model/templates/mapSearchAroundFunction";
import { loadMapLogicRegistry } from "../services/mapFunctionService";

export type MapSearchAroundFunctionRuntime = {
  candidates: MapSearchAroundFunctionCandidate[];
  error: string | null;
  loading: boolean;
};

export function useMapSearchAroundFunctions(
  projectId?: string
): MapSearchAroundFunctionRuntime {
  const [candidates, setCandidates] = useState<MapSearchAroundFunctionCandidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setCandidates([]);
    setError(null);
    if (!projectId) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    loadMapLogicRegistry({ projectId }, controller.signal)
      .then((registry) => {
        if (!controller.signal.aborted) {
          setCandidates(mapSearchAroundFunctionCandidates(registry.functions, projectId));
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Search Around functions unavailable");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId]);

  return { candidates, error, loading };
}

import type { OntologyObjectUsageResponse } from "#shared/ontology";
import { useEffect, useState } from "react";
import { apiGet } from "../../../shared/api";

export function useObjectUsageTelemetry({
  objectTypeId,
  projectId
}: {
  objectTypeId: string;
  projectId: string | null;
}) {
  const [telemetry, setTelemetry] = useState<OntologyObjectUsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setTelemetry(null);
    setError(null);
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void apiGet<OntologyObjectUsageResponse>(
      `/api/ontology/object-types/${encodeURIComponent(objectTypeId)}/usage?projectId=${encodeURIComponent(projectId)}`
    ).then((response) => {
      if (!cancelled) setTelemetry(response);
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : "");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [objectTypeId, projectId]);

  return { telemetry, error, loading };
}

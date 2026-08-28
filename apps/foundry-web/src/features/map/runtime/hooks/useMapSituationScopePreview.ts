import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import { useEffect, useMemo, useState } from "react";
import {
  buildOperationalSituationScopeCandidate,
  loadOperationalSituationScopePreview,
  type SituationScopeCandidate
} from "../../../operational-app";
import type { MapSelection } from "../../model/shared/mapTypes";

export interface MapSituationScopePreviewRuntime {
  candidateStatus: SituationScopeCandidate["status"];
  error: string | null;
  loading: boolean;
  preview: PlatformOperationalApplicationSituationScopePreviewResponse | null;
}

export function useMapSituationScopePreview({
  application,
  selections,
  situation
}: {
  application: PlatformApplicationSummary | null;
  selections: readonly MapSelection[];
  situation: PlatformOperationalApplicationSituationResponse | null;
}): MapSituationScopePreviewRuntime {
  const candidate = useMemo(() => (
    situation
    && application
    && situation.applicationId === application.applicationId
    && situation.applicationVersion === application.version
      ? buildOperationalSituationScopeCandidate(selections, situation)
      : { status: "sources_unavailable" as const }
  ), [application, selections, situation]);
  const scopeKey = candidate.status === "ready" ? JSON.stringify(candidate.scope) : candidate.status;
  const ontologyVersion = situation?.ontology.version ?? "";
  const [preview, setPreview] = useState<PlatformOperationalApplicationSituationScopePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!application || candidate.status !== "ready") {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    void loadOperationalSituationScopePreview(
      application,
      candidate.scope,
      ontologyVersion,
      controller.signal
    )
      .then((response) => {
        if (!controller.signal.aborted) setPreview(response);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [application?.applicationId, application?.version, ontologyVersion, scopeKey]);

  return { candidateStatus: candidate.status, error, loading, preview };
}

import type {
  PlatformApplicationSummary,
  PlatformApplicationsResponse,
  PlatformOperationalApplicationSituationResponse
} from "#shared/applications";
import { useEffect, useMemo, useState } from "react";
import {
  loadOperationalApplicationSituation,
  OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS,
  operationalSituationApplicationCandidates
} from "../../../operational-app";

export interface MapOperationalSituationRuntime {
  application: PlatformApplicationSummary | null;
  applications: PlatformApplicationSummary[];
  error: string | null;
  loading: boolean;
  onApplicationChange: (applicationId: string) => void;
  situation: PlatformOperationalApplicationSituationResponse | null;
}

export function useMapOperationalSituation({
  applicationRegistry,
  projectId,
  selectedObjectTypeIds
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  projectId?: string;
  selectedObjectTypeIds: readonly string[];
}): MapOperationalSituationRuntime {
  const typeKey = JSON.stringify(normalizedMapOperationalSituationObjectTypeIds(selectedObjectTypeIds));
  const applications = useMemo(() => (
    operationalSituationApplicationCandidates(
      applicationRegistry?.apps ?? [],
      projectId,
      JSON.parse(typeKey) as string[]
    )
  ), [applicationRegistry, projectId, typeKey]);
  const [applicationId, setApplicationId] = useState("");
  const [situation, setSituation] = useState<PlatformOperationalApplicationSituationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const application = applications.find((candidate) => candidate.applicationId === applicationId) ?? null;

  useEffect(() => {
    setApplicationId((current) => (
      applications.some((candidate) => candidate.applicationId === current)
        ? current
        : applications[0]?.applicationId ?? ""
    ));
  }, [applications]);

  useEffect(() => {
    setSituation(null);
    setError(null);
    if (!application) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    void loadOperationalApplicationSituation(
      application,
      controller.signal,
      undefined,
      OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS
    )
      .then((response) => {
        if (!controller.signal.aborted) setSituation(response);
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
  }, [application?.applicationId, application?.version]);

  return {
    application,
    applications,
    error,
    loading,
    onApplicationChange: setApplicationId,
    situation
  };
}

export function normalizedMapOperationalSituationObjectTypeIds(
  objectTypeIds: readonly string[]
): string[] {
  return [...new Set(objectTypeIds.map((objectTypeId) => objectTypeId.trim()).filter(Boolean))].sort();
}

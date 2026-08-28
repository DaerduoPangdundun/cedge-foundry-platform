import type {
  PlatformApplicationSummary,
  PlatformApplicationsResponse,
  PlatformOperationalApplicationDecisionsResponse
} from "#shared/applications";
import { useEffect, useMemo, useState } from "react";
import { operationalDecisionApplicationCandidates } from "../../../operational-app/model/operationalApplication";
import {
  gothamDecisionsMatchApplication,
  loadGothamDecisions
} from "../../../gotham/services/gothamDecisionClient";
import {
  mapObjectDecisionProjection,
  type MapObjectDecisionProjection
} from "../../model/selection/mapObjectDecisions";
import type { MapSelection } from "../../model/shared/mapTypes";

export interface MapOperationalDecisionsRuntime {
  application: PlatformApplicationSummary | null;
  applications: PlatformApplicationSummary[];
  decisions: PlatformOperationalApplicationDecisionsResponse | null;
  error: string | null;
  loading: boolean;
  onApplicationChange: (applicationId: string) => void;
  projection: MapObjectDecisionProjection | null;
}

export function useMapOperationalDecisions({
  applicationRegistry,
  projectId,
  selection
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  projectId?: string;
  selection: MapSelection;
}): MapOperationalDecisionsRuntime {
  const applications = useMemo(
    () => operationalDecisionApplicationCandidates(
      applicationRegistry?.apps ?? [],
      projectId,
      selection.objectTypeId
    ),
    [applicationRegistry, projectId, selection.objectTypeId]
  );
  const [applicationId, setApplicationId] = useState("");
  const [decisions, setDecisions] = (
    useState<PlatformOperationalApplicationDecisionsResponse | null>(null)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const application = applications.find(
    (candidate) => candidate.applicationId === applicationId
  ) ?? null;
  const focus = useMemo(() => ({
    objectTypeId: selection.objectTypeId,
    objectId: selection.objectId
  }), [selection.objectId, selection.objectTypeId]);

  useEffect(() => {
    setApplicationId((current) => (
      applications.some((candidate) => candidate.applicationId === current)
        ? current
        : applications[0]?.applicationId ?? ""
    ));
  }, [applications]);

  useEffect(() => {
    setDecisions(null);
    setError(null);
    if (!application) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    void loadGothamDecisions(application, focus, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!gothamDecisionsMatchApplication(response, application, undefined, focus)) {
          throw new Error("The decision response does not match the selected published application and object.");
        }
        setDecisions(response);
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
  }, [application?.applicationId, application?.version, focus]);

  const projection = useMemo(
    () => decisions
      ? mapObjectDecisionProjection(decisions, {
          objectTypeId: selection.objectTypeId,
          objectId: selection.objectId
        })
      : null,
    [decisions, selection.objectId, selection.objectTypeId]
  );

  return {
    application,
    applications,
    decisions,
    error,
    loading,
    onApplicationChange: setApplicationId,
    projection
  };
}

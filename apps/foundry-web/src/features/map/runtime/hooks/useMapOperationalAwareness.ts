import type {
  PlatformApplicationSummary,
  PlatformApplicationsResponse,
  PlatformOperationalApplicationAwarenessRunResponse,
  PlatformOperationalApplicationSituationResponse
} from "#shared/applications";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  operationalAwarenessActionIds,
  operationalAwarenessAgentCandidates,
  type OperationalObjectFocus
} from "../../../operational-app/model/operationalApplication";
import { gothamAwarenessMatchesApplication } from "../../../gotham/services/gothamAwarenessClient";
import { gothamSituationMatchesApplication } from "../../../gotham/services/gothamSituationClient";
import {
  loadOperationalApplicationSituation,
  runOperationalApplicationAwareness
} from "../../../operational-app/services";
import { mapSelectionLayer } from "../../model/selection/mapSelectionDetails";
import type { MapLayerState, MapSelection } from "../../model/shared/mapTypes";
import type { MapViewportBounds } from "../../model/time/mapTime";

// The Agent Runtime has its own governed wall-clock budget. Keep the Map
// surface bounded as well so a lost response cannot leave the primary
// situational-awareness control spinning forever in the browser.
export const MAP_OPERATIONAL_AWARENESS_TIMEOUT_MS = 125_000;

export interface MapOperationalAwarenessRuntime {
  actionTypeIds: readonly string[] | undefined;
  application: PlatformApplicationSummary | null;
  applications: PlatformApplicationSummary[];
  cancelAssessment: () => void;
  error: string | null;
  focus: OperationalObjectFocus;
  loading: boolean;
  onApplicationChange: (applicationId: string) => void;
  run: PlatformOperationalApplicationAwarenessRunResponse | null;
  runAssessment: (input?: string) => Promise<void>;
  running: boolean;
  situation: PlatformOperationalApplicationSituationResponse | null;
  suggestedPrompts: readonly string[];
  timedOut: boolean;
}

export function useMapOperationalAwareness({
  applicationRegistry,
  availableActionIds,
  layers,
  mapResource,
  projectId,
  selectedTime,
  selection,
  viewport
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  availableActionIds?: readonly string[];
  layers: readonly MapLayerState[];
  mapResource?: PlatformProjectResourceRecord | null;
  projectId?: string;
  selectedTime: number | null;
  selection: MapSelection;
  viewport: MapViewportBounds | null;
}): MapOperationalAwarenessRuntime {
  const applications = useMemo(
    () => operationalAwarenessAgentCandidates(
      applicationRegistry?.apps ?? [],
      projectId,
      selection.objectTypeId
    ),
    [applicationRegistry, projectId, selection.objectTypeId]
  );
  const [applicationId, setApplicationId] = useState("");
  const [situation, setSituation] = (
    useState<PlatformOperationalApplicationSituationResponse | null>(null)
  );
  const [run, setRun] = (
    useState<PlatformOperationalApplicationAwarenessRunResponse | null>(null)
  );
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runControllerRef = useRef<AbortController | null>(null);
  const runSequenceRef = useRef(0);
  const runTimeoutRef = useRef<number | null>(null);
  const application = applications.find(
    (candidate) => candidate.applicationId === applicationId
  ) ?? null;
  const suggestedPrompts = useMemo(
    () => application?.agentConversation?.suggestedPrompts
      ?.map((prompt) => prompt.trim())
      .filter(Boolean)
      ?? [],
    [application?.agentConversation?.suggestedPrompts]
  );
  const focus = useMemo<OperationalObjectFocus>(() => {
    const layer = mapSelectionLayer(selection, layers);
    const objectSetId = layer?.objectTileProvider?.objectSetId;
    return {
      objectTypeId: selection.objectTypeId,
      objectId: selection.objectId,
      ...(objectSetId ? { objectSetId } : {})
    };
  }, [layers, selection]);

  const cancelAssessment = useCallback(() => {
    runSequenceRef.current += 1;
    runControllerRef.current?.abort();
    runControllerRef.current = null;
    if (runTimeoutRef.current !== null) {
      window.clearTimeout(runTimeoutRef.current);
      runTimeoutRef.current = null;
    }
    setRunning(false);
  }, []);

  useEffect(() => {
    setApplicationId((current) => (
      applications.some((candidate) => candidate.applicationId === current)
        ? current
        : applications[0]?.applicationId ?? ""
    ));
  }, [applications]);

  useEffect(() => {
    cancelAssessment();
    setRun(null);
    setTimedOut(false);
    setSituation(null);
    setError(null);
    if (!application) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    void loadOperationalApplicationSituation(application, controller.signal, focus)
      .then((response) => {
        if (!controller.signal.aborted && !gothamSituationMatchesApplication(response, application)) {
          throw new Error("The situation response does not match the selected published application and scope.");
        }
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
  }, [
    application?.applicationId,
    application?.version,
    focus.objectId,
    focus.objectSetId,
    focus.objectTypeId,
    cancelAssessment
  ]);

  // A run carries the selected Map time in its governed context. If the
  // operator moves the timeline while it is running, discard the in-flight
  // result instead of attaching an assessment for the old temporal frame to
  // the new selection.
  useEffect(() => {
    cancelAssessment();
    setRun(null);
    setTimedOut(false);
  }, [cancelAssessment, selectedTime]);

  useEffect(() => () => cancelAssessment(), [cancelAssessment]);

  const runAssessment = useCallback(async (input?: string) => {
    if (!application) return;
    cancelAssessment();
    const controller = new AbortController();
    const sequence = runSequenceRef.current + 1;
    runSequenceRef.current = sequence;
    runControllerRef.current = controller;
    setRunning(true);
    setTimedOut(false);
    setError(null);
    setRun(null);
    let timedOutByClient = false;
    runTimeoutRef.current = window.setTimeout(() => {
      if (runSequenceRef.current !== sequence) return;
      timedOutByClient = true;
      controller.abort();
    }, MAP_OPERATIONAL_AWARENESS_TIMEOUT_MS);
    try {
      const response = await runOperationalApplicationAwareness(application, {
        focus,
        mapContext: {
          ...(mapResource?.resourceType === "runtime-map"
            ? {
                resourceId: mapResource.resourceId,
                resourceType: "runtime-map" as const
              }
            : {}),
          ...(selectedTime !== null && Number.isFinite(selectedTime)
            ? { selectedTime: new Date(selectedTime).toISOString() }
            : {}),
          activeLayerObjectTypeIds: [...new Set(
            layers.filter((layer) => layer.visible).map((layer) => layer.objectType.id)
          )],
          ...(viewport ? { viewport } : {})
        },
        ...(input?.trim() ? { input: input.trim() } : {})
      }, controller.signal);
      if (controller.signal.aborted || runSequenceRef.current !== sequence) return;
      if (!gothamAwarenessMatchesApplication(response, application, focus)) {
        throw new Error("The awareness response does not match the selected published application, scope, and object.");
      }
      if (!response.focus || !response.situation) return;
      setRun(response);
      setSituation(response.situation);
    } catch (cause: unknown) {
      if (runSequenceRef.current === sequence && timedOutByClient) {
        setTimedOut(true);
        setError(`Gotham awareness did not complete within ${Math.round(MAP_OPERATIONAL_AWARENESS_TIMEOUT_MS / 1000)} seconds.`);
      } else if (!controller.signal.aborted && runSequenceRef.current === sequence) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (runSequenceRef.current !== sequence) return;
      if (runTimeoutRef.current !== null) {
        window.clearTimeout(runTimeoutRef.current);
        runTimeoutRef.current = null;
      }
      runControllerRef.current = null;
      setRunning(false);
    }
  }, [application, cancelAssessment, focus, layers, mapResource, selectedTime, viewport]);

  return {
    actionTypeIds: operationalAwarenessActionIds(availableActionIds, application),
    application,
    applications,
    cancelAssessment,
    error,
    focus,
    loading,
    onApplicationChange: setApplicationId,
    run,
    runAssessment,
    running,
    situation,
    suggestedPrompts,
    timedOut
  };
}

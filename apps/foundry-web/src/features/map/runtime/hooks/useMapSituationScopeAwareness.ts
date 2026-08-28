import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationAwarenessRunResponse,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  operationalSituationScopeAwarenessPath,
  runOperationalSituationScopeAwareness
} from "../../../operational-app";

export interface MapSituationScopeAwarenessRuntime {
  canRun: boolean;
  cancel: () => void;
  error: string | null;
  run: PlatformOperationalApplicationAwarenessRunResponse | null;
  runAssessment: (input?: string) => Promise<void>;
  running: boolean;
}

export function useMapSituationScopeAwareness({
  application,
  preview,
  selectionKey
}: {
  application: PlatformApplicationSummary | null;
  preview: PlatformOperationalApplicationSituationScopePreviewResponse | null;
  selectionKey: string;
}): MapSituationScopeAwarenessRuntime {
  const [run, setRun] = useState<PlatformOperationalApplicationAwarenessRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const sequenceRef = useRef(0);
  const canRun = Boolean(
    application?.producer === "agent"
    && application.status === "published"
    && Boolean(operationalSituationScopeAwarenessPath(application))
    && preview
    && preview.applicationId === application.applicationId
    && preview.applicationVersion === application.version
    && preview.resolvedScope.coverage.state === "ready"
    && preview.resolvedScope.coverage.rejectedAnchors === 0
    && preview.applicableActionTypeIds.length === 0
  );
  const previewKey = useMemo(() => preview
    ? JSON.stringify([
        preview.applicationId,
        preview.applicationVersion,
        preview.ontologyVersion,
        preview.resolvedScope.scopeHash,
        preview.resolvedScope.executionEvidenceDigest,
        preview.resolvedScope.coverage.state,
        preview.resolvedScope.coverage.rejectedAnchors
      ])
    : "",
  [preview]);
  const cancel = useCallback(() => {
    sequenceRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setRunning(false);
  }, []);

  useEffect(() => {
    cancel();
    setRun(null);
    setError(null);
  }, [application?.applicationId, application?.version, previewKey, selectionKey, cancel]);
  useEffect(() => () => cancel(), [cancel]);

  const runAssessment = useCallback(async (input?: string) => {
    if (!application || !preview || !canRun) return;
    cancel();
    const controller = new AbortController();
    const sequence = sequenceRef.current + 1;
    sequenceRef.current = sequence;
    controllerRef.current = controller;
    setRun(null);
    setError(null);
    setRunning(true);
    try {
      const response = await runOperationalSituationScopeAwareness(
        application,
        preview,
        input,
        controller.signal
      );
      if (!controller.signal.aborted && sequenceRef.current === sequence) setRun(response);
    } catch (cause: unknown) {
      if (!controller.signal.aborted && sequenceRef.current === sequence) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (sequenceRef.current === sequence) {
        controllerRef.current = null;
        setRunning(false);
      }
    }
  }, [application, preview, canRun, cancel]);

  return { canRun, cancel, error, run, runAssessment, running };
}

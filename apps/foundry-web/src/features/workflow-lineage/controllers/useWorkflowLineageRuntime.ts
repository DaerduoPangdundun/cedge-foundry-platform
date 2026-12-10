import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  WorkflowLineageResponse,
  WorkflowLineageSettings
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import {
  loadWorkflowLineage,
  loadWorkflowLineageSettings
} from "../client/workflowLineageClient";
import { workflowLineageLoadErrorMessage } from "../domain/workflowLineageErrors";

interface WorkflowLineageSettingsScope {
  currentProjectId: string | null;
  runtimeId?: string;
}

interface WorkflowLineageObservation {
  scope: WorkflowLineageSettingsScope;
  settings: WorkflowLineageSettings;
  initialGraphRevision?: string;
  lineage: WorkflowLineageResponse | null;
}

function isOlderSettings(incoming: WorkflowLineageSettings, current: WorkflowLineageSettings): boolean {
  if (current.settingsRevision !== undefined) {
    return incoming.settingsRevision === undefined || incoming.settingsRevision < current.settingsRevision;
  }
  return incoming.settingsRevision === undefined && Date.parse(incoming.updatedAt) < Date.parse(current.updatedAt);
}

export function useWorkflowLineageRuntime({
  artifactResourceId,
  currentProjectId,
  i18n,
  loadFullGraph,
  runtimeId
}: {
  artifactResourceId?: string;
  currentProjectId: string | null;
  i18n: I18nApi;
  loadFullGraph: boolean;
  runtimeId?: string;
}) {
  const scope = useMemo(() => ({ currentProjectId, runtimeId }), [currentProjectId, runtimeId]);
  const activeScope = useRef<WorkflowLineageSettingsScope | null>(scope);
  const latestObservation = useRef<WorkflowLineageObservation | null>(null);
  const [observation, setObservation] = useState<WorkflowLineageObservation | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => { activeScope.current = null; };
  }, [scope]);

  // Open-graph actions need the winning snapshot immediately, before React renders it.
  const observe = useCallback((
    incoming?: WorkflowLineageSettings,
    incomingLineage?: WorkflowLineageResponse | null
  ): WorkflowLineageObservation | null => {
    if (activeScope.current !== scope) return null;
    const previous = latestObservation.current?.scope === scope ? latestObservation.current : null;
    const settings = incoming && (!previous || !isOlderSettings(incoming, previous.settings))
      ? incoming
      : previous?.settings;
    if (!settings) return null;
    const lineage = incomingLineage === undefined ? previous?.lineage : incomingLineage;
    const next = {
      scope,
      settings,
      initialGraphRevision: previous ? previous.initialGraphRevision : settings.graphRevision,
      lineage: lineage ? { ...lineage, workflowName: settings.workflowName, settings } : null
    };
    latestObservation.current = next;
    setObservation(next);
    return next;
  }, [scope]);

  const acceptSettings = useCallback((settings: WorkflowLineageSettings) => (
    observe(settings)?.settings ?? null
  ), [observe]);
  const acceptLineage = useCallback((lineage: WorkflowLineageResponse) => (
    observe(lineage.settings, lineage)?.lineage ?? null
  ), [observe]);

  useEffect(() => {
    let cancelled = false;
    observe(undefined, null);
    setLoading(true);
    void (async () => {
      try {
        if (loadFullGraph) {
          const response = artifactResourceId
            ? await loadWorkflowLineage(currentProjectId, i18n.locale, artifactResourceId)
            : await loadWorkflowLineage(currentProjectId, i18n.locale);
          if (cancelled) return;
          acceptLineage(response);
        } else {
          const response = await loadWorkflowLineageSettings(currentProjectId, i18n.locale);
          if (cancelled) return;
          observe(response.settings, null);
        }
      } catch (error: unknown) {
        if (cancelled) return;
        setObservation(null);
        setNotice(i18n.t("workflowLineage.home.loadFailed", {
          message: workflowLineageLoadErrorMessage(error, i18n)
        }));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [acceptLineage, artifactResourceId, currentProjectId, i18n.locale, loadFullGraph, observe]);

  const visible = observation?.scope === scope ? observation : null;
  return {
    acceptLineage,
    acceptSettings,
    initialGraphRevision: visible?.initialGraphRevision,
    settingsScopeReady: visible !== null,
    lineage: visible?.lineage ?? null,
    loading,
    notice,
    setLoading,
    setNotice,
    workflowSettings: visible?.settings ?? null
  };
}

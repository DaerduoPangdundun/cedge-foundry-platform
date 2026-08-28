import { useEffect, useState } from "react";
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

export function useWorkflowLineageRuntime({
  currentProjectId,
  i18n,
  loadFullGraph,
  runtimeId
}: {
  currentProjectId: string | null;
  i18n: I18nApi;
  loadFullGraph: boolean;
  runtimeId?: string;
}) {
  const [lineage, setLineage] = useState<WorkflowLineageResponse | null>(null);
  const [workflowSettings, setWorkflowSettings] = useState<WorkflowLineageSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        if (loadFullGraph) {
          const response = await loadWorkflowLineage(currentProjectId, i18n.locale);
          if (cancelled) return;
          setLineage(response);
          setWorkflowSettings(response.settings);
        } else {
          const response = await loadWorkflowLineageSettings(currentProjectId, i18n.locale);
          if (cancelled) return;
          setLineage(null);
          setWorkflowSettings(response.settings);
        }
      } catch (error: unknown) {
        if (cancelled) return;
        setLineage(null);
        setWorkflowSettings(null);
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
  }, [currentProjectId, i18n.locale, loadFullGraph, runtimeId]);

  return {
    lineage,
    loading,
    notice,
    setLineage,
    setLoading,
    setNotice,
    setWorkflowSettings,
    workflowSettings
  };
}

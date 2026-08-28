import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import type {
  WorkflowLineageGraphState,
  WorkflowLineageResponse,
  WorkflowLineageSettings
} from "#shared/workflow-lineage";
import { ApiError } from "../../../shared/api";
import type { I18nApi, MessageKey } from "../../../i18n";
import {
  writeWorkflowLineageLayout,
  type WorkflowLineageLayoutStorage
} from "../domain/WorkflowLineageModel";
import { saveWorkflowLineageSettings } from "../client/workflowLineageClient";

export function useWorkflowLineageGraphPersistence({
  currentGraphState,
  currentProjectId,
  i18n,
  layout,
  layoutStorageKey,
  setLineage,
  setNotice,
  setWorkflowSettings,
  workflowName
}: {
  currentGraphState: () => WorkflowLineageGraphState;
  currentProjectId: string | null;
  i18n: I18nApi;
  layout: WorkflowLineageLayoutStorage;
  layoutStorageKey: string;
  setLineage: Dispatch<SetStateAction<WorkflowLineageResponse | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setWorkflowSettings: Dispatch<SetStateAction<WorkflowLineageSettings | null>>;
  workflowName: string;
}) {
  const [saving, setSaving] = useState(false);
  const {
    leftCollapsed,
    nodePositions,
    previewCollapsed,
    rightCollapsed,
    viewport
  } = layout;

  const persistGraphState = useCallback(async (
    graph: WorkflowLineageGraphState,
    successNotice: MessageKey
  ): Promise<boolean> => {
    setSaving(true);
    setNotice(null);
    try {
      const response = await saveWorkflowLineageSettings(currentProjectId, {
        workflowName,
        graph
      });
      setWorkflowSettings(response.settings);
      setLineage((current) => current ? {
        ...current,
        workflowName: response.settings.workflowName,
        settings: response.settings
      } : current);
      writeWorkflowLineageLayout({
        version: 2,
        leftCollapsed,
        nodePositions,
        previewCollapsed,
        rightCollapsed,
        viewport
      }, layoutStorageKey);
      setNotice(i18n.t(successNotice));
      return true;
    } catch (error) {
      const detail = error instanceof ApiError ? error.message : "";
      setNotice([i18n.t("workflowLineage.notice.graphSaveFailed"), detail].filter(Boolean).join(" "));
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    currentProjectId,
    i18n,
    layoutStorageKey,
    leftCollapsed,
    nodePositions,
    previewCollapsed,
    rightCollapsed,
    setLineage,
    setNotice,
    setWorkflowSettings,
    viewport,
    workflowName
  ]);

  const saveLayoutSnapshot = useCallback(async (): Promise<boolean> => {
    return persistGraphState(currentGraphState(), "workflowLineage.notice.graphSaved");
  }, [currentGraphState, persistGraphState]);

  return {
    persistGraphState,
    saveLayoutSnapshot,
    saving
  };
}

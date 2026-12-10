import { useCallback, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  WorkflowLineageGraphState,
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
  acceptSettings,
  currentGraphState,
  currentProjectId,
  graphRevision,
  i18n,
  layout,
  layoutStorageKey,
  onGraphSaved,
  readOnly = false,
  setNotice
}: {
  acceptSettings: (settings: WorkflowLineageSettings) => WorkflowLineageSettings | null;
  currentGraphState: () => WorkflowLineageGraphState;
  currentProjectId: string | null;
  graphRevision?: string;
  i18n: I18nApi;
  layout: WorkflowLineageLayoutStorage;
  layoutStorageKey: string;
  onGraphSaved?: (revision: string | undefined, previousRevision: string | undefined) => void;
  readOnly?: boolean;
  setNotice: Dispatch<SetStateAction<string | null>>;
}) {
  const scope = useMemo(() => ({ currentProjectId, layoutStorageKey }), [currentProjectId, layoutStorageKey]);
  const currentScope = useRef(scope);
  useLayoutEffect(() => { currentScope.current = scope; }, [scope]);
  const inFlightProjects = useRef(new Set<string | null>());
  const [savingProjects, setSavingProjects] = useState<ReadonlySet<string | null>>(() => new Set());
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
    if (readOnly || currentScope.current !== scope || inFlightProjects.current.has(scope.currentProjectId)) return false;
    inFlightProjects.current.add(scope.currentProjectId);
    setSavingProjects(new Set(inFlightProjects.current));
    setNotice(null);
    try {
      const response = await saveWorkflowLineageSettings(scope.currentProjectId, {
        graph,
        ...(graphRevision === undefined ? {} : { expectedGraphRevision: graphRevision })
      }, i18n.locale);
      if (currentScope.current !== scope) return false;
      const latestSettings = acceptSettings(response.settings);
      if (!latestSettings) return false;
      onGraphSaved?.(response.settings.graphRevision, graphRevision);
      if (latestSettings.graphRevision === response.settings.graphRevision) {
        writeWorkflowLineageLayout({
          version: 2,
          leftCollapsed,
          nodePositions,
          previewCollapsed,
          rightCollapsed,
          viewport
        }, scope.layoutStorageKey);
      }
      setNotice(i18n.t(successNotice));
      return true;
    } catch (error) {
      if (currentScope.current !== scope) return false;
      if (error instanceof ApiError && error.status === 409) {
        setNotice(i18n.t("workflowLineage.notice.graphSaveConflict"));
        return false;
      }
      const detail = error instanceof ApiError ? error.message : "";
      setNotice([i18n.t("workflowLineage.notice.graphSaveFailed"), detail].filter(Boolean).join(" "));
      return false;
    } finally {
      inFlightProjects.current.delete(scope.currentProjectId);
      setSavingProjects(new Set(inFlightProjects.current));
    }
  }, [
    acceptSettings,
    graphRevision,
    i18n,
    leftCollapsed,
    nodePositions,
    onGraphSaved,
    previewCollapsed,
    readOnly,
    rightCollapsed,
    scope,
    setNotice,
    viewport
  ]);

  const saveLayoutSnapshot = useCallback(async (): Promise<boolean> => {
    return persistGraphState(currentGraphState(), "workflowLineage.notice.graphSaved");
  }, [currentGraphState, persistGraphState]);

  return {
    persistGraphState,
    saveLayoutSnapshot,
    saving: savingProjects.has(currentProjectId)
  };
}

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type {
  WorkflowLineageResponse,
  WorkflowLineageSettings
} from "#shared/workflow-lineage";
import { ApiError } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import { saveWorkflowLineageSettings } from "../client/workflowLineageClient";

export function useWorkflowLineageTitle({
  currentProjectId,
  fixedName,
  i18n,
  usePersistedName = true,
  setLineage,
  setNotice,
  setWorkflowSettings,
  workflowSettings
}: {
  currentProjectId: string | null;
  fixedName: string | null;
  i18n: I18nApi;
  usePersistedName?: boolean;
  setLineage: Dispatch<SetStateAction<WorkflowLineageResponse | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setWorkflowSettings: Dispatch<SetStateAction<WorkflowLineageSettings | null>>;
  workflowSettings: WorkflowLineageSettings | null;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [override, setOverride] = useState<string | null>(null);
  const workflowName = fixedName
    ?? override
    ?? (usePersistedName ? workflowSettings?.workflowName : undefined)
    ?? i18n.t("workflowLineage.newWorkflow");

  useEffect(() => {
    setOverride(null);
    setEditing(false);
  }, [currentProjectId]);

  useEffect(() => {
    if (override && workflowSettings?.workflowName === override) setOverride(null);
  }, [override, workflowSettings?.workflowName]);

  useEffect(() => {
    if (!editing) setDraft(workflowName);
  }, [editing, workflowName]);

  function startEditing() {
    setDraft(workflowName);
    setEditing(true);
    setNotice(null);
  }

  function cancelEditing() {
    setDraft(workflowName);
    setEditing(false);
  }

  async function save(nextValue = draft) {
    const nextName = nextValue.trim();
    if (!nextName) {
      setNotice(i18n.t("workflowLineage.notice.nameRequired"));
      return;
    }
    if (nextName === workflowName) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const response = await saveWorkflowLineageSettings(currentProjectId, {
        workflowName: nextName
      });
      setOverride(response.settings.workflowName);
      setWorkflowSettings(response.settings);
      setLineage((current) => current ? {
        ...current,
        workflowName: response.settings.workflowName,
        settings: response.settings
      } : current);
      setDraft(response.settings.workflowName);
      setEditing(false);
      setNotice(i18n.t("workflowLineage.notice.nameSaved"));
    } catch (error) {
      const detail = error instanceof ApiError ? error.message : "";
      setNotice([i18n.t("workflowLineage.notice.nameSaveFailed"), detail].filter(Boolean).join(" "));
    } finally {
      setSaving(false);
    }
  }

  return {
    cancelEditing,
    draft,
    editing,
    save,
    saving,
    setDraft,
    startEditing,
    workflowName
  };
}

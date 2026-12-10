import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { WorkflowLineageSettings } from "#shared/workflow-lineage";
import { ApiError } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import { saveWorkflowLineageSettings } from "../client/workflowLineageClient";

export function useWorkflowLineageTitle({
  acceptSettings,
  currentProjectId,
  fixedName,
  i18n,
  usePersistedName = true,
  setNotice,
  workflowSettings
}: {
  acceptSettings: (settings: WorkflowLineageSettings) => WorkflowLineageSettings | null;
  currentProjectId: string | null;
  fixedName: string | null;
  i18n: I18nApi;
  usePersistedName?: boolean;
  setNotice: Dispatch<SetStateAction<string | null>>;
  workflowSettings: WorkflowLineageSettings | null;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [hasSavedName, setHasSavedName] = useState(false);
  const activeSave = useRef<symbol | null>(null);
  const editingRevision = useRef<string | undefined>(undefined);
  const workflowName = fixedName
    ?? (usePersistedName || hasSavedName ? workflowSettings?.workflowName : undefined)
    ?? i18n.t("workflowLineage.newWorkflow");

  useLayoutEffect(() => {
    setHasSavedName(false);
    setEditing(false);
    setSaving(false);
    return () => { activeSave.current = null; };
  }, [acceptSettings, currentProjectId]);

  useEffect(() => {
    if (!editing) setDraft(workflowName);
  }, [editing, workflowName]);

  function startEditing() {
    editingRevision.current = workflowSettings?.nameRevision;
    setDraft(workflowName);
    setEditing(true);
    setNotice(null);
  }

  function cancelEditing() {
    setDraft(workflowName);
    setEditing(false);
  }

  async function save(nextValue = draft) {
    if (activeSave.current) return;
    const nextName = nextValue.trim();
    if (!nextName) {
      setNotice(i18n.t("workflowLineage.notice.nameRequired"));
      return;
    }
    if (nextName === workflowName) {
      setEditing(false);
      return;
    }
    const save = Symbol();
    activeSave.current = save;
    setSaving(true);
    setNotice(null);
    try {
      const expectedNameRevision = editing ? editingRevision.current : workflowSettings?.nameRevision;
      const response = await saveWorkflowLineageSettings(currentProjectId, {
        workflowName: nextName,
        ...(expectedNameRevision === undefined ? {} : { expectedNameRevision })
      }, i18n.locale);
      if (activeSave.current !== save) return;
      const latestSettings = acceptSettings(response.settings);
      if (!latestSettings) return;
      setHasSavedName(true);
      setDraft(latestSettings.workflowName);
      setEditing(false);
      setNotice(i18n.t("workflowLineage.notice.nameSaved"));
    } catch (error) {
      if (activeSave.current !== save) return;
      if (error instanceof ApiError && error.status === 409) {
        setNotice(i18n.t("workflowLineage.notice.nameSaveConflict"));
        return;
      }
      const detail = error instanceof ApiError ? error.message : "";
      setNotice([i18n.t("workflowLineage.notice.nameSaveFailed"), detail].filter(Boolean).join(" "));
    } finally {
      if (activeSave.current === save) {
        activeSave.current = null;
        setSaving(false);
      }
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

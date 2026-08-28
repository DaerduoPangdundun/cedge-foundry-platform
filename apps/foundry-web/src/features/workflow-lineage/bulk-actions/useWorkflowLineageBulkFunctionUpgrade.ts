import { useState } from "react";
import type { FoundryConfigDraftResponse } from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";
import { ApiError, apiPost } from "../../../shared/api";
import type { SectionId, Selection } from "../../../shared/types";
import type { WorkflowLineageFunctionUpgradeCandidate } from "./WorkflowLineageBulkFunctionUpgradeDialog";
import { workflowLineageFunctionUpgradePayload } from "./WorkflowLineageBulkOperations";

export function useWorkflowLineageBulkFunctionUpgrade({
  currentProjectId,
  i18n,
  onNavigate,
  onReload,
  onSelect
}: {
  currentProjectId: string | null;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onReload: () => Promise<unknown>;
  onSelect: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<WorkflowLineageFunctionUpgradeCandidate[]>([]);

  function openDialog(nextCandidates: readonly WorkflowLineageFunctionUpgradeCandidate[]) {
    setCandidates(nextCandidates.map((candidate) => ({ ...candidate })));
    setOpen(true);
  }

  function closeDialog() {
    if (busy) return;
    setOpen(false);
    setCandidates([]);
  }

  function toggleCandidate(actionTypeId: string, selected: boolean) {
    setCandidates((current) => current.map((candidate) => candidate.actionTypeId === actionTypeId
      ? { ...candidate, selected }
      : candidate));
  }

  async function createDrafts() {
    const targets = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
    if (!targets.length || !currentProjectId) return;
    const targetIds = new Set(targets.map((candidate) => candidate.actionTypeId));
    setBusy(true);
    setCandidates((current) => current.map((candidate) => targetIds.has(candidate.actionTypeId)
      ? { ...candidate, state: "creating", error: undefined }
      : candidate));
    await Promise.all(targets.map(async (candidate) => {
      const projectBinding = {
        projectId: candidate.projectId,
        ...(candidate.resourceId ? { resourceId: candidate.resourceId } : {}),
        ...(candidate.resourceType ? { resourceType: candidate.resourceType } : {}),
        ...(candidate.resourceName ? { resourceName: candidate.resourceName } : {})
      };
      try {
        const response = await apiPost<FoundryConfigDraftResponse>("/api/foundry-config/drafts", {
          kind: "action_type",
          title: candidate.title,
          projectId: candidate.projectId,
          ...(candidate.resourceId ? { resourceId: candidate.resourceId } : {}),
          ...(candidate.resourceType ? { resourceType: candidate.resourceType } : {}),
          ...(candidate.resourceName ? { resourceName: candidate.resourceName } : {}),
          projectBinding,
          payload: {
            ...workflowLineageFunctionUpgradePayload(candidate.sourcePayload, candidate.latestVersion),
            id: candidate.actionTypeId,
            projectId: candidate.projectId,
            ...(candidate.resourceId ? { resourceId: candidate.resourceId } : {}),
            ...(candidate.resourceType ? { resourceType: candidate.resourceType } : {}),
            ...(candidate.resourceName ? { resourceName: candidate.resourceName } : {}),
            projectBinding
          },
          notes: [i18n.t("workflowLineage.bulkFunctionUpgrade.draftNote", {
            currentVersion: candidate.currentVersion,
            functionId: candidate.functionId,
            latestVersion: candidate.latestVersion
          })]
        });
        setCandidates((current) => current.map((item) => item.actionTypeId === candidate.actionTypeId
          ? { ...item, createdDraft: response.draft, selected: false, state: "created", error: undefined }
          : item));
      } catch (createError) {
        setCandidates((current) => current.map((item) => item.actionTypeId === candidate.actionTypeId
          ? { ...item, state: "failed", error: createError instanceof ApiError ? createError.message : i18n.t("workflowLineage.bulkFunctionUpgrade.createFailed") }
          : item));
      }
    }));
    setBusy(false);
    await onReload();
  }

  function openDraft(candidate: WorkflowLineageFunctionUpgradeCandidate) {
    const draft = candidate.createdDraft;
    if (!draft) return;
    onSelect({ type: "foundryConfigDraft", id: draft.draftId, payload: draft });
    onNavigate("ontology");
    setOpen(false);
  }

  return {
    busy,
    candidates,
    closeDialog,
    createDrafts,
    open,
    openDialog,
    openDraft,
    toggleCandidate
  };
}

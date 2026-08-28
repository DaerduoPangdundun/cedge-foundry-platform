import { useState } from "react";
import type {
  FoundryConfigDraftResponse,
  FoundryConfigOntologyResourcesDeletePreflightResponse
} from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";
import { ApiError, apiPost } from "../../../shared/api";
import type { SectionId, Selection } from "../../../shared/types";

export function useWorkflowLineageBulkDelete({
  currentProjectId,
  i18n,
  onNavigate,
  onNotice,
  onReload,
  onSelect
}: {
  currentProjectId: string | null;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onNotice: (message: string) => void;
  onReload: () => Promise<unknown>;
  onSelect: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [objectTypeIds, setObjectTypeIds] = useState<string[]>([]);
  const [actionTypeIds, setActionTypeIds] = useState<string[]>([]);
  const [preflight, setPreflight] = useState<FoundryConfigOntologyResourcesDeletePreflightResponse | null>(null);

  async function openDialog(nextObjectTypeIdsInput: readonly string[], nextActionTypeIdsInput: readonly string[]) {
    if (!currentProjectId || nextObjectTypeIdsInput.length + nextActionTypeIdsInput.length < 2) return;
    const nextObjectTypeIds = Array.from(new Set(nextObjectTypeIdsInput));
    const nextActionTypeIds = Array.from(new Set(nextActionTypeIdsInput));
    setObjectTypeIds(nextObjectTypeIds);
    setActionTypeIds(nextActionTypeIds);
    setPreflight(null);
    setError(null);
    setOpen(true);
    setBusy(true);
    try {
      const response = await apiPost<FoundryConfigOntologyResourcesDeletePreflightResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete/preflight",
        { projectId: currentProjectId, objectTypeIds: nextObjectTypeIds, actionTypeIds: nextActionTypeIds }
      );
      setPreflight(response);
    } catch (preflightError) {
      setError(preflightError instanceof ApiError ? preflightError.message : i18n.t("workflowLineage.bulkDelete.preflightFailed"));
    } finally {
      setBusy(false);
    }
  }

  function closeDialog() {
    if (busy) return;
    setOpen(false);
    setPreflight(null);
    setError(null);
    setObjectTypeIds([]);
    setActionTypeIds([]);
  }

  async function createProposal() {
    const resourceCount = objectTypeIds.length + actionTypeIds.length;
    if (!currentProjectId || !preflight?.canCreateDraft || resourceCount < 2) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete",
        {
          projectId: currentProjectId,
          objectTypeIds,
          actionTypeIds,
          title: i18n.t("workflowLineage.bulkDelete.proposalTitle", { count: i18n.number(resourceCount) }),
          notes: [i18n.t("workflowLineage.bulkDelete.proposalNote")]
        }
      );
      setOpen(false);
      setPreflight(null);
      setObjectTypeIds([]);
      setActionTypeIds([]);
      await onReload();
      onNotice(i18n.t("workflowLineage.notice.bulkDeleteProposalCreated", { count: i18n.number(resourceCount) }));
      onSelect({ type: "foundryConfigDraft", id: response.draft.draftId, payload: response.draft });
      onNavigate("ontology");
    } catch (proposalError) {
      setError(proposalError instanceof ApiError ? proposalError.message : i18n.t("workflowLineage.bulkDelete.createFailed"));
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    closeDialog,
    createProposal,
    error,
    open,
    openDialog,
    preflight
  };
}

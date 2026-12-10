import { useMemo, useRef, useState } from "react";
import type {
  FoundryConfigDraftResponse,
  FoundryConfigObjectTypeDeleteBinding,
  FoundryConfigOntologyResourcesDeletePreflightResponse,
  FoundryConfigOntologyResourcesDeleteRequest
} from "#shared/foundry-config";
import type { I18nApi } from "../../../i18n";
import { ApiError, apiPost } from "../../../shared/api";
import { objectTypeDeleteBinding } from "../../../shared/project-binding-model";

type DeleteSelection = Pick<FoundryConfigOntologyResourcesDeleteRequest, "objectTypeIds" | "actionTypeIds" | "objectTypeBindings"> & {
  projectId: string;
};

export function useWorkflowLineageBulkDelete({
  currentProjectId,
  i18n,
  onNotice,
  onOpenProposal,
  onReload
}: {
  currentProjectId: string | null;
  i18n: I18nApi;
  onNotice: (message: string) => void;
  onOpenProposal: (draftId: string) => void;
  onReload: () => Promise<unknown>;
}) {
  const scope = useMemo(() => ({ projectId: currentProjectId }), [currentProjectId]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const submitting = useRef<DeleteSelection | null>(null);
  const [dialog, setDialog] = useState<{
    scope: typeof scope;
    selection: DeleteSelection;
    busy: boolean;
    preflight?: FoundryConfigOntologyResourcesDeletePreflightResponse;
    error?: string;
  } | null>(null);
  const current = dialog?.scope === scope ? dialog : null;

  async function openDialog(
    nextObjectTypeIdsInput: readonly string[],
    nextActionTypeIdsInput: readonly string[],
    bindings: readonly FoundryConfigObjectTypeDeleteBinding[] = []
  ) {
    const nextObjectTypeIds = Array.from(new Set(nextObjectTypeIdsInput));
    const nextActionTypeIds = Array.from(new Set(nextActionTypeIdsInput));
    if (!currentProjectId || nextObjectTypeIds.length + nextActionTypeIds.length < 2) return;
    const selection: DeleteSelection = {
      projectId: currentProjectId,
      objectTypeIds: nextObjectTypeIds,
      actionTypeIds: nextActionTypeIds,
      ...(bindings.length ? { objectTypeBindings: [...bindings] } : {})
    };
    setDialog({ scope, selection, busy: true });
    try {
      const preflight = await apiPost<FoundryConfigOntologyResourcesDeletePreflightResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete/preflight",
        selection
      );
      setDialog(state => state?.selection === selection ? { ...state, busy: false, preflight } : state);
    } catch (preflightError) {
      const error = preflightError instanceof ApiError ? preflightError.message : i18n.t("workflowLineage.bulkDelete.preflightFailed");
      setDialog(state => state?.selection === selection ? { ...state, busy: false, error } : state);
    }
  }

  function closeDialog() {
    if (!current?.busy) setDialog(null);
  }

  async function createProposal() {
    if (!current?.preflight?.canCreateDraft || current.busy || submitting.current) return;
    const { selection, preflight } = current;
    if (activeScope.current !== current.scope) return;
    const objectTypeBindings = new Map((selection.objectTypeBindings ?? []).map(binding => [binding.objectTypeId, binding]));
    for (const item of preflight.objectTypes) {
      const binding = objectTypeDeleteBinding(item.objectTypeId, item, selection.projectId);
      if (binding) objectTypeBindings.set(binding.objectTypeId, binding);
    }
    const resourceCount = selection.objectTypeIds.length + selection.actionTypeIds.length;
    submitting.current = selection;
    setDialog({ ...current, busy: true, error: undefined });
    try {
      const response = await apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete",
        {
          ...selection,
          ...(objectTypeBindings.size ? { objectTypeBindings: [...objectTypeBindings.values()] } : {}),
          title: i18n.t("workflowLineage.bulkDelete.proposalTitle", { count: i18n.number(resourceCount) }),
          notes: [i18n.t("workflowLineage.bulkDelete.proposalNote")]
        }
      );
      setDialog(state => state?.selection === selection ? null : state);
      if (activeScope.current !== current.scope) return;
      await onReload().catch(() => undefined);
      if (activeScope.current !== current.scope) return;
      onNotice(i18n.t("workflowLineage.notice.bulkDeleteProposalCreated", { count: i18n.number(resourceCount) }));
      onOpenProposal(response.draft.draftId);
    } catch (proposalError) {
      const error = proposalError instanceof ApiError ? proposalError.message : i18n.t("workflowLineage.bulkDelete.createFailed");
      setDialog(state => state?.selection === selection ? { ...state, busy: false, error } : state);
    } finally {
      submitting.current = null;
    }
  }

  return {
    busy: current?.busy ?? false,
    closeDialog,
    createProposal,
    error: current?.error ?? null,
    open: current !== null,
    openDialog,
    preflight: current?.preflight ?? null
  };
}

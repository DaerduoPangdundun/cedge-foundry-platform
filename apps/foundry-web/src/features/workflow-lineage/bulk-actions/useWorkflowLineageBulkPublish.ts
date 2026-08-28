import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { SectionId, Selection } from "../../../shared/types";
import { ApiError } from "../../../shared/api";
import { publishWorkshopDraft } from "../../workshop/clients/workshopClient";
import type { WorkflowLineageWorkshopPublishCandidate } from "./WorkflowLineageBulkPublishDialog";

export function useWorkflowLineageBulkPublish({
  i18n,
  onNavigate,
  onReload,
  onSelect
}: {
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onReload: () => Promise<unknown>;
  onSelect: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<WorkflowLineageWorkshopPublishCandidate[]>([]);

  function openDialog(nextCandidates: readonly WorkflowLineageWorkshopPublishCandidate[]) {
    setCandidates(nextCandidates.map((candidate) => ({ ...candidate })));
    setOpen(true);
  }

  function closeDialog() {
    if (busy) return;
    setOpen(false);
    setCandidates([]);
  }

  function toggleCandidate(draftId: string, selected: boolean) {
    setCandidates((current) => current.map((candidate) => candidate.draftId === draftId
      ? { ...candidate, selected }
      : candidate));
  }

  async function publishSelected() {
    const targets = candidates.filter((candidate) => candidate.selected && (candidate.state === "ready" || candidate.state === "failed"));
    if (!targets.length) return;
    const targetIds = new Set(targets.map((candidate) => candidate.draftId));
    setBusy(true);
    setCandidates((current) => current.map((candidate) => targetIds.has(candidate.draftId)
      ? { ...candidate, state: "publishing", error: undefined }
      : candidate));
    await Promise.all(targets.map(async (candidate) => {
      try {
        const response = await publishWorkshopDraft({
          binding: {
            projectId: candidate.projectId,
            resourceId: candidate.resourceId,
            resourceType: "runtime-workshop",
            resourceName: candidate.title
          },
          draftId: candidate.draftId,
          notes: i18n.t("workflowLineage.bulkPublish.publishNote")
        });
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? {
            ...item,
            selected: false,
            state: "published",
            publishedDraftVersion: response.published.draftVersion,
            error: undefined
          }
          : item));
      } catch (error) {
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? { ...item, state: "failed", error: error instanceof ApiError ? error.message : i18n.t("workflowLineage.bulkPublish.publishFailed") }
          : item));
      }
    }));
    setBusy(false);
    await onReload();
  }

  function openWorkshop(candidate: WorkflowLineageWorkshopPublishCandidate) {
    onSelect({ type: "workshopDraft", id: candidate.draftId, payload: candidate });
    onNavigate("workshop");
    setOpen(false);
  }

  return {
    busy,
    candidates,
    closeDialog,
    open,
    openDialog,
    openWorkshop,
    publishSelected,
    toggleCandidate
  };
}

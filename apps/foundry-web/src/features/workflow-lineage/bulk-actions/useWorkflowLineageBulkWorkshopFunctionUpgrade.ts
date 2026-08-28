import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import { ApiError, apiPut } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import {
  workshopCandidateUpgrades,
  type WorkflowLineageWorkshopFunctionUpgradeCandidate,
  type WorkflowLineageWorkshopUpgradeStrategy
} from "./WorkflowLineageBulkWorkshopFunctionUpgradeDialog";
import { workflowLineageWorkshopFunctionUpgradePayload } from "./WorkflowLineageBulkOperations";

export function useWorkflowLineageBulkWorkshopFunctionUpgrade({
  i18n,
  onReload
}: {
  i18n: I18nApi;
  onReload: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<WorkflowLineageWorkshopFunctionUpgradeCandidate[]>([]);
  const [strategy, setStrategy] = useState<WorkflowLineageWorkshopUpgradeStrategy>("all");

  function openDialog(nextCandidates: readonly WorkflowLineageWorkshopFunctionUpgradeCandidate[]) {
    setCandidates(nextCandidates.map((candidate) => ({ ...candidate })));
    setStrategy("all");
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

  async function updateSelected() {
    const targets = candidates.flatMap((candidate) => {
      if (!candidate.selected || (candidate.state !== "ready" && candidate.state !== "failed")) return [];
      const upgrades = workshopCandidateUpgrades(candidate, strategy);
      return upgrades.length ? [{ candidate, upgrades }] : [];
    });
    if (!targets.length) return;
    const targetIds = new Set(targets.map(({ candidate }) => candidate.draftId));
    setBusy(true);
    setCandidates((current) => current.map((candidate) => targetIds.has(candidate.draftId)
      ? { ...candidate, state: "updating", error: undefined }
      : candidate));
    await Promise.all(targets.map(async ({ candidate, upgrades }) => {
      try {
        const nextPayload = workflowLineageWorkshopFunctionUpgradePayload(candidate.sourcePayload, upgrades);
        await apiPut(
          withProjectResourceQuery(
            `/api/workshop/drafts/${encodeURIComponent(candidate.draftId)}`,
            candidate.projectId,
            candidate.resourceId,
            "runtime-workshop"
          ),
          {
            appId: "workshop",
            projectId: candidate.projectId,
            resourceId: candidate.resourceId,
            resourceType: "runtime-workshop",
            resourceName: candidate.title,
            title: candidate.title,
            purpose: candidate.purpose,
            draft: nextPayload
          }
        );
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? { ...item, selected: false, state: "updated", sourcePayload: nextPayload, error: undefined }
          : item));
      } catch (updateError) {
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? { ...item, state: "failed", error: updateError instanceof ApiError ? updateError.message : i18n.t("workflowLineage.bulkWorkshopFunctionUpgrade.updateFailed") }
          : item));
      }
    }));
    setBusy(false);
    await onReload();
  }

  return {
    busy,
    candidates,
    closeDialog,
    open,
    openDialog,
    setStrategy,
    strategy,
    toggleCandidate,
    updateSelected
  };
}

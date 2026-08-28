import { useState } from "react";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { I18nApi } from "../../../i18n";
import { ApiError, apiGet, apiPost } from "../../../shared/api";
import {
  type WorkflowLineageModelOption,
  type WorkflowLineageModelReplacementCandidate
} from "./WorkflowLineageBulkModelReplacementDialog";
import { workflowLineageModelReplacementDefinition } from "./WorkflowLineageBulkOperations";

export function useWorkflowLineageBulkModelReplacement({
  i18n,
  onReload
}: {
  i18n: I18nApi;
  onReload: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<WorkflowLineageModelReplacementCandidate[]>([]);
  const [modelOptions, setModelOptions] = useState<WorkflowLineageModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceModelId, setSourceModelId] = useState("");
  const [targetModelId, setTargetModelId] = useState("");

  async function openDialog(nextCandidates: readonly WorkflowLineageModelReplacementCandidate[]) {
    const candidateCopies = nextCandidates.map((candidate) => ({ ...candidate }));
    const firstSourceModelId = candidateCopies.flatMap((candidate) => candidate.modelIds)[0] ?? "";
    setCandidates(candidateCopies);
    setSourceModelId(firstSourceModelId);
    setTargetModelId("");
    setModelOptions([]);
    setError(null);
    setOpen(true);
    setLoadingModels(true);
    try {
      const registry = await apiGet<PlatformModelResourceRegistryResponse>("/api/model-resources");
      setModelOptions(registry.assets
        .filter((asset) => asset.kind === "chat" && asset.status === "enabled")
        .map((asset) => ({ id: asset.assetId, label: asset.displayName, provider: asset.provider }))
        .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id)));
    } catch (loadError) {
      setError(loadError instanceof ApiError ? loadError.message : i18n.t("workflowLineage.bulkModelReplacement.modelsLoadFailed"));
    } finally {
      setLoadingModels(false);
    }
  }

  function closeDialog() {
    if (busy) return;
    setOpen(false);
    setCandidates([]);
    setModelOptions([]);
    setError(null);
  }

  function toggleCandidate(draftId: string, selected: boolean) {
    setCandidates((current) => current.map((candidate) => candidate.draftId === draftId
      ? { ...candidate, selected }
      : candidate));
  }

  function changeSourceModel(modelId: string) {
    setSourceModelId(modelId);
    setTargetModelId((current) => current === modelId ? "" : current);
    setCandidates((current) => current.map((candidate) => ({
      ...candidate,
      selected: candidate.state !== "updated" && candidate.modelIds.includes(modelId)
    })));
  }

  async function replaceSelected() {
    if (!sourceModelId || !targetModelId || sourceModelId === targetModelId) return;
    const targets = candidates.filter((candidate) =>
      candidate.selected
      && candidate.modelIds.includes(sourceModelId)
      && (candidate.state === "ready" || candidate.state === "failed")
    );
    if (!targets.length) return;
    const targetIds = new Set(targets.map((candidate) => candidate.draftId));
    setBusy(true);
    setCandidates((current) => current.map((candidate) => targetIds.has(candidate.draftId)
      ? { ...candidate, state: "updating", error: undefined }
      : candidate));
    await Promise.all(targets.map(async (candidate) => {
      const definition = workflowLineageModelReplacementDefinition(
        candidate.sourceDefinition,
        sourceModelId,
        targetModelId
      );
      try {
        await apiPost(`/api/projects/${encodeURIComponent(candidate.projectId)}/logic`, {
          draftId: candidate.draftId,
          resourceId: candidate.resourceId,
          resourceName: candidate.title,
          status: candidate.status,
          title: candidate.sourceDefinition.title,
          definition,
          ...(candidate.config ? { config: candidate.config } : {}),
          ...(candidate.inputDrafts ? { inputDrafts: candidate.inputDrafts } : {})
        });
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? {
            ...item,
            selected: false,
            state: "updated",
            sourceDefinition: definition,
            modelIds: item.modelIds.map((modelId) => modelId === sourceModelId ? targetModelId : modelId),
            error: undefined
          }
          : item));
      } catch (replaceError) {
        setCandidates((current) => current.map((item) => item.draftId === candidate.draftId
          ? { ...item, state: "failed", error: replaceError instanceof ApiError ? replaceError.message : i18n.t("workflowLineage.bulkModelReplacement.replaceFailed") }
          : item));
      }
    }));
    setBusy(false);
    await onReload();
  }

  return {
    busy,
    candidates,
    changeSourceModel,
    closeDialog,
    error,
    loadingModels,
    modelOptions,
    open,
    openDialog,
    replaceSelected,
    setTargetModelId,
    sourceModelId,
    targetModelId,
    toggleCandidate
  };
}

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import { materializePipelineMappingBlueprintState } from "../clients/pipelineWorkspaceClient";
import type { CanvasViewport, PipelineMappingBlueprintDraft } from "../core/pipelineTypes";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import { pipelineRemoteWorkspaceProjection } from "./usePipelineWorkspaceRemote";
import { persistPipelineMappingBlueprintBeforeMaterialize } from "./pipelineRuntimePolicy";

export function usePipelineMappingBlueprintController({
  applyWorkspaceView,
  i18n,
  markDeploymentDirtyIfBuilt,
  requestPipelineLayout,
  savePipelineWorkspace,
  scopedPipelineUrl,
  setMappingBlueprints,
  setNotice,
  setPipelineStarted,
  viewport,
  workspaceSaveState
}: {
  applyWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  i18n: I18nApi;
  markDeploymentDirtyIfBuilt: () => void;
  requestPipelineLayout: () => void;
  savePipelineWorkspace: () => Promise<boolean>;
  scopedPipelineUrl: (path: string) => string;
  setMappingBlueprints: Dispatch<SetStateAction<PipelineMappingBlueprintDraft[]>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setPipelineStarted: Dispatch<SetStateAction<boolean>>;
  viewport: CanvasViewport;
  workspaceSaveState: "dirty" | "saving" | "saved";
}) {
  const importPipelineMappingBlueprint = useCallback((draft: PipelineMappingBlueprintDraft) => {
    setMappingBlueprints((current) => [...current.filter((item) => item.id !== draft.id), draft]);
    setPipelineStarted(true);
    markDeploymentDirtyIfBuilt();
    setNotice(i18n.t("pipeline.mappingImport.created"));
  }, [i18n, markDeploymentDirtyIfBuilt, setMappingBlueprints, setNotice, setPipelineStarted]);

  const materializePipelineMappingBlueprint = useCallback(async (draftId: string) => {
    try {
      const persisted = await persistPipelineMappingBlueprintBeforeMaterialize(
        workspaceSaveState,
        savePipelineWorkspace
      );
      if (!persisted) return;
      const response = await materializePipelineMappingBlueprintState(scopedPipelineUrl, draftId);
      applyWorkspaceView(pipelineRemoteWorkspaceProjection(response.workspace, viewport).view);
      setNotice(i18n.t("pipeline.mappingImport.materialized"));
      requestPipelineLayout();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : i18n.t("pipeline.mappingImport.materializeFailed"));
    }
  }, [
    applyWorkspaceView,
    i18n,
    requestPipelineLayout,
    savePipelineWorkspace,
    scopedPipelineUrl,
    setNotice,
    viewport,
    workspaceSaveState
  ]);

  return { importPipelineMappingBlueprint, materializePipelineMappingBlueprint };
}

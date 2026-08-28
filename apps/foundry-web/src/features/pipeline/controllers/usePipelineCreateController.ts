import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { SectionId, Selection } from "../../../shared/types";
import { createPipelineWorkspaceResource } from "../clients/pipelineProjectResourceClient";
import type {
  PipelineCreateRequest,
  PipelineOutputsPanelMode,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";
import { pipelineUrlWithResourceBinding } from "../workspace/pipelineResourceBinding";

export function usePipelineCreateController({
  activeProjectId,
  i18n,
  onNavigate,
  onSelect,
  openPipelineDataPicker,
  openPipelineUploadDialog,
  requestPipelineLayout,
  setActiveNodeId,
  setNotice,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setPipelineStartMode,
  setPipelineStarted,
  setPreviewCollapsed
}: {
  activeProjectId: string | null | undefined;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
  openPipelineDataPicker: () => void;
  openPipelineUploadDialog: (options?: { resetPendingFiles?: boolean }) => void;
  requestPipelineLayout: () => void;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPipelineStartMode: Dispatch<SetStateAction<PipelineWelcomeActionId | null>>;
  setPipelineStarted: Dispatch<SetStateAction<boolean>>;
  setPreviewCollapsed: Dispatch<SetStateAction<boolean>>;
}) {
  return useCallback(async ({
    executionMode,
    name,
    startAction
  }: PipelineCreateRequest): Promise<boolean> => {
    if (!activeProjectId) {
      setNotice(i18n.t("pipeline.create.projectRequired"));
      return false;
    }
    try {
      const response = await createPipelineWorkspaceResource({
        executionMode,
        name: name.trim(),
        projectId: activeProjectId
      });
      const resource = response.resource;
      if (!resource?.resourceId) throw new Error(i18n.t("pipeline.create.failed"));
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", pipelineUrlWithResourceBinding(window.location.href, {
          projectId: activeProjectId,
          resourceId: resource.resourceId,
          resourceName: resource.name,
          resourceType: "data-pipeline"
        }));
      }
      onSelect({
        type: "projectCreatedResource",
        id: resource.resourceId,
        payload: resource
      });
      setPipelineStartMode(startAction);
      setPipelineStarted(true);
      setPreviewCollapsed(startAction === "manualEntry");
      setOutputsCollapsed(true);
      setOutputsPanelMode("outputs");
      if (startAction === "foundryData") {
        setActiveNodeId(null);
        openPipelineDataPicker();
      } else if (startAction === "uploadLocal" || startAction === "imageTable") {
        openPipelineUploadDialog({ resetPendingFiles: true });
      } else if (startAction === "importToFoundry") {
        onNavigate("dataConnection");
      }
      setNotice(i18n.t("pipeline.create.created", { name: resource.name }));
      requestPipelineLayout();
      return true;
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : i18n.t("pipeline.create.failed"));
      return false;
    }
  }, [
    activeProjectId,
    i18n,
    onNavigate,
    onSelect,
    openPipelineDataPicker,
    openPipelineUploadDialog,
    requestPipelineLayout,
    setActiveNodeId,
    setNotice,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPipelineStartMode,
    setPipelineStarted,
    setPreviewCollapsed
  ]);
}

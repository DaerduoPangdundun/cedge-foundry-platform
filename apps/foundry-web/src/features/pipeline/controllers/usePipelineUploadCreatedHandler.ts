import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import {
  localUploadNodeId,
  nodePositionsWithoutLocalUploadNodes
} from "../local/pipelineLocalUploads";
import type {
  PipelineLocalUploadRecord,
  PipelineNode,
  NodePosition,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";
import type { PipelineUploadCreated } from "./usePipelineUploadController";

export function usePipelineUploadCreatedHandler({
  i18n,
  localUploadNodes,
  markDeploymentDirtyIfBuilt,
  requestPipelineLayout,
  setActionMenuOpen,
  setActiveNodeId,
  setLocalUploads,
  setNodePositions,
  setNotice,
  setPipelineCoachVisible,
  setPipelineStarted,
  setPipelineStartMode,
  setPreviewCollapsed
}: {
  i18n: I18nApi;
  localUploadNodes: PipelineNode[];
  markDeploymentDirtyIfBuilt: () => void;
  requestPipelineLayout: () => void;
  setActionMenuOpen: (open: boolean) => void;
  setActiveNodeId: (nodeId: string | null) => void;
  setLocalUploads: Dispatch<SetStateAction<PipelineLocalUploadRecord[]>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNotice: (notice: string | null) => void;
  setPipelineCoachVisible: (visible: boolean) => void;
  setPipelineStarted: (started: boolean) => void;
  setPipelineStartMode: Dispatch<SetStateAction<PipelineWelcomeActionId | null>>;
  setPreviewCollapsed: (collapsed: boolean) => void;
}) {
  return useCallback(({ activeFileIndex = 0, pendingFileCount, record }: PipelineUploadCreated) => {
    setLocalUploads((current) => [record, ...current.filter((upload) => upload.resourceId !== record.resourceId)]);
    setNodePositions((current) => nodePositionsWithoutLocalUploadNodes(current, localUploadNodes));
    setPipelineStartMode("uploadLocal");
    setPipelineStarted(true);
    setPreviewCollapsed(false);
    setActiveNodeId(localUploadNodeId(record.resourceId, activeFileIndex));
    setActionMenuOpen(true);
    setPipelineCoachVisible(true);
    setNotice(i18n.t("pipeline.upload.createdNotice", { count: i18n.number(pendingFileCount) }));
    markDeploymentDirtyIfBuilt();
    requestPipelineLayout();
  }, [
    i18n,
    localUploadNodes,
    markDeploymentDirtyIfBuilt,
    requestPipelineLayout,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalUploads,
    setNodePositions,
    setNotice,
    setPipelineCoachVisible,
    setPipelineStarted,
    setPipelineStartMode,
    setPreviewCollapsed
  ]);
}

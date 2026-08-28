import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineDataConnectionInputBinding } from "#shared/pipeline";
import {
  recolorPipelineNodeViewStates,
  replacePipelineColorGroup
} from "../graph/pipelineColorGroupModel";
import {
  setPipelineNodeColor,
  setPipelineNodesHidden,
  togglePipelineNodeHidden
} from "../graph/pipelineNodeViewStateModel";
import { setPipelineSamplingStrategy } from "../domain/pipelineSamplingStrategyModel";
import { setPipelineSyncReadMode } from "../domain/pipelineSyncReadModeModel";
import type {
  PipelineColorGroupDefinition,
  PipelineNodeViewColor,
  PipelineSamplingStrategy,
  PipelineSyncReadMode
} from "../core/pipelineTypes";
import type { PipelineWorkspaceStateController } from "./usePipelineWorkspaceState";

export function usePipelineWorkspacePresentationCommands({
  i18n,
  markDeploymentDirtyIfBuilt,
  markWorkspaceDirty,
  requestPipelineLayout,
  setDataPickerOpen,
  setNotice,
  setSelectedTransformNodeIds,
  workspace
}: {
  i18n: I18nApi;
  markDeploymentDirtyIfBuilt: () => void;
  markWorkspaceDirty: () => void;
  requestPipelineLayout: () => void;
  setDataPickerOpen: Dispatch<SetStateAction<boolean>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedTransformNodeIds: Dispatch<SetStateAction<string[]>>;
  workspace: PipelineWorkspaceStateController;
}) {
  const markPresentationEdited = useCallback(() => {
    workspace.markWorkspaceEdited();
    markWorkspaceDirty();
  }, [markWorkspaceDirty, workspace.markWorkspaceEdited]);

  const setSyncReadMode = useCallback((nodeId: string, mode: PipelineSyncReadMode) => {
    workspace.setSyncReadModes((current) => setPipelineSyncReadMode(current, nodeId, mode));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setSyncReadModes]);

  const setSamplingStrategy = useCallback((nodeId: string, strategy: PipelineSamplingStrategy) => {
    workspace.setSamplingStrategies((current) => setPipelineSamplingStrategy(current, nodeId, strategy));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setSamplingStrategies]);

  const setNodeColor = useCallback((nodeId: string, color: PipelineNodeViewColor | null) => {
    workspace.setNodeViewStates((current) => setPipelineNodeColor(current, nodeId, color));
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setNodeViewStates]);

  const toggleNodeHidden = useCallback((nodeId: string) => {
    workspace.setNodeViewStates((current) => togglePipelineNodeHidden(current, nodeId));
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setNodeViewStates]);

  const setNodesHidden = useCallback((nodeIds: string[], hidden: boolean) => {
    workspace.setNodeViewStates((current) => setPipelineNodesHidden(current, nodeIds, hidden));
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setNodeViewStates]);

  const updateCollapsedColorGroups = useCallback((colors: PipelineNodeViewColor[]) => {
    workspace.setCollapsedColorGroups([...new Set(colors)]);
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setCollapsedColorGroups]);

  const updateColorGroups = useCallback((groups: PipelineColorGroupDefinition[]) => {
    workspace.setColorGroups(groups);
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setColorGroups]);

  const updateColorGroup = useCallback((
    previousColor: PipelineNodeViewColor | null,
    nextGroup: PipelineColorGroupDefinition | null
  ) => {
    workspace.setColorGroups((current) => nextGroup
      ? replacePipelineColorGroup(current, previousColor, nextGroup)
      : current.filter((group) => group.color !== previousColor));
    if (previousColor && (!nextGroup || nextGroup.color !== previousColor)) {
      workspace.setNodeViewStates((current) =>
        recolorPipelineNodeViewStates(current, previousColor, nextGroup?.color ?? null));
      workspace.setCollapsedColorGroups((current) => {
        const withoutPrevious = current.filter((color) => color !== previousColor);
        return nextGroup && current.includes(previousColor)
          ? [...new Set([...withoutPrevious, nextGroup.color])]
          : withoutPrevious;
      });
    }
    markPresentationEdited();
  }, [
    markPresentationEdited,
    workspace.setCollapsedColorGroups,
    workspace.setColorGroups,
    workspace.setNodeViewStates
  ]);

  const selectColorGroupNodes = useCallback((nodeIds: string[]) => {
    setSelectedTransformNodeIds(nodeIds);
    workspace.setActiveNodeId(nodeIds[0] ?? null);
  }, [setSelectedTransformNodeIds, workspace.setActiveNodeId]);

  const updateNodeFolders = useCallback<typeof workspace.setNodeFolders>((nextFolders) => {
    workspace.setNodeFolders(nextFolders);
    markPresentationEdited();
  }, [markPresentationEdited, workspace.setNodeFolders]);

  const applyPipelineDataSelection = useCallback((bindings: PipelineDataConnectionInputBinding[]) => {
    const selectedSyncCount = bindings.reduce((count, binding) => count + binding.syncIds.length, 0);
    workspace.setDataConnectionInputs(bindings);
    setDataPickerOpen(false);
    workspace.setPipelineStarted(true);
    workspace.setActiveNodeId(null);
    workspace.setPreviewCollapsed(false);
    workspace.setPreviewTab("selection");
    setNotice(i18n.t("pipeline.dataPicker.added", { count: i18n.number(selectedSyncCount) }));
    markDeploymentDirtyIfBuilt();
    requestPipelineLayout();
  }, [
    i18n,
    markDeploymentDirtyIfBuilt,
    requestPipelineLayout,
    setDataPickerOpen,
    setNotice,
    workspace.setActiveNodeId,
    workspace.setDataConnectionInputs,
    workspace.setPipelineStarted,
    workspace.setPreviewCollapsed,
    workspace.setPreviewTab
  ]);

  return {
    applyPipelineDataSelection,
    markCanvasWorkspaceEdited: markPresentationEdited,
    selectColorGroupNodes,
    setNodeColor,
    setNodesHidden,
    setSamplingStrategy,
    setSyncReadMode,
    toggleNodeHidden,
    updateCollapsedColorGroups,
    updateColorGroup,
    updateColorGroups,
    updateNodeFolders
  };
}

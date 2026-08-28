import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import type {
  PipelineLocalDeploymentStatus,
  PipelineNodeContextMenuState,
  PipelineNodeRenameState
} from "../core/pipelineTypes";
import {
  pipelineWorkspaceSnapshotFromViewState,
  type PipelineWorkspaceViewState
} from "../workspace/pipelineWorkspaceViewModel";
import type { JoinConfig, JoinDraft } from "../core/pipelineTypes";

export interface PipelineWorkspaceLifecycleController {
  applyLocalWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  applyRemoteWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  currentPipelineWorkspace: (deploymentStatus?: PipelineLocalDeploymentStatus) => PipelineWorkspaceState | null;
  currentPipelineWorkspaceForResource: (input: {
    deploymentStatus?: PipelineLocalDeploymentStatus;
    resourceId: string;
    resourceName?: string | null;
  }) => PipelineWorkspaceState | null;
  resetWorkspaceTransientState: () => void;
}

export function pipelineWorkspaceSnapshotForScope({
  activeProjectId,
  activeResourceId,
  deploymentStatus,
  pipelineNameLabel,
  view
}: {
  activeProjectId: string | null;
  activeResourceId: string | null;
  deploymentStatus: PipelineLocalDeploymentStatus;
  pipelineNameLabel: string;
  view: PipelineWorkspaceViewState;
}): PipelineWorkspaceState | null {
  return pipelineWorkspaceSnapshotFromViewState({
    projectId: activeProjectId,
    resourceId: activeResourceId,
    resourceName: pipelineNameLabel,
    deploymentStatus,
    view
  });
}

export function usePipelineWorkspaceLifecycleController({
  activeProjectId,
  activeResourceId,
  applyWorkspaceView,
  currentWorkspaceView,
  defaultTransformPathName,
  localDeploymentStatus,
  pipelineNameLabel,
  resetDeploymentTransientStateRef,
  resetPipelineUploadDialogRef,
  setActionMenuOpen,
  setAppliedJoinConfigId,
  setJoinConfig,
  setJoinDraft,
  setLayoutRequest,
  setModelPickerOpen,
  setNodeContextMenu,
  setNodeRename,
  setOutputTypeMenuOpen,
  setTransformEditorNodeId,
  setTransformPathName
}: {
  activeProjectId: string | null;
  activeResourceId: string | null;
  applyWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  currentWorkspaceView: (deploymentStatus?: PipelineLocalDeploymentStatus) => PipelineWorkspaceViewState;
  defaultTransformPathName: string;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  pipelineNameLabel: string;
  resetDeploymentTransientStateRef: MutableRefObject<(() => void) | null>;
  resetPipelineUploadDialogRef: MutableRefObject<(() => void) | null>;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setAppliedJoinConfigId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setLayoutRequest: Dispatch<SetStateAction<number>>;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  setNodeContextMenu: Dispatch<SetStateAction<PipelineNodeContextMenuState>>;
  setNodeRename: Dispatch<SetStateAction<PipelineNodeRenameState>>;
  setOutputTypeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
  setTransformPathName: Dispatch<SetStateAction<string>>;
}): PipelineWorkspaceLifecycleController {
  const resetWorkspaceTransientState = useCallback(() => {
    resetDeploymentTransientStateRef.current?.();
    resetPipelineUploadDialogRef.current?.();
    setNodeContextMenu(null);
    setNodeRename(null);
    setJoinDraft(null);
    setJoinConfig(null);
    setAppliedJoinConfigId(null);
    setTransformEditorNodeId(null);
    setTransformPathName(defaultTransformPathName);
    setActionMenuOpen(false);
    setModelPickerOpen(false);
    setOutputTypeMenuOpen(false);
  }, [
    defaultTransformPathName,
    resetDeploymentTransientStateRef,
    resetPipelineUploadDialogRef,
    setActionMenuOpen,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinDraft,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodeRename,
    setOutputTypeMenuOpen,
    setTransformEditorNodeId,
    setTransformPathName
  ]);

  const applyRemoteWorkspaceView = useCallback((view: PipelineWorkspaceViewState) => {
    applyWorkspaceView(view);
    resetWorkspaceTransientState();
    setLayoutRequest((current) => current + 1);
  }, [applyWorkspaceView, resetWorkspaceTransientState, setLayoutRequest]);

  const applyLocalWorkspaceView = useCallback((view: PipelineWorkspaceViewState) => {
    applyWorkspaceView(view);
    resetWorkspaceTransientState();
  }, [applyWorkspaceView, resetWorkspaceTransientState]);

  const currentPipelineWorkspace = useCallback((
    deploymentStatus: PipelineLocalDeploymentStatus = localDeploymentStatus
  ) => pipelineWorkspaceSnapshotForScope({
    activeProjectId,
    activeResourceId,
    deploymentStatus,
    pipelineNameLabel,
    view: currentWorkspaceView(deploymentStatus)
  }), [
    activeProjectId,
    activeResourceId,
    currentWorkspaceView,
    localDeploymentStatus,
    pipelineNameLabel
  ]);

  const currentPipelineWorkspaceForResource = useCallback(({
    deploymentStatus = localDeploymentStatus,
    resourceId,
    resourceName
  }: {
    deploymentStatus?: PipelineLocalDeploymentStatus;
    resourceId: string;
    resourceName?: string | null;
  }) => pipelineWorkspaceSnapshotForScope({
    activeProjectId,
    activeResourceId: resourceId,
    deploymentStatus,
    pipelineNameLabel: resourceName ?? pipelineNameLabel,
    view: currentWorkspaceView(deploymentStatus)
  }), [
    activeProjectId,
    currentWorkspaceView,
    localDeploymentStatus,
    pipelineNameLabel
  ]);

  return {
    applyLocalWorkspaceView,
    applyRemoteWorkspaceView,
    currentPipelineWorkspace,
    currentPipelineWorkspaceForResource,
    resetWorkspaceTransientState
  };
}

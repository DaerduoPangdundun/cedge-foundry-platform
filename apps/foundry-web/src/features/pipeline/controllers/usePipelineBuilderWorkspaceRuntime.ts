import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type {
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord, Selection } from "../../../shared/types";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { createPipelineWorkspaceResource } from "../clients/pipelineProjectResourceClient";
import { defaultViewport } from "../core/pipelineConstants";
import { pipelineUrlWithResourceBinding } from "../workspace/pipelineResourceBinding";
import type { PipelineResourceBinding } from "../workspace/pipelineResourceBinding";
import type {
  JoinConfig,
  JoinDraft,
  PipelineDeploymentRecord,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNodeContextMenuState,
  PipelineNodeRenameState,
  PipelineOutputsPanelMode
} from "../core/pipelineTypes";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import {
  usePipelineOutputPanelLayoutRequest
} from "./usePipelineBuilderUiController";
import {
  usePipelineDeploymentController,
  type PipelineDeploymentController
} from "./usePipelineDeploymentController";
import { usePipelineWorkspaceLifecycleController } from "./usePipelineWorkspaceLifecycleController";
import { usePipelineWorkspaceLocalCache } from "./usePipelineWorkspaceLocalCache";
import { usePipelineWorkspaceRemote, type PipelineWorkspaceResourceVersion } from "./usePipelineWorkspaceRemote";

export function pipelineCreatedResourceBindingAfterPersist({
  resource,
  response,
  workspace
}: {
  resource: Pick<PlatformProjectResourceRecord, "name" | "resourceId"> | null;
  response: PipelineWorkspaceResponse | PipelineWorkspaceDeployResponse;
  workspace: PipelineWorkspaceState;
}): PipelineResourceBinding | null {
  if (
    !resource ||
    response.projectBinding.projectId !== workspace.projectBinding.projectId ||
    response.projectBinding.resourceId !== resource.resourceId
  ) {
    return null;
  }
  return {
    projectId: response.projectBinding.projectId,
    resourceId: resource.resourceId,
    resourceType: "data-pipeline",
    resourceName: resource.name
  };
}

export function usePipelineBuilderWorkspaceRuntime({
  activeProjectId,
  canPublishOntology,
  activeResourceId,
  applyWorkspaceView,
  currentWorkspaceView,
  defaultTransformPathName,
  hydrateFromCache = true,
  hydrateFromRemote = true,
  remoteHydrationKey,
  i18n,
  layoutStorageKey,
  localDeploymentStatus,
  localOutputs,
  deploymentRecord,
  forceResourceWorkspaceStarted = false,
  getWorkspaceEditRevision,
  onNotice,
  onSelect,
  onRunningChange,
  outputsCollapsed,
  outputsPanelMode,
  pipelineNameLabel,
  requestPipelineLayout,
  resetDeploymentTransientStateRef,
  resetPipelineUploadDialogRef,
  scopedPipelineUrl,
  setActionMenuOpen,
  setAppliedJoinConfigId,
  setJoinConfig,
  setJoinDraft,
  setLayoutRequest,
  setLocalDeploymentStatus,
  setDeployment,
  setModelPickerOpen,
  setNodeContextMenu,
  setNodeRename,
  setOutputTypeMenuOpen,
  setTransformEditorNodeId,
  setTransformPathName
}: {
  activeProjectId: string | null;
  canPublishOntology: boolean;
  activeResourceId: string | null;
  applyWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  currentWorkspaceView: (deploymentStatus?: PipelineLocalDeploymentStatus) => PipelineWorkspaceViewState;
  defaultTransformPathName: string;
  hydrateFromCache?: boolean;
  hydrateFromRemote?: boolean;
  remoteHydrationKey?: string;
  i18n: I18nApi;
  layoutStorageKey: string;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  deploymentRecord: PipelineDeploymentRecord | null;
  forceResourceWorkspaceStarted?: boolean;
  getWorkspaceEditRevision: () => number;
  onNotice: (notice: string | null) => void;
  onSelect: (selection: Selection) => void;
  onRunningChange: Dispatch<SetStateAction<boolean>>;
  outputsCollapsed: boolean;
  outputsPanelMode: PipelineOutputsPanelMode;
  pipelineNameLabel: string;
  requestPipelineLayout: () => void;
  resetDeploymentTransientStateRef: MutableRefObject<(() => void) | null>;
  resetPipelineUploadDialogRef: MutableRefObject<(() => void) | null>;
  scopedPipelineUrl: ScopedPipelineUrl;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setAppliedJoinConfigId: Dispatch<SetStateAction<string | null>>;
  setJoinConfig: Dispatch<SetStateAction<JoinConfig | null>>;
  setJoinDraft: Dispatch<SetStateAction<JoinDraft | null>>;
  setLayoutRequest: Dispatch<SetStateAction<number>>;
  setLocalDeploymentStatus: Dispatch<SetStateAction<PipelineLocalDeploymentStatus>>;
  setDeployment: Dispatch<SetStateAction<PipelineDeploymentRecord | null>>;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  setNodeContextMenu: Dispatch<SetStateAction<PipelineNodeContextMenuState>>;
  setNodeRename: Dispatch<SetStateAction<PipelineNodeRenameState | null>>;
  setOutputTypeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setTransformEditorNodeId: Dispatch<SetStateAction<string | null>>;
  setTransformPathName: Dispatch<SetStateAction<string>>;
}): PipelineDeploymentController & {
  acknowledgeResourceMetadataUpdate: (version: PipelineWorkspaceResourceVersion, previousUpdatedAt: string) => void;
  currentPipelineWorkspace: (
    deploymentStatus?: PipelineLocalDeploymentStatus
  ) => PipelineWorkspaceState | null;
  workspaceHydrationLoading: boolean;
  workspacePersistenceReady: boolean;
  outputCapabilities: import("#shared/pipeline").PipelineOutputRuntimeCapabilities | undefined;
} {
  const pendingCreatedPipelineResourceRef = useRef<PlatformProjectResourceRecord | null>(null);
  const {
    applyLocalWorkspaceView,
    applyRemoteWorkspaceView,
    currentPipelineWorkspace,
    currentPipelineWorkspaceForResource
  } = usePipelineWorkspaceLifecycleController({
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
  });

  const {
    suppressNextWorkspaceCacheWriteRef
  } = usePipelineWorkspaceLocalCache({
    currentWorkspaceView,
    forcePipelineStarted: forceResourceWorkspaceStarted || Boolean(activeProjectId && activeResourceId),
    hydrateFromCache,
    layoutStorageKey,
    onApplyLocalWorkspaceView: applyLocalWorkspaceView,
    persistToCache: hydrateFromCache,
    viewport: defaultViewport
  });
  const [remoteWorkspaceHydratedRevision, setRemoteWorkspaceHydratedRevision] = useState(0);
  const markRemoteWorkspaceHydrated = useCallback(() => {
    setRemoteWorkspaceHydratedRevision((current) => current + 1);
  }, []);

  const {
    acknowledgeResourceMetadataUpdate,
    deployRemoteWorkspace,
    loading: workspaceHydrationLoading,
    outputCapabilities,
    ready: workspacePersistenceReady,
    saveRemoteWorkspace
  } = usePipelineWorkspaceRemote({
    activeProjectId,
    activeResourceId,
    getWorkspaceEditRevision,
    hydrateFromRemote,
    layoutStorageKey,
    onApplyRemoteWorkspaceView: applyRemoteWorkspaceView,
    onRemoteWorkspaceHydrated: markRemoteWorkspaceHydrated,
    reentryKey: remoteHydrationKey,
    scopedPipelineUrl,
    suppressNextWorkspaceCacheWriteRef,
    viewport: defaultViewport
  });

  const createMissingPipelineWorkspace = useCallback(async (deploymentStatus: PipelineLocalDeploymentStatus) => {
    if (activeResourceId || !activeProjectId) return null;
    let resource = pendingCreatedPipelineResourceRef.current;
    if (!resource) {
      const response = await createPipelineWorkspaceResource({
        projectId: activeProjectId,
        name: pipelineNameLabel
      });
      resource = response.resource;
      pendingCreatedPipelineResourceRef.current = resource;
    }
    if (!resource?.resourceId) return null;
    return currentPipelineWorkspaceForResource({
      deploymentStatus,
      resourceId: resource.resourceId,
      resourceName: resource.name
    });
  }, [
    activeProjectId,
    activeResourceId,
    currentPipelineWorkspaceForResource,
    pipelineNameLabel
  ]);

  const commitCreatedPipelineResourceBinding = useCallback((
    workspace: PipelineWorkspaceState,
    response: PipelineWorkspaceResponse | PipelineWorkspaceDeployResponse
  ) => {
    const resource = pendingCreatedPipelineResourceRef.current;
    const binding = pipelineCreatedResourceBindingAfterPersist({ resource, response, workspace });
    if (!resource || !binding) return;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", pipelineUrlWithResourceBinding(window.location.href, binding));
    }
    onSelect({
      type: "projectCreatedResource",
      id: resource.resourceId,
      payload: resource
    });
    pendingCreatedPipelineResourceRef.current = null;
  }, [
    onSelect
  ]);

  const deploymentController = usePipelineDeploymentController({
    buildOutputLabel: localOutputs[localOutputs.length - 1]?.targetName ?? i18n.t("pipeline.output.title"),
    canPublishOntology,
    createMissingWorkspace: createMissingPipelineWorkspace,
    createWorkspace: currentPipelineWorkspace,
    deployment: deploymentRecord,
    deployRemoteWorkspace,
    i18n,
    localDeploymentStatus,
    onNotice,
    onRunningChange,
    onWorkspacePersisted: commitCreatedPipelineResourceBinding,
    saveRemoteWorkspace,
    savedWorkspaceRevision: remoteWorkspaceHydratedRevision,
    workspacePersistenceReady,
    setDeployment,
    setLocalDeploymentStatus
  });
  resetDeploymentTransientStateRef.current = deploymentController.resetDeploymentTransientState;

  usePipelineOutputPanelLayoutRequest({
    localOutputCount: localOutputs.length,
    onLayoutRequested: requestPipelineLayout,
    outputsCollapsed,
    outputsPanelMode
  });

  return {
    ...deploymentController,
    acknowledgeResourceMetadataUpdate,
    currentPipelineWorkspace,
    outputCapabilities,
    workspaceHydrationLoading,
    workspacePersistenceReady
  };
}

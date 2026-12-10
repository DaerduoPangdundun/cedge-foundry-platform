import { useCallback, useEffect, useMemo, useState } from "react";
import { pipelineVirtualTableEligibleSources } from "#shared";
import { useI18n } from "../../../i18n/context";
import type { DataConnectionRegistryResponse, FileExplorerRecord, PlatformAuthSessionResponse, PlatformRuntimeResponse, SectionId, Selection } from "../../../shared/types";
import { ontologyProjectCapabilities } from "../../../shared/ontology-authorization-model";
import type { PipelineDeploymentScope } from "#shared/pipeline";
import type { PipelineDeployPanelEntryTab, PipelineDeployPanelSession } from "../core/pipelineTypes";
import { pipelineNodeDisplayLabels } from "../graph/pipelineNodeDisplayModel";
import { type PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import { pipelineDeploymentSaveButtonState } from "./usePipelineDeploymentController";
import { usePipelineRunsController } from "./usePipelineRunsController";
import { usePipelineUploadController } from "./usePipelineUploadController";
import { usePipelineOutputController } from "./usePipelineOutputController";
import { usePipelineJoinController } from "./usePipelineJoinController";
import { usePipelineUnionController } from "./usePipelineUnionController";
import { usePipelineNodeInteractionController } from "./usePipelineNodeInteractionController";
import { usePipelineTransformController } from "./usePipelineTransformController";
import { usePipelineGraphSelectionLifecycle } from "./usePipelineGraphSelectionLifecycle";
import { usePipelineJobGroupSelectionSync } from "./usePipelineJobGroupSelectionSync";
import { buildPipelineBuilderAppViewProps } from "./pipelineBuilderRuntimeViewModel";
import { usePipelineBuilderGraphRuntime } from "./usePipelineBuilderGraphRuntime";
import { usePipelineBuilderCanvasRuntime } from "./usePipelineBuilderCanvasRuntime";
import { usePipelineBuilderPreviewRuntime } from "./usePipelineBuilderPreviewRuntime";
import { usePipelineBuilderRuntimeState } from "./usePipelineBuilderRuntimeState";
import { usePipelineBuilderToolRuntime } from "./usePipelineBuilderToolRuntime";
import {
  pipelineBranchNameFromLocation,
  usePipelineVersionControlController
} from "./usePipelineVersionControlController";
import { usePipelineWorkspaceAutosave } from "./usePipelineWorkspaceAutosave";
import { usePipelineSchedulesController } from "./usePipelineSchedulesController";
import { usePipelineBuilderWorkspaceRuntime } from "./usePipelineBuilderWorkspaceRuntime";
import { usePipelineUploadCreatedHandler } from "./usePipelineUploadCreatedHandler";
import { pipelineSourceHandoffWorkspaceName } from "../integrations/pipelineSourceHandoffModel";
import { reusablePipelineUploadRecord } from "../local/pipelineLocalUploads";
import {
  pipelineSourceIdFromLocationHref,
  pipelineSyncIdFromLocationHref,
  usePipelineSourceHandoffRuntime
} from "./usePipelineSourceHandoffRuntime";
import { pipelineDeploymentBranchContextForResource } from "../workspace/pipelineDeploymentBranchContext";
import { pipelineWorkspaceRemoteReentryKey } from "../workspace/pipelineWorkspaceReentryModel";
import { emptyPipelineDataConnectionRegistry } from "../integrations/pipelineDataConnectionFallback";
import {
  pipelineMainWorkspaceHydrationEnabled,
  pipelineRemoteMembershipFilterActive
} from "./pipelineRuntimePolicy";
import { usePipelineCreateController } from "./usePipelineCreateController";
import { usePipelineWorkspacePresentationCommands } from "./usePipelineWorkspacePresentationCommands";
import { usePipelineWorkspaceDomainCommands } from "./usePipelineWorkspaceDomainCommands";
import { usePipelineMappingBlueprintController } from "./usePipelineMappingBlueprintController";

export function usePipelineBuilderRuntimeController({
  authSession,
  dataConnection,
  projectContext,
  query,
  runtime,
  selection,
  onNavigate,
  onAssistQuestion,
  onOpenWorkflowLineage,
  onSelect
}: {
  authSession: PlatformAuthSessionResponse | null;
  dataConnection: DataConnectionRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onAssistQuestion: (question: string) => void;
  onOpenWorkflowLineage?: (objectTypeId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const ontologyCapabilities = ontologyProjectCapabilities(authSession, projectContext);
  const defaultTransformPathName = i18n.t("pipeline.transform.defaultName");
  const effectiveDataConnection = useMemo(
    () => dataConnection ?? emptyPipelineDataConnectionRegistry(),
    [dataConnection]
  );
  // A Source handoff becomes a normal resource workspace as soon as Save replaces
  // the URL with the system-created pipeline binding. Re-read the current URL on
  // render so scoped save/materialize/deploy requests do not keep using the stale
  // handoff scope after that transition.
  const routeSourceId = pipelineSourceIdFromLocationHref();
  const routeSyncId = pipelineSyncIdFromLocationHref();
  const sourceHandoffActive = Boolean(routeSourceId);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [deployPanelSession, setDeployPanelSession] = useState<PipelineDeployPanelSession>({ initialTab: "settings" });
  const [schedulePanelRequestKey, setSchedulePanelRequestKey] = useState(0);
  const [scheduleTargetOutputId, setScheduleTargetOutputId] = useState<string | null>(null);
  const [dataPickerOpen, setDataPickerOpen] = useState(false);
  const openPipelineDataPicker = useCallback(() => setDataPickerOpen(true), []);
  const closePipelineDataPicker = useCallback(() => setDataPickerOpen(false), []);
  const resetDeployPanelTab = useCallback((initialTab: PipelineDeployPanelEntryTab = "settings") => {
    setDeployPanelSession({ initialTab });
  }, []);
  const runtimeState = usePipelineBuilderRuntimeState({
    dataConnection,
    defaultTransformPathName,
    i18n,
    projectContext,
    query,
    runtime,
    selection,
    sourceHandoffActive
  });
  const {
    activeProjectId,
    activeResourceId,
    layoutStorageKey,
    pipelineBinding,
    pipelineNameLabel: boundPipelineNameLabel,
    pipelinePathPrefix,
    projectPathSegments
  } = runtimeState.binding;
  const pipelineNameLabel = routeSourceId
    ? pipelineSourceHandoffWorkspaceName(effectiveDataConnection, routeSourceId, boundPipelineNameLabel)
    : boundPipelineNameLabel;
  const {
    actionMenuOpen,
    appliedJoinConfigId,
    canvasSearchOpen,
    customTransformDraftRequest,
    effectiveQuery,
    joinConfig,
    joinDraft,
    layoutRequest,
    localQuery,
    modelPickerOpen,
    nodeContextMenu,
    nodeRename,
    notice,
    outputTypeMenuOpen,
    pendingRevealNodeId,
    selectedTransformNodeIds,
    requestPipelineLayout,
    resetDeploymentTransientStateRef,
    resetPipelineUploadDialogRef,
    storedWorkspaceView,
    tab,
    transformEditorInitialKind, transformEditorNodeId, transformPathName,
    setActionMenuOpen,
    setAppliedJoinConfigId,
    setCanvasSearchOpen,
    setCustomTransformDraftRequest,
    setJoinConfig,
    setJoinDraft,
    setLayoutRequest,
    setLocalQuery,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodeRename,
    setNotice,
    setOutputTypeMenuOpen,
    setPendingRevealNodeId,
    setSelectedTransformNodeIds,
    setTab,
    setTransformEditorInitialKind, setTransformEditorNodeId, setTransformPathName
  } = runtimeState.ui;
  const {
    activeNodeId,
    applyWorkspaceView,
    buildSettings,
    canRedo,
    canUndo,
    currentWorkspaceView,
    dataConnectionInputs,
    datasetOutputSettings,
    deployment,
    getWorkspaceEditRevision,
    joinTransforms,
    unionTransforms,
    localDeploymentStatus,
    localOutputs,
    ontologyLinkOutputs,
    timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs,
    mappingBlueprints,
    localTransforms,
    localUploads,
    parameters,
    customFunctions,
    nodePositions,
    nodeViewStates,
    nodeFolders,
    colorGroups,
    collapsedColorGroups,
    outputFolderSelected,
    outputsCollapsed,
    outputsPanelMode,
    pipelineCoachVisible,
    pipelineStarted,
    pipelineStartMode,
    previewCollapsed,
    previewTab,
    redoWorkspace: redoWorkspaceState,
    samplingStrategies,
    syncReadModes,
    undoWorkspace: undoWorkspaceState,
    setActiveNodeId,
    setBuildSettings,
    setDataConnectionInputs,
    setDatasetOutputSettings,
    setDeployment,
    setJoinTransforms,
    setUnionTransforms,
    setLocalDeploymentStatus,
    setLocalOutputs,
    setMappingBlueprints,
    setLocalTransforms,
    setLocalUploads,
    setNodePositions,
    setOutputFolderSelected,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPipelineCoachVisible,
    setPipelineStarted,
    setPipelineStartMode,
    setPreviewCollapsed,
    setPreviewTab,
    setViewport,
    viewport
  } = runtimeState.workspace;
  const dataConnectionInputGraphActive = Boolean(dataConnectionInputs.length);
  const graphEffectiveQuery = dataConnectionInputGraphActive ? "" : effectiveQuery;
  const { runtimeLabel, scopedPipelineUrl, sources, syncs } = runtimeState;
  const activeBranchName = pipelineBranchNameFromLocation();
  const [activeDataBranchName, setActiveDataBranchName] = useState(activeBranchName);
  const {
    running,
    selectedRunnableCount,
    runSelectedSyncs,
    runnableSyncIds,
    setRunning,
    selectedSyncIds,
    setSelectedSyncIds
  } = usePipelineRunsController({
    activeBranchName: activeDataBranchName,
    i18n,
    onNotice: setNotice,
    onRunCompleted: () => setPreviewRefreshKey((current) => current + 1),
    scopedPipelineUrl,
    sources,
    syncs,
    syncReadModes
  });
  useEffect(() => {
    if (routeSourceId || !dataConnectionInputs.length) return;
    setSelectedSyncIds([...new Set(dataConnectionInputs.flatMap((input) => input.syncIds))]);
  }, [dataConnectionInputs, routeSourceId, setSelectedSyncIds]);
  const {
    acknowledgeResourceMetadataUpdate,
    acknowledgeWorkspaceSaved,
    buildNotice,
    currentPipelineWorkspace,
    deployPanelLoading,
    deployStarting,
    deploymentError,
    deploymentRun,
    deploymentRunningStage,
    markDeploymentDirtyIfBuilt,
    markWorkspaceDirty,
    outputCapabilities,
    resetDeploymentTransientState,
    savePipelineWorkspace,
    setBuildNotice,
    startDeployPanelLoading,
    startLocalOutputDeployment,
    workspaceHydrationLoading,
    workspacePersistenceReady,
    workspaceSaveState
  } = usePipelineBuilderWorkspaceRuntime({
    activeProjectId,
    canPublishOntology: ontologyCapabilities.edit && ontologyCapabilities.review && ontologyCapabilities.publish,
    activeResourceId,
    applyWorkspaceView,
    currentWorkspaceView,
    defaultTransformPathName,
    forceResourceWorkspaceStarted: runtimeState.routeResourceWorkspaceActive,
    getWorkspaceEditRevision,
    hydrateFromCache: Boolean(activeResourceId) && !runtimeState.contourHandoffActive && !sourceHandoffActive,
    hydrateFromRemote: pipelineMainWorkspaceHydrationEnabled(
      sourceHandoffActive,
      activeBranchName
    ),
    remoteHydrationKey: pipelineWorkspaceRemoteReentryKey(activeResourceId, selection),
    i18n,
    layoutStorageKey,
    deploymentRecord: deployment,
    localDeploymentStatus,
    localOutputs,
    onNotice: setNotice,
    onSelect,
    onRunningChange: setRunning,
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
    setDeployment,
    setLocalDeploymentStatus,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodeRename,
    setOutputTypeMenuOpen,
    setTransformEditorNodeId,
    setTransformPathName
  });
  const undoWorkspace = useCallback(() => {
    const changed = undoWorkspaceState();
    if (changed) markDeploymentDirtyIfBuilt();
    return changed;
  }, [markDeploymentDirtyIfBuilt, undoWorkspaceState]);
  const redoWorkspace = useCallback(() => {
    const changed = redoWorkspaceState();
    if (changed) markDeploymentDirtyIfBuilt();
    return changed;
  }, [markDeploymentDirtyIfBuilt, redoWorkspaceState]);
  const versionControl = usePipelineVersionControlController({
    acknowledgeWorkspaceSaved,
    activeProjectId,
    activeResourceId,
    applyWorkspaceView,
    currentPipelineWorkspace,
    getWorkspaceEditRevision,
    i18n,
    requestPipelineLayout,
    saveMainWorkspace: savePipelineWorkspace,
    scopedPipelineUrl,
    setNotice,
    viewport,
    workspaceSaveState
  });
  const workspaceEditRevision = getWorkspaceEditRevision();
  const autosaveCurrentBranch = useCallback(async () => {
    const revisionAtSaveStart = getWorkspaceEditRevision();
    const saved = await versionControl.saveCurrentBranch(undefined, { silent: true });
    if (saved && getWorkspaceEditRevision() !== revisionAtSaveStart) {
      // A later edit must not be hidden by the completed request's saved state.
      markWorkspaceDirty();
    }
    return saved;
  }, [getWorkspaceEditRevision, markWorkspaceDirty, versionControl.saveCurrentBranch]);
  usePipelineWorkspaceAutosave({
    editRevision: workspaceEditRevision,
    enabled: Boolean(activeProjectId && activeResourceId)
      && workspacePersistenceReady
      && !workspaceHydrationLoading
      && !versionControl.loading
      && !versionControl.mutating
      && !versionControl.activeBranchProtected,
    save: autosaveCurrentBranch,
    saveState: workspaceSaveState
  });
  useEffect(() => {
    const activeBranch = versionControl.branches.find((branch) =>
      branch.name === versionControl.activeBranchName && branch.status === "active");
    setActiveDataBranchName(activeBranch?.globalBranchName ?? activeBranchName);
  }, [
    activeBranchName,
    versionControl.activeBranchName,
    versionControl.branches
  ]);
  const startActiveBranchOutputDeployment = useCallback((scope?: PipelineDeploymentScope) => {
    const branchContext = pipelineDeploymentBranchContextForResource({
      activeBranchName: versionControl.activeBranchName,
      activeResourceId,
      branches: versionControl.branches
    });
    if (branchContext === null) {
      setNotice(i18n.t("pipeline.versionControl.loadFailed"));
      return;
    }
    startLocalOutputDeployment(scope, branchContext);
  }, [
    activeResourceId,
    i18n,
    setNotice,
    startLocalOutputDeployment,
    versionControl.activeBranchName,
    versionControl.branches
  ]);
  const {
    loading: scheduleLoading,
    mutating: scheduleMutating,
    mutateSchedule,
    schedules
  } = usePipelineSchedulesController({
    activeProjectId,
    activeResourceId,
    i18n,
    scopedPipelineUrl,
    setNotice
  });
  const openSchedulesPanel = useCallback((targetOutputId?: string) => {
    setOutputsCollapsed(false);
    setOutputsPanelMode("outputs");
    setScheduleTargetOutputId(targetOutputId ?? null);
    setSchedulePanelRequestKey((current) => current + 1);
  }, [setOutputsCollapsed, setOutputsPanelMode]);
  const saveBuildSettings = useCallback(async (settings: typeof buildSettings) => {
    const workspace = currentPipelineWorkspace();
    if (!workspace) {
      setNotice(i18n.t("pipeline.versionControl.workspaceRequired"));
      return false;
    }
    setBuildSettings(settings);
    const saved = await versionControl.saveCurrentBranch({
      ...workspace,
      buildSettings: settings
    });
    if (saved) setNotice(i18n.t("pipeline.buildSettings.saved"));
    return saved;
  }, [
    buildSettings,
    currentPipelineWorkspace,
    i18n,
    setBuildSettings,
    setNotice,
    versionControl
  ]);
  const {
    applyPipelineDataSelection,
    markCanvasWorkspaceEdited,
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
  } = usePipelineWorkspacePresentationCommands({
    i18n,
    markDeploymentDirtyIfBuilt,
    markWorkspaceDirty,
    requestPipelineLayout,
    setDataPickerOpen,
    setNotice,
    setSelectedTransformNodeIds,
    workspace: runtimeState.workspace
  });
  const {
    loadGraphWithJoins,
    pipelineGraph,
    pipelineGraphLoading,
    localUploadNodes,
    graphNodes,
    graphEdges,
    displayNodes,
    nodeById,
    outputNodes,
    activeNode,
    activeNodeIsBatchInference,
    activeNodePreviewUnavailable,
    activeOutputNode,
    activeSyncId,
    contextMenuNode,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinLeftNode,
    joinRightNode,
    transformEditorBatchInferenceStep,
    transformEditorNode,
    transformEditorSourceNode
  } = usePipelineBuilderGraphRuntime({
    activeNodeId,
    dataConnectionInputs,
    dataConnectionAvailable: Boolean(dataConnection),
    deploymentRunningStage,
    effectiveQuery: graphEffectiveQuery,
    i18n,
    joinConfig,
    joinDraft,
    joinTransforms,
    unionTransforms,
    localDeploymentStatus,
    localOutputs,
    localTransforms,
    localUploads,
    nodeContextMenu,
    nodePositions,
    pipelinePathPrefix,
    pipelineStarted,
    pipelineStartMode,
    // A graph rebuilt from persisted Data Connection bindings is already scoped
    // to this pipeline resource. The legacy resource-membership filter is only
    // needed for the unscoped registry graph.
    resourceWorkspaceActive: pipelineRemoteMembershipFilterActive({
      activeProjectId,
      sourceHandoffActive,
      persistedInputGraphActive: dataConnectionInputGraphActive
    }),
    scopedPipelineUrl,
    transformEditorNodeId
  });
  const {
    exportPipeline,
    extendTransformBoardSelection,
    openSelectedTransformsAsCustomFunction,
    setTransformCheckpoint,
    updateDatasetOutputSettings,
    updateGeotemporalSeriesSyncOutputs,
    updateOntologyLinkOutputs,
    updatePipelineCustomFunctions,
    updatePipelineParameters,
    updateTimeSeriesSyncOutputs
  } = usePipelineWorkspaceDomainCommands({
    activeBranchName: versionControl.activeBranchName,
    currentPipelineWorkspace,
    graphEdges,
    graphNodes,
    i18n,
    markDeploymentDirtyIfBuilt,
    requestPipelineLayout,
    selectedTransformNodeIds,
    setActionMenuOpen,
    setCustomTransformDraftRequest,
    setNotice,
    setSelectedTransformNodeIds,
    workspace: runtimeState.workspace
  });
  usePipelineJobGroupSelectionSync({
    activeNode,
    activeNodeId,
    activeOutputNode,
    onSelect,
    outputsPanelMode,
    selection,
    setActiveNodeId,
    setSelectedSyncIds
  });
  const handlePipelineUploadCreated = usePipelineUploadCreatedHandler({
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
  });
  const existingUploadRecord = useMemo(
    () => reusablePipelineUploadRecord(localUploads),
    [localUploads]
  );

  const {
    closePipelineUploadDialog,
    handlePipelineUploadDragEnter,
    handlePipelineUploadDragLeave,
    handlePipelineUploadDragOver,
    handlePipelineUploadDrop,
    handlePipelineUploadInputChange,
    handlePipelineUploadSubmit,
    openPipelineUploadDialog,
    pendingPipelineUploadFiles,
    pipelineUploadDragActive,
    pipelineUploadInputRef,
    pipelineUploadOpen,
    pipelineUploadReading,
    pipelineUploading,
    removePipelineUploadFile,
    resetPipelineUploadDialog
  } = usePipelineUploadController({
    activeProjectId,
    activeResourceId,
    existingUploadRecord,
    i18n,
    onNotice: setNotice,
    onUploadCreated: handlePipelineUploadCreated,
    pipelineNameLabel
  });
  resetPipelineUploadDialogRef.current = resetPipelineUploadDialog;
  usePipelineGraphSelectionLifecycle({
    activeNodeId,
    graphLoading: pipelineGraphLoading,
    graphNodes,
    pendingRevealNodeId,
    setActionMenuOpen,
    setActiveNodeId,
    setJoinConfig,
    setJoinDraft,
    setPendingRevealNodeId,
    setTransformEditorNodeId
  });

  const {
    analyzeLocalOutputInContour,
    applyEventReplaySourceLifecycle,
    createLocalOutputForNode,
    openLocalOutputDataset,
    openLocalOutputObjectType,
    requestEventReplaySourceApproval,
    reviewEventReplaySourceGovernance,
    updateLocalOutputName,
    updateLocalOutputMediaSet,
    updateLocalOutputVirtualTable,
    updateLocalOutputOntology
  } = usePipelineOutputController({
    activeProjectId,
    activeResourceId,
    defaultVirtualTableSourceId: pipelineVirtualTableEligibleSources(effectiveDataConnection)[0]?.sourceId,
    displayNodes,
    i18n,
    localDeploymentStatus,
    localOutputs,
    markDeploymentDirtyIfBuilt,
    onLayoutChanged: requestPipelineLayout,
    onNavigate,
    onNotice: setNotice,
    onSelect,
    pipelineNameLabel,
    scopedPipelineUrl,
    setActionMenuOpen,
    setActiveNodeId,
    setDatasetOutputSettings,
    setLocalOutputs,
    setNodePositions,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId
  });
  const {
    applyModelBatchInferenceEditor,
    commitLocalTransform,
    openTransformEditorForNode,
    removeLocalTransformNode,
    updateLocalTransformNodeName
  } = usePipelineTransformController({
    defaultTransformPathName,
    localTransforms,
    localUploadNodes,
    markDeploymentDirtyIfBuilt,
    nodeById,
    onLayoutChanged: requestPipelineLayout,
    onNotice: setNotice,
    removedNotice: i18n.t("pipeline.context.nodeRemoved"),
    transformUnavailableNotice: i18n.t("pipeline.notice.transformRequiresTabularPreview"),
    setActionMenuOpen,
    setActiveNodeId,
    setLocalTransforms,
    setNodeContextMenu,
    setNodePositions,
    setNodeRename,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId,
    setPipelineCoachVisible,
    setPreviewCollapsed,
    setPreviewTab,
    setTransformEditorInitialKind,
    setTransformEditorNodeId,
    setTransformPathName
  });
  const outputFolderLabel = outputFolderSelected
    ? dataConnection?.configuration.root ?? i18n.t("pipeline.output.noLocationSelected")
    : i18n.t("pipeline.output.noLocationSelected");
  const {
    applyJoinConfig,
    beginJoinDraftFromNode,
    cancelJoinConfig,
    clearJoinState,
    graphJoinDraftForConfig,
    openExistingJoinConfig,
    selectJoinRightNode,
    startJoinDraft,
    swapJoinInputs,
    updateJoinConfig
  } = usePipelineJoinController({
    i18n,
    joinConfig,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinDraft,
    joinLeftNode,
    joinRightNode,
    joinTransforms,
    loadGraphWithJoins,
    markDeploymentDirtyIfBuilt,
    nodeById,
    onLayoutChanged: requestPipelineLayout,
    onNotice: setNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setAppliedJoinConfigId,
    setJoinConfig,
    setJoinDraft,
    setJoinTransforms,
    setPendingRevealNodeId,
    setPreviewTab,
    setTransformEditorNodeId
  });
  const {
    beginUnionDraftFromNode,
    selectUnionInputNode
  } = usePipelineUnionController({
    i18n,
    joinDraft,
    joinTransforms,
    unionTransforms,
    loadGraphWithJoins,
    nodeById,
    onLayoutChanged: requestPipelineLayout,
    onNotice: setNotice,
    setActionMenuOpen,
    setActiveNodeId,
    setJoinConfig,
    setJoinDraft,
    setPendingRevealNodeId,
    setPreviewTab,
    setUnionTransforms
  });
  const {
    cancelNodeRename,
    clearActiveNodeSelection,
    closeCanvasFloatingUi,
    closeNodeContextMenu,
    canCopyGraphNode,
    canDuplicateGraphNode,
    canPasteGraphNode,
    copyGraphNode,
    copyNodeRid,
    duplicateGraphNode,
    handleNodeClick,
    handleNodeRenameSubmit,
    handleNodeSelect,
    openContextMenuNode,
    openNodeContextMenuFromButton,
    openNodeContextMenuFromNode,
    openNodeRename,
    pasteGraphNode,
    removeLocalPipelineNode,
    setNodeRenameValue
  } = usePipelineNodeInteractionController({
    clearJoinState,
    copiedNodeNotice: (name) => i18n.t("pipeline.context.nodeCopied", { name }),
    copiedRidNotice: i18n.t("pipeline.context.copiedRid"),
    duplicatedNodeNotice: (name) => i18n.t("pipeline.context.nodeDuplicated", { name }),
    joinDraft,
    localUploads,
    nodeRename,
    onNotice: setNotice,
    onSelect,
    openLocalOutputDataset,
    outputsPanelMode,
    removeLocalTransformNode,
    renamedNotice: (name) => i18n.t("pipeline.context.renamed", { name }),
    removedNotice: i18n.t("pipeline.context.nodeRemoved"),
    selectJoinRightNode,
    selectUnionInputNode,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalTransforms,
    setLocalUploads,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodePositions,
    setNodeRename,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPipelineCoachVisible,
    setPreviewTab,
    setSelectedSyncIds,
    setSelectedTransformNodeIds,
    setTransformEditorNodeId,
    pastedNodeNotice: (name) => i18n.t("pipeline.context.nodePasted", { name }),
    updateLocalTransformNodeName
  });
  const {
    activeOverlayStyles,
    canvasRef,
    worldRef,
    nodeRefs,
    nodeBounds,
    canvasDisplayNodes,
    draggingNodeId,
    panning,
    fitGraphToView,
    centerNode,
    zoomBy,
    handleNodePointerDown,
    handleNodePointerMove,
    finishNodeDrag,
    consumeSuppressedNodeClick,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    finishCanvasPan,
    handleCanvasWheel,
    showActiveNodeOverlay
  } = usePipelineBuilderCanvasRuntime({
    activeNode,
    clearActiveNodeSelection,
    displayNodes,
    handleNodeSelect,
    joinConfig,
    layoutRequest,
    markWorkspaceEdited: markCanvasWorkspaceEdited,
    nodePositions,
    outputsPanelMode,
    pendingRevealNodeId,
    setNodePositions,
    setPendingRevealNodeId,
    setViewport,
    tab,
    transformEditorNode,
    viewport
  });
  const {
    closeModelPicker,
    createDatasetOutputFromMenu,
    createMediaSetOutputFromMenu,
    createVirtualTableOutputFromMenu,
    createObjectTypeOutputFromMenu,
    createLinkTypeOutputFromMenu,
    createTimeSeriesSyncOutputFromMenu,
    createGeotemporalSeriesSyncOutputFromMenu,
    deployPipeline,
    handleToolAction,
    openDeployPanel,
    startPipelineFromWelcome,
    startSelectedModelFromPicker
  } = usePipelineBuilderToolRuntime({
    activeNode,
    activeSyncId,
    beginJoinDraftFromNode,
    beginUnionDraftFromNode,
    clearJoinState,
    createLocalOutputForNode,
    fitGraphToView,
    graphEdges,
    graphNodes,
    i18n,
    localOutputs,
    nodeById,
    onLayoutChanged: requestPipelineLayout,
    onAssistQuestion,
    onNotice: setNotice,
    openPipelineDataPicker,
    openPipelineUploadDialog,
    openTransformEditorForNode,
    pipelineStarted,
    removeLocalPipelineNode,
    resetDeployPanelTab,
    runSelectedSyncs,
    startDeployPanelLoading,
    startLocalOutputDeployment: startActiveBranchOutputDeployment,
    setActionMenuOpen,
    setActiveNodeId,
    setJoinTransforms,
    setLocalDeploymentStatus,
    setLocalOutputs,
    setLocalTransforms,
    setLocalUploads,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodePositions,
    setOutputFolderSelected,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId,
    setPipelineCoachVisible,
    setPipelineStarted,
    setPipelineStartMode,
    setPreviewCollapsed,
    setPreviewTab,
    setTransformEditorNodeId
  });
  const createPipelineFromWelcome = usePipelineCreateController({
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
  });
  usePipelineSourceHandoffRuntime({
    dataConnection,
    i18n,
    routeSourceId,
    routeSyncId,
    requestPipelineLayout,
    setActiveNodeId,
    setDataConnectionInputs,
    setLocalQuery,
    setNotice,
    setPreviewCollapsed,
    setSelectedSyncIds,
    setSyncReadMode,
    startPipelineFromWelcome
  });
  const {
    joinEditorPreview,
    pipelinePreview,
    pipelinePreviewBehavior,
    pipelinePreviewConfirmationRequired,
    pipelinePreviewError,
    pipelinePreviewLoading,
    confirmPipelinePreview,
    retryPipelinePreview,
    setPipelinePreviewBehavior,
    transformEditorPreview
  } = usePipelineBuilderPreviewRuntime({
    activeNode,
    effectiveQuery,
    graphJoinDraftForConfig,
    i18n,
    joinConfig,
    joinConfigLeftNode,
    joinConfigRightNode,
    joinTransforms,
    previewRefreshKey,
    samplingStrategies,
    scopedPipelineUrl,
    setJoinConfig,
    syncReadModes,
    transformEditorNode
  });
  const nodeDisplayLabels = pipelineNodeDisplayLabels(i18n);
  const saveButtonState = {
    ...pipelineDeploymentSaveButtonState(workspaceSaveState, {
      save: i18n.t("common.save"),
      saved: i18n.t("logic.saved"),
      saving: i18n.t("workshop.savingDraft")
    }),
    disabled: !workspacePersistenceReady
  };
  const {
    importPipelineMappingBlueprint,
    materializePipelineMappingBlueprint
  } = usePipelineMappingBlueprintController({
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
  });
  return {
    kind: "ready" as const,
    appViewProps: buildPipelineBuilderAppViewProps({
      acknowledgeResourceMetadataUpdate,
      activeProjectId: activeProjectId ?? "",
      activeResourceId: activeResourceId ?? "",
      actionMenuOpen,
      appendTargetName: existingUploadRecord?.resourceName ?? null,
      activeNode,
      activeNodeId,
      activeNodePreviewUnavailable,
      activeOutputNode,
      activeOverlayStyles: showActiveNodeOverlay ? activeOverlayStyles : null,
      activeSyncId,
      analyzeLocalOutputInContour,
      applyEventReplaySourceLifecycle,
      reviewEventReplaySourceGovernance,
      appliedJoinConfigId,
      applyJoinConfig,
      applyModelBatchInferenceEditor,
      applyPipelineDataSelection,
      buildNotice,
      buildSettings,
      beginJoinDraftFromNode,
      canRedo,
      canUndo,
      cancelJoinConfig,
      cancelNodeRename,
      canvasRef,
      canvasSearchOpen,
      centerNode,
      clearJoinState,
      closeModelPicker,
      closePipelineDataPicker,
      closeNodeContextMenu,
      canCopyGraphNode,
      canDuplicateGraphNode,
      canPasteGraphNode,
      closePipelineUploadDialog,
      commitLocalTransform,
      consumeSuppressedNodeClick,
      contextMenuNode,
      copyGraphNode,
      copyNodeRid,
      createDatasetOutputFromMenu,
      createMediaSetOutputFromMenu,
      createVirtualTableOutputFromMenu,
      createObjectTypeOutputFromMenu,
      createLinkTypeOutputFromMenu,
      createTimeSeriesSyncOutputFromMenu,
      createGeotemporalSeriesSyncOutputFromMenu,
      createPipelineFromWelcome,
      dataConnection: effectiveDataConnection,
      dataConnectionLoading: Boolean(activeResourceId && dataConnection === null)
        || workspaceHydrationLoading
        || pipelineGraphLoading,
      dataConnectionInputs,
      datasetOutputSettings,
      dataPickerOpen,
      deployPanelLoading,
      deployPanelSession,
      deployPipeline,
      deployStarting,
      exportPipeline,
      deploymentArtifacts: deployment?.artifacts ?? [],
      deploymentError,
      deploymentRun,
      deploymentRunningStage,
      deploymentScope: deployment?.scope,
      displayNodes: canvasDisplayNodes,
      draggingNodeId,
      finishCanvasPan,
      finishNodeDrag,
      fitGraphToView,
      graphEdges,
      graphNodes,
      customTransformDraftRequest,
      extendTransformBoardSelection,
      handleCanvasPointerDown,
      handleCanvasPointerMove,
      handleCanvasWheel,
      handleNodeClick,
      handleNodePointerDown,
      handleNodePointerMove,
      handleNodeRenameSubmit,
      handlePipelineUploadDragEnter,
      handlePipelineUploadDragLeave,
      handlePipelineUploadDragOver,
      handlePipelineUploadDrop,
      handlePipelineUploadInputChange,
      handlePipelineUploadSubmit,
      handleToolAction,
      i18n,
      joinConfig,
      joinConfigLeftNode,
      joinConfigRightNode,
      joinDraft,
      joinEditorPreview,
      joinLeftNode,
      joinRightNode,
      joinTransforms,
      unionTransforms,
      localDeploymentStatus,
      localOutputs,
      ontologyLinkOutputs,
      timeSeriesSyncOutputs,
      geotemporalSeriesSyncOutputs,
      localTransforms,
      parameters,
      customFunctions,
      mappingBlueprints,
      existingSourceIds: effectiveDataConnection.sources.map((source) => source.id),
      importPipelineMappingBlueprint,
      materializePipelineMappingBlueprint,
      localQuery,
      modelPickerOpen,
      nodeBounds,
      nodeContextMenu,
      nodeDisplayLabels,
      nodeViewStates,
      nodeFolders,
      colorGroups,
      collapsedColorGroups,
      nodeRefs,
      nodeRename,
      notice,
      onNavigate,
      onOpenWorkflowLineage,
      onSelect,
      openContextMenuNode,
      openDeployPanel,
      openExistingJoinConfig,
      openLocalOutputObjectType,
      openNodeContextMenuFromButton,
      openNodeContextMenuFromNode,
      openNodeRename,
      openPipelineUploadDialog,
      pasteGraphNode,
      openTransformEditorForNode,
      outputFolderLabel,
      outputFolderSelected,
      requestEventReplaySourceApproval,
      outputNodes,
      outputTypeMenuOpen,
      outputCapabilities,
      outputsCollapsed,
      outputsPanelMode,
      panning,
      pendingPipelineUploadFiles,
      pipelineCoachVisible,
      pipelinePathPrefix,
      pipelinePreview,
      pipelinePreviewBehavior,
      pipelinePreviewConfirmationRequired,
      pipelinePreviewError,
      pipelinePreviewLoading,
      pipelineStarted,
      pipelineUploadDragActive,
      pipelineUploadInputRef,
      pipelineUploadOpen,
      pipelineUploadReading,
      pipelineUploading,
      previewCollapsed,
      previewTab,
      projectPathSegments,
      removeLocalPipelineNode,
      resetDeployPanelTab,
      redoWorkspace,
      retryPipelinePreview,
      confirmPipelinePreview,
      removePipelineUploadFile,
      restoreHiddenNode: toggleNodeHidden,
      runSelectedSyncs,
      runnableSyncIds,
      running,
      scheduleLoading,
      scheduleMutating,
      schedules,
      mutateSchedule,
      openSchedulesPanel,
      schedulePanelRequestKey,
      scheduleTargetOutputId,
      runtimeLabel,
      saveButtonState,
      savePipelineWorkspace,
      saveBuildSettings,
      scopedPipelineUrl,
      selectedRunnableCount,
      selectedSyncIds,
      selectedTransformNodeIds,
      duplicateGraphNode,
      samplingStrategies,
      setActiveNodeId,
      setActionMenuOpen,
      setBuildNotice,
      setBuildSettings,
      setCanvasSearchOpen,
      setCustomTransformDraftRequest,
      setLocalQuery,
      setNodeRenameValue,
      setNotice,
      setOutputsCollapsed,
      setOutputsPanelMode,
      setSelectedSyncIds,
      setNodeColor,
      setNodesHidden,
      setNodeFolders: updateNodeFolders,
      updateColorGroups,
      updateColorGroup,
      selectColorGroupNodes,
      updateCollapsedColorGroups,
      setTransformCheckpoint,
      setSamplingStrategy,
      setSyncReadMode,
      toggleNodeHidden,
      setPipelineCoachVisible,
      setPreviewCollapsed,
      setPipelinePreviewBehavior,
      setPreviewTab,
      setTab,
      setTransformEditorInitialKind,
      setTransformEditorNodeId,
      openSelectedTransformsAsCustomFunction,
      setTransformPathName,
      startJoinDraft,
      startPipelineFromWelcome,
      startSelectedModelFromPicker,
      swapJoinInputs,
      syncCount: effectiveDataConnection.summary.syncs,
      syncReadModes,
      tab,
      transformEditorBatchInferenceStep, transformEditorInitialKind, transformEditorNode, transformEditorPreview,
      transformEditorSourceNode,
      transformPathName,
      updatePipelineParameters,
      updatePipelineCustomFunctions,
      updateJoinConfig,
      updateLocalOutputName,
      updateLocalOutputMediaSet,
      updateLocalOutputVirtualTable,
      updateLocalOutputOntology,
      updateOntologyLinkOutputs,
      updateTimeSeriesSyncOutputs,
      updateGeotemporalSeriesSyncOutputs,
      updateDatasetOutputSettings,
      undoWorkspace,
      viewport,
      versionControl,
      workspaceHasNotice: Boolean(notice),
      worldRef,
      zoomBy
    })
  };
}

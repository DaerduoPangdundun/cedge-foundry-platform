import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import type {
  PipelineBuildSettings,
  PipelineCustomFunctionDefinition,
  PipelineDataConnectionInputBinding,
  PipelineDatasetOutputSettings,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineOntologyLinkOutputDefinition,
  PipelineTimeSeriesSyncOutputDefinition,
  PipelineParameterDefinition
} from "#shared/pipeline";
import { useEffect, useRef } from "react";
import type {
  CanvasViewport,
  JoinTransform,
  PipelineDeploymentRecord,
  NodePosition,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineColorGroupDefinition,
  PipelineNodeViewState,
  PipelineNodeFolder,
  PipelineNodeViewColor,
  PipelineOutputsPanelMode,
  PipelineSamplingStrategy,
  PipelineSyncReadMode,
  PipelineWelcomeActionId,
  PreviewTab
} from "../core/pipelineTypes";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import { normalizePipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";

export interface PipelineWorkspaceStateController {
  activeNodeId: string | null;
  applyWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  buildSettings: PipelineBuildSettings;
  canRedo: boolean;
  canUndo: boolean;
  currentWorkspaceView: (deploymentStatus?: PipelineLocalDeploymentStatus) => PipelineWorkspaceViewState;
  dataConnectionInputs: PipelineDataConnectionInputBinding[];
  datasetOutputSettings: Record<string, PipelineDatasetOutputSettings>;
  deployment: PipelineDeploymentRecord | null;
  getWorkspaceEditRevision: () => number;
  joinTransforms: JoinTransform[];
  unionTransforms: import("../core/pipelineTypes").UnionTransform[];
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs: PipelineGeotemporalSeriesSyncOutputDefinition[];
  parameters: PipelineParameterDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
  mappingBlueprints: PipelineMappingBlueprintDraft[];
  localTransforms: PipelineLocalTransformRecord[];
  localUploads: PipelineLocalUploadRecord[];
  markWorkspaceEdited: () => void;
  nodePositions: Record<string, NodePosition>;
  nodeViewStates: Record<string, PipelineNodeViewState>;
  nodeFolders: PipelineNodeFolder[];
  colorGroups: PipelineColorGroupDefinition[];
  collapsedColorGroups: PipelineNodeViewColor[];
  outputFolderSelected: boolean;
  outputsCollapsed: boolean;
  outputsPanelMode: PipelineOutputsPanelMode;
  pipelineCoachVisible: boolean;
  pipelineStarted: boolean;
  pipelineStartMode: PipelineWelcomeActionId | null;
  previewCollapsed: boolean;
  previewTab: PreviewTab;
  redoWorkspace: () => boolean;
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setBuildSettings: Dispatch<SetStateAction<PipelineBuildSettings>>;
  setDataConnectionInputs: Dispatch<SetStateAction<PipelineDataConnectionInputBinding[]>>;
  setDatasetOutputSettings: Dispatch<SetStateAction<Record<string, PipelineDatasetOutputSettings>>>;
  setDeployment: Dispatch<SetStateAction<PipelineDeploymentRecord | null>>;
  setJoinTransforms: Dispatch<SetStateAction<JoinTransform[]>>;
  setUnionTransforms: Dispatch<SetStateAction<import("../core/pipelineTypes").UnionTransform[]>>;
  setLocalDeploymentStatus: Dispatch<SetStateAction<PipelineLocalDeploymentStatus>>;
  setLocalOutputs: Dispatch<SetStateAction<PipelineLocalOutputRecord[]>>;
  setOntologyLinkOutputs: Dispatch<SetStateAction<PipelineOntologyLinkOutputDefinition[]>>;
  setTimeSeriesSyncOutputs: Dispatch<SetStateAction<PipelineTimeSeriesSyncOutputDefinition[]>>;
  setGeotemporalSeriesSyncOutputs: Dispatch<SetStateAction<PipelineGeotemporalSeriesSyncOutputDefinition[]>>;
  setParameters: Dispatch<SetStateAction<PipelineParameterDefinition[]>>;
  setCustomFunctions: Dispatch<SetStateAction<PipelineCustomFunctionDefinition[]>>;
  setMappingBlueprints: Dispatch<SetStateAction<PipelineMappingBlueprintDraft[]>>;
  setLocalTransforms: Dispatch<SetStateAction<PipelineLocalTransformRecord[]>>;
  setLocalUploads: Dispatch<SetStateAction<PipelineLocalUploadRecord[]>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setNodeViewStates: Dispatch<SetStateAction<Record<string, PipelineNodeViewState>>>;
  setNodeFolders: Dispatch<SetStateAction<PipelineNodeFolder[]>>;
  setColorGroups: Dispatch<SetStateAction<PipelineColorGroupDefinition[]>>;
  setCollapsedColorGroups: Dispatch<SetStateAction<PipelineNodeViewColor[]>>;
  setOutputFolderSelected: Dispatch<SetStateAction<boolean>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPipelineCoachVisible: Dispatch<SetStateAction<boolean>>;
  setPipelineStarted: Dispatch<SetStateAction<boolean>>;
  setPipelineStartMode: Dispatch<SetStateAction<PipelineWelcomeActionId | null>>;
  setPreviewCollapsed: Dispatch<SetStateAction<boolean>>;
  setPreviewTab: Dispatch<SetStateAction<PreviewTab>>;
  setSamplingStrategies: Dispatch<SetStateAction<Record<string, PipelineSamplingStrategy>>>;
  setSyncReadModes: Dispatch<SetStateAction<Record<string, PipelineSyncReadMode>>>;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  syncReadModes: Record<string, PipelineSyncReadMode>;
  undoWorkspace: () => boolean;
  viewport: CanvasViewport;
}

const PIPELINE_UNDO_LIMIT = 50;

function cloneWorkspaceView(view: PipelineWorkspaceViewState): PipelineWorkspaceViewState {
  return JSON.parse(JSON.stringify(view)) as PipelineWorkspaceViewState;
}

function editableWorkspaceFingerprint(view: PipelineWorkspaceViewState): string {
  return JSON.stringify({
    buildSettings: view.buildSettings,
    dataConnectionInputs: view.dataConnectionInputs,
    datasetOutputSettings: view.datasetOutputSettings,
    joinTransforms: view.joinTransforms,
    unionTransforms: view.unionTransforms,
    localOutputs: view.localOutputs,
    ontologyLinkOutputs: view.ontologyLinkOutputs,
    timeSeriesSyncOutputs: view.timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs: view.geotemporalSeriesSyncOutputs,
    parameters: view.parameters ?? [],
    customFunctions: view.customFunctions ?? [],
    localTransforms: view.localTransforms,
    localUploads: view.localUploads,
    mappingBlueprints: view.mappingBlueprints,
    nodePositions: view.nodePositions,
    nodeViewStates: view.nodeViewStates,
    nodeFolders: view.nodeFolders,
    colorGroups: view.colorGroups,
    collapsedColorGroups: view.collapsedColorGroups,
    outputFolderSelected: view.outputFolderSelected,
    pipelineStarted: view.pipelineStarted,
    samplingStrategies: view.samplingStrategies,
    syncReadModes: view.syncReadModes
  });
}

export function usePipelineWorkspaceState(
  initialView: PipelineWorkspaceViewState
): PipelineWorkspaceStateController {
  const normalizedInitialView = normalizePipelineWorkspaceViewState(initialView);
  const [previewTab, setPreviewTab] = useState<PreviewTab>(normalizedInitialView.previewTab);
  const [deployment, setDeployment] = useState<PipelineDeploymentRecord | null>(normalizedInitialView.deployment);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(normalizedInitialView.activeNodeId);
  const [dataConnectionInputs, setDataConnectionInputs] = useState<PipelineDataConnectionInputBinding[]>(normalizedInitialView.dataConnectionInputs);
  const [datasetOutputSettings, setDatasetOutputSettings] = useState<Record<string, PipelineDatasetOutputSettings>>(
    normalizedInitialView.datasetOutputSettings ?? {}
  );
  const [buildSettings, setBuildSettings] = useState<PipelineBuildSettings>(normalizedInitialView.buildSettings);
  const [pipelineStarted, setPipelineStarted] = useState(normalizedInitialView.pipelineStarted);
  const [pipelineStartMode, setPipelineStartMode] = useState<PipelineWelcomeActionId | null>(normalizedInitialView.pipelineStartMode);
  const [previewCollapsed, setPreviewCollapsed] = useState(normalizedInitialView.previewCollapsed);
  const [outputsCollapsed, setOutputsCollapsed] = useState(normalizedInitialView.outputsCollapsed);
  const [nodePositions, setNodePositions] = useState<Record<string, NodePosition>>(normalizedInitialView.nodePositions);
  const [nodeViewStates, setNodeViewStates] = useState<Record<string, PipelineNodeViewState>>(normalizedInitialView.nodeViewStates);
  const [nodeFolders, setNodeFolders] = useState<PipelineNodeFolder[]>(normalizedInitialView.nodeFolders ?? []);
  const [colorGroups, setColorGroups] = useState<PipelineColorGroupDefinition[]>(normalizedInitialView.colorGroups ?? []);
  const [collapsedColorGroups, setCollapsedColorGroups] = useState<PipelineNodeViewColor[]>(normalizedInitialView.collapsedColorGroups ?? []);
  const [viewport, setViewport] = useState<CanvasViewport>(normalizedInitialView.viewport);
  const [localUploads, setLocalUploads] = useState<PipelineLocalUploadRecord[]>(normalizedInitialView.localUploads);
  const [localTransforms, setLocalTransforms] = useState<PipelineLocalTransformRecord[]>(normalizedInitialView.localTransforms);
  const [localOutputs, setLocalOutputs] = useState<PipelineLocalOutputRecord[]>(normalizedInitialView.localOutputs);
  const [ontologyLinkOutputs, setOntologyLinkOutputs] = useState<PipelineOntologyLinkOutputDefinition[]>(normalizedInitialView.ontologyLinkOutputs ?? []);
  const [timeSeriesSyncOutputs, setTimeSeriesSyncOutputs] = useState<PipelineTimeSeriesSyncOutputDefinition[]>(normalizedInitialView.timeSeriesSyncOutputs ?? []);
  const [geotemporalSeriesSyncOutputs, setGeotemporalSeriesSyncOutputs] = useState<PipelineGeotemporalSeriesSyncOutputDefinition[]>(normalizedInitialView.geotemporalSeriesSyncOutputs ?? []);
  const [parameters, setParameters] = useState<PipelineParameterDefinition[]>(normalizedInitialView.parameters ?? []);
  const [customFunctions, setCustomFunctions] = useState<PipelineCustomFunctionDefinition[]>(normalizedInitialView.customFunctions ?? []);
  const [mappingBlueprints, setMappingBlueprints] = useState<PipelineMappingBlueprintDraft[]>(normalizedInitialView.mappingBlueprints ?? []);
  const [outputsPanelMode, setOutputsPanelMode] = useState<PipelineOutputsPanelMode>(normalizedInitialView.outputsPanelMode);
  const [outputFolderSelected, setOutputFolderSelected] = useState(normalizedInitialView.outputFolderSelected);
  const [localDeploymentStatus, setLocalDeploymentStatus] = useState<PipelineLocalDeploymentStatus>(normalizedInitialView.localDeploymentStatus);
  const [pipelineCoachVisible, setPipelineCoachVisible] = useState(normalizedInitialView.pipelineCoachVisible);
  const [joinTransforms, setJoinTransforms] = useState<JoinTransform[]>(normalizedInitialView.joinTransforms);
  const [unionTransforms, setUnionTransforms] = useState<import("../core/pipelineTypes").UnionTransform[]>(normalizedInitialView.unionTransforms);
  const [syncReadModes, setSyncReadModes] = useState<Record<string, PipelineSyncReadMode>>(normalizedInitialView.syncReadModes);
  const [samplingStrategies, setSamplingStrategies] = useState<Record<string, PipelineSamplingStrategy>>(normalizedInitialView.samplingStrategies);
  const undoStackRef = useRef<PipelineWorkspaceViewState[]>([]);
  const redoStackRef = useRef<PipelineWorkspaceViewState[]>([]);
  const lastTrackedViewRef = useRef<PipelineWorkspaceViewState>(cloneWorkspaceView(normalizedInitialView));
  const lastFingerprintRef = useRef(editableWorkspaceFingerprint(normalizedInitialView));
  const historyResetPendingRef = useRef(false);
  const workspaceEditRevisionRef = useRef(0);
  const [historyVersion, setHistoryVersion] = useState(0);
  const getWorkspaceEditRevision = useCallback(() => workspaceEditRevisionRef.current, []);
  const markWorkspaceEdited = useCallback(() => {
    workspaceEditRevisionRef.current += 1;
  }, []);

  const applyNormalizedWorkspaceView = useCallback((view: PipelineWorkspaceViewState) => {
    const normalizedView = normalizePipelineWorkspaceViewState(view);
    setActiveNodeId(normalizedView.activeNodeId);
    setDataConnectionInputs(normalizedView.dataConnectionInputs);
    setDatasetOutputSettings(normalizedView.datasetOutputSettings ?? {});
    setBuildSettings(normalizedView.buildSettings);
    setDeployment(normalizedView.deployment);
    setJoinTransforms(normalizedView.joinTransforms);
    setUnionTransforms(normalizedView.unionTransforms);
    setLocalDeploymentStatus(normalizedView.localDeploymentStatus);
    setLocalOutputs(normalizedView.localOutputs);
    setOntologyLinkOutputs(normalizedView.ontologyLinkOutputs ?? []);
    setTimeSeriesSyncOutputs(normalizedView.timeSeriesSyncOutputs ?? []);
    setGeotemporalSeriesSyncOutputs(normalizedView.geotemporalSeriesSyncOutputs ?? []);
    setParameters(normalizedView.parameters ?? []);
    setCustomFunctions(normalizedView.customFunctions ?? []);
    setMappingBlueprints(normalizedView.mappingBlueprints ?? []);
    setLocalTransforms(normalizedView.localTransforms);
    setLocalUploads(normalizedView.localUploads);
    setNodePositions(normalizedView.nodePositions);
    setNodeViewStates(normalizedView.nodeViewStates);
    setNodeFolders(normalizedView.nodeFolders ?? []);
    setColorGroups(normalizedView.colorGroups ?? []);
    setCollapsedColorGroups(normalizedView.collapsedColorGroups ?? []);
    setOutputFolderSelected(normalizedView.outputFolderSelected);
    setOutputsCollapsed(normalizedView.outputsCollapsed);
    setOutputsPanelMode(normalizedView.outputsPanelMode);
    setPipelineCoachVisible(normalizedView.pipelineCoachVisible);
    setPipelineStarted(normalizedView.pipelineStarted);
    setPipelineStartMode(normalizedView.pipelineStartMode);
    setPreviewCollapsed(normalizedView.previewCollapsed);
    setPreviewTab(normalizedView.previewTab);
    setSamplingStrategies(normalizedView.samplingStrategies);
    setSyncReadModes(normalizedView.syncReadModes);
    setViewport(normalizedView.viewport);
  }, []);

  const applyWorkspaceView = useCallback((view: PipelineWorkspaceViewState) => {
    const normalizedView = normalizePipelineWorkspaceViewState(view);
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastTrackedViewRef.current = cloneWorkspaceView(normalizedView);
    lastFingerprintRef.current = editableWorkspaceFingerprint(normalizedView);
    historyResetPendingRef.current = true;
    setHistoryVersion((current) => current + 1);
    applyNormalizedWorkspaceView(normalizedView);
  }, [applyNormalizedWorkspaceView]);

  const currentWorkspaceView = useCallback((
    deploymentStatus: PipelineLocalDeploymentStatus = localDeploymentStatus
  ): PipelineWorkspaceViewState => ({
    activeNodeId,
    buildSettings,
    dataConnectionInputs,
    datasetOutputSettings,
    deployment: deployment ? { ...deployment, status: deploymentStatus } : null,
    joinTransforms,
    unionTransforms,
    localDeploymentStatus: deploymentStatus,
    localOutputs,
    ontologyLinkOutputs,
    timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs,
    parameters,
    customFunctions,
    mappingBlueprints,
    localTransforms,
    localUploads,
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
    samplingStrategies,
    syncReadModes,
    viewport
  }), [
    activeNodeId,
    buildSettings,
    dataConnectionInputs,
    datasetOutputSettings,
    deployment,
    joinTransforms,
    unionTransforms,
    localDeploymentStatus,
    localOutputs,
    ontologyLinkOutputs,
    timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs,
    parameters,
    customFunctions,
    mappingBlueprints,
    localTransforms,
    localUploads,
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
    samplingStrategies,
    syncReadModes,
    viewport
  ]);

  useEffect(() => {
    const current = currentWorkspaceView();
    const fingerprint = editableWorkspaceFingerprint(current);
    if (historyResetPendingRef.current) {
      historyResetPendingRef.current = false;
      lastTrackedViewRef.current = cloneWorkspaceView(current);
      lastFingerprintRef.current = fingerprint;
      return;
    }
    if (fingerprint === lastFingerprintRef.current) return;
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(PIPELINE_UNDO_LIMIT - 1)),
      lastTrackedViewRef.current
    ];
    redoStackRef.current = [];
    lastTrackedViewRef.current = cloneWorkspaceView(current);
    lastFingerprintRef.current = fingerprint;
    workspaceEditRevisionRef.current += 1;
    setHistoryVersion((version) => version + 1);
  }, [currentWorkspaceView]);

  const undoWorkspace = useCallback(() => {
    const target = undoStackRef.current.at(-1);
    if (!target) return false;
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [
      ...redoStackRef.current.slice(-(PIPELINE_UNDO_LIMIT - 1)),
      cloneWorkspaceView(currentWorkspaceView())
    ];
    lastTrackedViewRef.current = cloneWorkspaceView(target);
    lastFingerprintRef.current = editableWorkspaceFingerprint(target);
    historyResetPendingRef.current = true;
    applyNormalizedWorkspaceView(target);
    setHistoryVersion((version) => version + 1);
    return true;
  }, [applyNormalizedWorkspaceView, currentWorkspaceView]);

  const redoWorkspace = useCallback(() => {
    const target = redoStackRef.current.at(-1);
    if (!target) return false;
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(PIPELINE_UNDO_LIMIT - 1)),
      cloneWorkspaceView(currentWorkspaceView())
    ];
    lastTrackedViewRef.current = cloneWorkspaceView(target);
    lastFingerprintRef.current = editableWorkspaceFingerprint(target);
    historyResetPendingRef.current = true;
    applyNormalizedWorkspaceView(target);
    setHistoryVersion((version) => version + 1);
    return true;
  }, [applyNormalizedWorkspaceView, currentWorkspaceView]);

  return {
    activeNodeId,
    applyWorkspaceView,
    buildSettings,
    canRedo: historyVersion >= 0 && redoStackRef.current.length > 0,
    canUndo: historyVersion >= 0 && undoStackRef.current.length > 0,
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
    parameters,
    customFunctions,
    mappingBlueprints,
    localTransforms,
    localUploads,
    markWorkspaceEdited,
    nodePositions,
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
    redoWorkspace,
    samplingStrategies,
    setActiveNodeId,
    setBuildSettings,
    setDataConnectionInputs,
    setDatasetOutputSettings,
    setDeployment,
    setJoinTransforms,
    setUnionTransforms,
    setLocalDeploymentStatus,
    setLocalOutputs,
    setOntologyLinkOutputs,
    setTimeSeriesSyncOutputs,
    setGeotemporalSeriesSyncOutputs,
    setParameters,
    setCustomFunctions,
    setMappingBlueprints,
    setLocalTransforms,
    setLocalUploads,
    setNodePositions,
    setNodeFolders,
    setColorGroups,
    setCollapsedColorGroups,
    setNodeViewStates,
    setOutputFolderSelected,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPipelineCoachVisible,
    setPipelineStarted,
    setPipelineStartMode,
    setPreviewCollapsed,
    setPreviewTab,
    setSamplingStrategies,
    setSyncReadModes,
    setViewport,
    syncReadModes,
    undoWorkspace,
    nodeViewStates,
    viewport
  };
}

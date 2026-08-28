import type {
  PipelineBuildSettings,
  PipelineCustomFunctionDefinition,
  PipelineDataConnectionInputBinding,
  PipelineDatasetOutputSettings,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineOntologyLinkOutputDefinition,
  PipelineTimeSeriesSyncOutputDefinition,
  PipelineParameterDefinition,
  PipelineWorkspaceState
} from "#shared/pipeline";
import { normalizePipelineParameters } from "#shared/pipeline_parameters";
import { normalizePipelineCustomFunctions } from "#shared/pipeline_custom_functions";
import { defaultPipelineBuildSettings, normalizePipelineBuildSettings } from "./pipelineBuildSettingsModel";
import { pipelineDatasetOutputSettingsWithObjectPrimaryKeys } from "../outputs/pipelineDatasetOutputSettingsModel";
import {
  pipelineWorkspaceLayoutFromInput,
  pipelineWorkspaceSnapshotFromInput,
  type PipelineWorkspaceCache
} from "./pipelineWorkspacePersistence";
import type {
  CanvasViewport,
  JoinTransform,
  UnionTransform,
  PipelineDeploymentRecord,
  PipelineLayoutStorage,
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

export interface PipelineWorkspaceViewDefaults {
  localDeploymentStatus?: PipelineLocalDeploymentStatus;
  outputFolderSelected?: boolean;
  outputsPanelMode?: PipelineOutputsPanelMode;
  previewTab?: PreviewTab;
  viewport: CanvasViewport;
}

export interface PipelineWorkspaceViewState {
  activeNodeId: string | null;
  dataConnectionInputs: PipelineDataConnectionInputBinding[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  buildSettings: PipelineBuildSettings;
  deployment: PipelineDeploymentRecord | null;
  joinTransforms: JoinTransform[];
  unionTransforms: UnionTransform[];
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  mappingBlueprints?: PipelineMappingBlueprintDraft[];
  localTransforms: PipelineLocalTransformRecord[];
  localUploads: PipelineLocalUploadRecord[];
  nodePositions: Record<string, NodePosition>;
  nodeViewStates: Record<string, PipelineNodeViewState>;
  nodeFolders?: PipelineNodeFolder[];
  colorGroups?: PipelineColorGroupDefinition[];
  collapsedColorGroups?: PipelineNodeViewColor[];
  outputFolderSelected: boolean;
  outputsCollapsed: boolean;
  outputsPanelMode: PipelineOutputsPanelMode;
  pipelineCoachVisible: boolean;
  pipelineStarted: boolean;
  pipelineStartMode: PipelineWelcomeActionId | null;
  previewCollapsed: boolean;
  previewTab: PreviewTab;
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  syncReadModes: Record<string, PipelineSyncReadMode>;
  viewport: CanvasViewport;
}

export interface PipelineWorkspaceSnapshotViewInput {
  deployment?: PipelineDeploymentRecord | null;
  deploymentStatus?: PipelineLocalDeploymentStatus;
  projectId: string | null | undefined;
  resourceId: string | null | undefined;
  resourceName?: string | null;
  view: PipelineWorkspaceViewState;
}

export function pipelineWorkspaceDefaultViewState(
  defaults: PipelineWorkspaceViewDefaults
): PipelineWorkspaceViewState {
  return {
    activeNodeId: null,
    dataConnectionInputs: [],
    datasetOutputSettings: {},
    buildSettings: defaultPipelineBuildSettings,
    deployment: null,
    joinTransforms: [],
    unionTransforms: [],
    localDeploymentStatus: defaults.localDeploymentStatus ?? "idle",
    localOutputs: [],
    ontologyLinkOutputs: [],
    timeSeriesSyncOutputs: [],
    geotemporalSeriesSyncOutputs: [],
    parameters: [],
    customFunctions: [],
    mappingBlueprints: [],
    localTransforms: [],
    localUploads: [],
    nodePositions: {},
    nodeViewStates: {},
    nodeFolders: [],
    colorGroups: [],
    collapsedColorGroups: [],
    outputFolderSelected: defaults.outputFolderSelected ?? true,
    outputsCollapsed: false,
    outputsPanelMode: defaults.outputsPanelMode ?? "outputs",
    pipelineCoachVisible: false,
    pipelineStarted: false,
    pipelineStartMode: null,
    previewCollapsed: false,
    previewTab: defaults.previewTab ?? "selection",
    samplingStrategies: {},
    syncReadModes: {},
    viewport: defaults.viewport
  };
}

export function normalizePipelineWorkspaceViewState(
  view: PipelineWorkspaceViewState
): PipelineWorkspaceViewState {
  const localOutputs = view.localOutputs ?? [];
  return {
    activeNodeId: view.activeNodeId ?? null,
    dataConnectionInputs: view.dataConnectionInputs ?? [],
    datasetOutputSettings: pipelineDatasetOutputSettingsWithObjectPrimaryKeys(
      view.datasetOutputSettings ?? {},
      localOutputs
    ),
    buildSettings: normalizePipelineBuildSettings(view.buildSettings),
    deployment: view.deployment ?? null,
    joinTransforms: view.joinTransforms ?? [],
    unionTransforms: view.unionTransforms ?? [],
    localDeploymentStatus: view.localDeploymentStatus ?? "idle",
    localOutputs,
    ontologyLinkOutputs: view.ontologyLinkOutputs ?? [],
    timeSeriesSyncOutputs: view.timeSeriesSyncOutputs ?? [],
    geotemporalSeriesSyncOutputs: view.geotemporalSeriesSyncOutputs ?? [],
    parameters: normalizePipelineParameters(view.parameters),
    customFunctions: normalizePipelineCustomFunctions(view.customFunctions),
    mappingBlueprints: view.mappingBlueprints ?? [],
    localTransforms: view.localTransforms ?? [],
    localUploads: view.localUploads ?? [],
    nodePositions: view.nodePositions ?? {},
    nodeViewStates: view.nodeViewStates ?? {},
    nodeFolders: view.nodeFolders ?? [],
    colorGroups: view.colorGroups ?? [],
    collapsedColorGroups: view.collapsedColorGroups ?? [],
    outputFolderSelected: view.outputFolderSelected ?? true,
    outputsCollapsed: view.outputsCollapsed ?? false,
    outputsPanelMode: view.outputsPanelMode ?? "outputs",
    pipelineCoachVisible: view.pipelineCoachVisible ?? false,
    pipelineStarted: view.pipelineStarted ?? false,
    pipelineStartMode: view.pipelineStartMode ?? null,
    previewCollapsed: view.previewCollapsed ?? false,
    previewTab: view.previewTab ?? "selection",
    samplingStrategies: view.samplingStrategies ?? {},
    syncReadModes: view.syncReadModes ?? {},
    viewport: view.viewport
  };
}

export function pipelineWorkspaceViewStateFromCache(
  cache: PipelineWorkspaceCache,
  defaults: PipelineWorkspaceViewDefaults
): PipelineWorkspaceViewState {
  const layout = cache.layout;
  return {
    activeNodeId: layout.activeNodeId ?? null,
    dataConnectionInputs: cache.dataConnectionInputs ?? [],
    datasetOutputSettings: cache.datasetOutputSettings ?? {},
    buildSettings: normalizePipelineBuildSettings(cache.buildSettings),
    deployment: cache.deployment ?? null,
    joinTransforms: cache.localJoins,
    unionTransforms: cache.localUnions ?? [],
    localDeploymentStatus: layout.localDeploymentStatus ?? defaults.localDeploymentStatus ?? "idle",
    localOutputs: cache.localOutputs,
    ontologyLinkOutputs: cache.ontologyLinkOutputs ?? [],
    timeSeriesSyncOutputs: cache.timeSeriesSyncOutputs ?? [],
    geotemporalSeriesSyncOutputs: cache.geotemporalSeriesSyncOutputs ?? [],
    parameters: normalizePipelineParameters(cache.parameters),
    customFunctions: normalizePipelineCustomFunctions(cache.customFunctions),
    mappingBlueprints: cache.mappingBlueprints ?? [],
    localTransforms: cache.localTransforms,
    localUploads: cache.localUploads,
    nodePositions: layout.nodePositions ?? {},
    nodeViewStates: layout.nodeViewStates ?? {},
    nodeFolders: layout.nodeFolders ?? [],
    colorGroups: layout.colorGroups ?? [],
    collapsedColorGroups: layout.collapsedColorGroups ?? [],
    outputFolderSelected: layout.outputFolderSelected ?? defaults.outputFolderSelected ?? true,
    outputsCollapsed: layout.outputsCollapsed ?? false,
    outputsPanelMode: layout.outputsPanelMode ?? defaults.outputsPanelMode ?? "outputs",
    pipelineCoachVisible: layout.coachVisible ?? false,
    pipelineStarted: layout.pipelineStarted ?? false,
    pipelineStartMode: layout.pipelineStartMode ?? null,
    previewCollapsed: layout.previewCollapsed ?? false,
    previewTab: layout.previewTab ?? defaults.previewTab ?? "selection",
    samplingStrategies: layout.samplingStrategies ?? {},
    syncReadModes: layout.syncReadModes ?? {},
    viewport: layout.viewport ?? defaults.viewport
  };
}

export function pipelineWorkspaceLayoutFromViewState(view: PipelineWorkspaceViewState): PipelineLayoutStorage {
  return pipelineWorkspaceLayoutFromInput({
    activeNodeId: view.activeNodeId,
    localDeploymentStatus: view.localDeploymentStatus,
    nodePositions: view.nodePositions,
    nodeViewStates: view.nodeViewStates,
    nodeFolders: view.nodeFolders,
    colorGroups: view.colorGroups,
    collapsedColorGroups: view.collapsedColorGroups,
    outputFolderSelected: view.outputFolderSelected,
    outputsCollapsed: view.outputsCollapsed,
    outputsPanelMode: view.outputsPanelMode,
    pipelineCoachVisible: view.pipelineCoachVisible,
    pipelineStarted: view.pipelineStarted,
    pipelineStartMode: view.pipelineStartMode,
    previewCollapsed: view.previewCollapsed,
    previewTab: view.previewTab,
    samplingStrategies: view.samplingStrategies,
    syncReadModes: view.syncReadModes,
    viewport: view.viewport
  });
}

export function pipelineWorkspaceCacheFromViewState(view: PipelineWorkspaceViewState): PipelineWorkspaceCache {
  return {
    dataConnectionInputs: view.dataConnectionInputs,
    datasetOutputSettings: view.datasetOutputSettings,
    buildSettings: view.buildSettings,
    ...(view.deployment ? { deployment: view.deployment } : {}),
    layout: pipelineWorkspaceLayoutFromViewState(view),
    localUploads: view.localUploads,
    localTransforms: view.localTransforms,
    localJoins: view.joinTransforms,
    localUnions: view.unionTransforms,
    localOutputs: view.localOutputs,
    ontologyLinkOutputs: view.ontologyLinkOutputs,
    timeSeriesSyncOutputs: view.timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs: view.geotemporalSeriesSyncOutputs,
    parameters: view.parameters,
    customFunctions: view.customFunctions,
    mappingBlueprints: view.mappingBlueprints
  };
}

export function pipelineWorkspaceSnapshotFromViewState(
  input: PipelineWorkspaceSnapshotViewInput
): PipelineWorkspaceState | null {
  const deploymentStatus = input.deploymentStatus ?? input.view.localDeploymentStatus;
  return pipelineWorkspaceSnapshotFromInput({
    activeNodeId: input.view.activeNodeId,
    dataConnectionInputs: input.view.dataConnectionInputs,
    datasetOutputSettings: input.view.datasetOutputSettings,
    buildSettings: input.view.buildSettings,
    deployment: input.deployment ?? input.view.deployment,
    deploymentStatus,
    localDeploymentStatus: deploymentStatus,
    localJoins: input.view.joinTransforms,
    localUnions: input.view.unionTransforms,
    localOutputs: input.view.localOutputs,
    ontologyLinkOutputs: input.view.ontologyLinkOutputs,
    timeSeriesSyncOutputs: input.view.timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs: input.view.geotemporalSeriesSyncOutputs,
    parameters: input.view.parameters,
    customFunctions: input.view.customFunctions,
    mappingBlueprints: input.view.mappingBlueprints,
    localTransforms: input.view.localTransforms,
    localUploads: input.view.localUploads,
    nodePositions: input.view.nodePositions,
    nodeViewStates: input.view.nodeViewStates,
    nodeFolders: input.view.nodeFolders,
    colorGroups: input.view.colorGroups,
    collapsedColorGroups: input.view.collapsedColorGroups,
    outputFolderSelected: input.view.outputFolderSelected,
    outputsCollapsed: input.view.outputsCollapsed,
    outputsPanelMode: input.view.outputsPanelMode,
    pipelineCoachVisible: input.view.pipelineCoachVisible,
    pipelineStarted: input.view.pipelineStarted,
    pipelineStartMode: input.view.pipelineStartMode,
    previewCollapsed: input.view.previewCollapsed,
    previewTab: input.view.previewTab,
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceName: input.resourceName,
    samplingStrategies: input.view.samplingStrategies,
    syncReadModes: input.view.syncReadModes,
    viewport: input.view.viewport
  });
}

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
import { readStorageItem, writeStorageItem } from "../../../shared/constants";
import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import {
  maxZoom,
  minZoom,
  pipelineWelcomeActionIds
} from "../core/pipelineConstants";
import { isPipelineSamplingStrategy } from "../domain/pipelineSamplingStrategyModel";
import { normalizePipelineNodeFolders } from "../graph/pipelineNodeFolderModel";
import { pipelineNodeViewColors } from "../core/pipelineTypes";
import type {
  CanvasViewport,
  JoinTransform,
  UnionTransform,
  NodePosition,
  PipelineLayoutStorage,
  PipelineDeploymentRecord,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineColorGroupDefinition,
  PipelineNodeViewColor,
  PipelineNodeFolder,
  PipelineNodeViewState,
  PipelineOutputsPanelMode,
  PipelineSamplingStrategy,
  PipelineSyncReadMode,
  PipelineWelcomeActionId,
  PreviewTab
} from "../core/pipelineTypes";

export type PipelineWorkspaceCache = {
  buildSettings?: PipelineBuildSettings;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  deployment?: PipelineDeploymentRecord;
  layout: PipelineLayoutStorage;
  localUploads: PipelineLocalUploadRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localJoins: JoinTransform[];
  localUnions?: UnionTransform[];
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  mappingBlueprints?: PipelineMappingBlueprintDraft[];
};

export type PipelineWorkspaceLayoutInput = {
  activeNodeId: string | null;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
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
};

type PipelineWorkspaceStateInput = {
  buildSettings?: PipelineBuildSettings;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  deployment?: PipelineDeploymentRecord | null;
  projectId: string | null | undefined;
  resourceId: string | null | undefined;
  resourceName?: string | null;
  layout: PipelineLayoutStorage;
  localUploads: PipelineLocalUploadRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localJoins: JoinTransform[];
  localUnions?: UnionTransform[];
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  mappingBlueprints?: PipelineMappingBlueprintDraft[];
  deploymentStatus: PipelineLocalDeploymentStatus;
};

export type PipelineWorkspaceSnapshotInput = PipelineWorkspaceLayoutInput & {
  buildSettings?: PipelineBuildSettings;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  deployment?: PipelineDeploymentRecord | null;
  deploymentStatus: PipelineLocalDeploymentStatus;
  localJoins: JoinTransform[];
  localUnions?: UnionTransform[];
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  mappingBlueprints?: PipelineMappingBlueprintDraft[];
  localTransforms: PipelineLocalTransformRecord[];
  localUploads: PipelineLocalUploadRecord[];
  projectId: string | null | undefined;
  resourceId: string | null | undefined;
  resourceName?: string | null;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isPipelineWelcomeActionId(value: unknown): value is PipelineWelcomeActionId {
  return typeof value === "string" && pipelineWelcomeActionIds.includes(value as PipelineWelcomeActionId);
}

function isPreviewTab(value: unknown): value is PreviewTab {
  return typeof value === "string"
    && ["selection", "preview", "join", "transformations", "suggestions"].includes(value);
}

function readPipelineOutputsPanelMode(value: unknown): PipelineOutputsPanelMode | undefined {
  if (value === "reusables") return "parameters";
  return typeof value === "string" && ["outputs", "outputConfig", "linkType", "timeSeriesSync", "deploy", "jobGroup", "parameters", "customFunctions"].includes(value)
    ? value as PipelineOutputsPanelMode
    : undefined;
}

function isPipelineLocalDeploymentStatus(value: unknown): value is PipelineLocalDeploymentStatus {
  return typeof value === "string" && ["idle", "running", "succeeded", "dirty"].includes(value);
}

function isPipelineSyncReadMode(value: unknown): value is PipelineSyncReadMode {
  return typeof value === "string" && ["snapshot", "incremental"].includes(value);
}

function isPipelineNodeViewColor(value: unknown): value is PipelineNodeViewColor {
  return typeof value === "string" && pipelineNodeViewColors.includes(value as PipelineNodeViewColor);
}

function readSyncReadModes(value: unknown): Record<string, PipelineSyncReadMode> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const entries = Object.entries(value)
    .filter((entry): entry is [string, PipelineSyncReadMode] =>
      Boolean(entry[0]) && isPipelineSyncReadMode(entry[1]));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function readSamplingStrategies(value: unknown): Record<string, PipelineSamplingStrategy> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const entries = Object.entries(value)
    .filter((entry): entry is [string, PipelineSamplingStrategy] =>
      Boolean(entry[0]) && isPipelineSamplingStrategy(entry[1]));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function readNodeViewStates(value: unknown): Record<string, PipelineNodeViewState> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const entries = Object.entries(value).flatMap(([nodeId, state]) => {
    if (!nodeId || !state || typeof state !== "object") return [];
    const candidate = state as PipelineNodeViewState;
    const parsed: PipelineNodeViewState = {};
    if (isPipelineNodeViewColor(candidate.color)) parsed.color = candidate.color;
    if (typeof candidate.hidden === "boolean") parsed.hidden = candidate.hidden;
    return Object.keys(parsed).length ? [[nodeId, parsed] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function readCollapsedColorGroups(value: unknown): PipelineNodeViewColor[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const colors = [...new Set(value.filter(isPipelineNodeViewColor))];
  return colors.length ? colors : undefined;
}

function readColorGroups(value: unknown): PipelineColorGroupDefinition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seenColors = new Set<PipelineNodeViewColor>();
  const groups = value.flatMap((item): PipelineColorGroupDefinition[] => {
    if (!item || typeof item !== "object") return [];
    const candidate = item as Partial<PipelineColorGroupDefinition>;
    if (!isPipelineNodeViewColor(candidate.color) || seenColors.has(candidate.color)) return [];
    const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
    if (!name) return [];
    seenColors.add(candidate.color);
    return [{ color: candidate.color, name }];
  });
  return groups.length ? groups : undefined;
}

export function readPipelineLayout(storageKey: string): PipelineLayoutStorage {
  if (typeof window === "undefined") return {};
  try {
    const raw = readStorageItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    const storage = parsed as PipelineLayoutStorage;
    const viewport = storage.viewport;
    const nodeFolders = normalizePipelineNodeFolders(storage.nodeFolders);
    return {
      pipelineStarted: typeof storage.pipelineStarted === "boolean" ? storage.pipelineStarted : undefined,
      pipelineStartMode: isPipelineWelcomeActionId(storage.pipelineStartMode) ? storage.pipelineStartMode : undefined,
      previewCollapsed: typeof storage.previewCollapsed === "boolean" ? storage.previewCollapsed : undefined,
      outputsCollapsed: typeof storage.outputsCollapsed === "boolean" ? storage.outputsCollapsed : undefined,
      nodePositions: storage.nodePositions && typeof storage.nodePositions === "object" ? storage.nodePositions : undefined,
      viewport: viewport && Number.isFinite(viewport.x) && Number.isFinite(viewport.y) && Number.isFinite(viewport.zoom)
        ? { x: viewport.x, y: viewport.y, zoom: clamp(viewport.zoom, minZoom, maxZoom) }
        : undefined,
      activeNodeId: typeof storage.activeNodeId === "string" ? storage.activeNodeId : undefined,
      previewTab: isPreviewTab(storage.previewTab) ? storage.previewTab : undefined,
      outputsPanelMode: readPipelineOutputsPanelMode(storage.outputsPanelMode),
      outputFolderSelected: typeof storage.outputFolderSelected === "boolean" ? storage.outputFolderSelected : undefined,
      localDeploymentStatus: isPipelineLocalDeploymentStatus(storage.localDeploymentStatus) ? storage.localDeploymentStatus : undefined,
      coachVisible: typeof storage.coachVisible === "boolean" ? storage.coachVisible : undefined,
      syncReadModes: readSyncReadModes(storage.syncReadModes),
      samplingStrategies: readSamplingStrategies(storage.samplingStrategies),
      nodeViewStates: readNodeViewStates(storage.nodeViewStates),
      nodeFolders: nodeFolders.length ? nodeFolders : undefined,
      colorGroups: readColorGroups(storage.colorGroups),
      collapsedColorGroups: readCollapsedColorGroups(storage.collapsedColorGroups)
    };
  } catch {
    return {};
  }
}

export function writePipelineLayout(storageKey: string, storage: PipelineLayoutStorage) {
  if (typeof window === "undefined") return;
  writeStorageItem(storageKey, JSON.stringify(storage));
}

export function readPipelineWorkspaceCache(storageKey: string): PipelineWorkspaceCache {
  return {
    layout: readPipelineLayout(storageKey),
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: []
  };
}

export function writePipelineWorkspaceCache(storageKey: string, cache: PipelineWorkspaceCache) {
  writePipelineLayout(storageKey, cache.layout);
}

export function pipelineWorkspaceDeploymentStatus(workspace: PipelineWorkspaceState): PipelineLocalDeploymentStatus {
  return workspace.layout.localDeploymentStatus ?? workspace.deployment?.status ?? "idle";
}

export function pipelineDeploymentStatusAfterLocalChange(status: PipelineLocalDeploymentStatus): PipelineLocalDeploymentStatus {
  return status === "succeeded" ? "dirty" : status;
}

export function pipelineWorkspaceCacheFromRemote(workspace: PipelineWorkspaceState): PipelineWorkspaceCache {
  const deploymentStatus = pipelineWorkspaceDeploymentStatus(workspace);
  return {
    buildSettings: workspace.buildSettings,
    dataConnectionInputs: workspace.dataConnectionInputs ?? [],
    datasetOutputSettings: workspace.datasetOutputSettings ?? {},
    ...(workspace.deployment ? { deployment: workspace.deployment } : {}),
    layout: {
      ...workspace.layout,
      localDeploymentStatus: deploymentStatus
    },
    localUploads: workspace.localUploads,
    localTransforms: workspace.localTransforms,
    localJoins: workspace.localJoins,
    localUnions: workspace.localUnions ?? [],
    localOutputs: workspace.localOutputs,
    ontologyLinkOutputs: workspace.ontologyLinkOutputs ?? [],
    timeSeriesSyncOutputs: workspace.timeSeriesSyncOutputs ?? [],
    geotemporalSeriesSyncOutputs: workspace.geotemporalSeriesSyncOutputs ?? [],
    parameters: normalizePipelineParameters(workspace.parameters),
    customFunctions: normalizePipelineCustomFunctions(workspace.customFunctions),
    mappingBlueprints: workspace.mappingBlueprints ?? []
  };
}

export function pipelineWorkspaceLayoutFromInput(input: PipelineWorkspaceLayoutInput): PipelineLayoutStorage {
  return {
    pipelineStarted: input.pipelineStarted,
    pipelineStartMode: input.pipelineStartMode ?? undefined,
    previewCollapsed: input.previewCollapsed,
    outputsCollapsed: input.outputsCollapsed,
    nodePositions: input.nodePositions,
    nodeViewStates: Object.keys(input.nodeViewStates).length ? input.nodeViewStates : undefined,
    nodeFolders: input.nodeFolders?.length ? normalizePipelineNodeFolders(input.nodeFolders) : undefined,
    colorGroups: input.colorGroups?.length ? readColorGroups(input.colorGroups) : undefined,
    collapsedColorGroups: input.collapsedColorGroups?.length ? [...new Set(input.collapsedColorGroups)] : undefined,
    viewport: input.viewport,
    activeNodeId: input.activeNodeId ?? undefined,
    previewTab: input.previewTab,
    outputsPanelMode: input.outputsPanelMode,
    outputFolderSelected: input.outputFolderSelected,
    localDeploymentStatus: input.localDeploymentStatus,
    coachVisible: input.pipelineCoachVisible || undefined,
    samplingStrategies: Object.keys(input.samplingStrategies).length ? input.samplingStrategies : undefined,
    syncReadModes: Object.keys(input.syncReadModes).length ? input.syncReadModes : undefined
  };
}

export function pipelineWorkspaceFromInput(input: PipelineWorkspaceStateInput): PipelineWorkspaceState | null {
  if (!input.projectId || !input.resourceId) return null;
  return {
    version: 1,
    projectBinding: {
      projectId: input.projectId,
      resourceId: input.resourceId,
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      ...(input.resourceName ? { resourceName: input.resourceName } : {})
    },
    layout: input.layout,
    ...(input.dataConnectionInputs?.length ? { dataConnectionInputs: input.dataConnectionInputs } : {}),
    ...(input.datasetOutputSettings && Object.keys(input.datasetOutputSettings).length
      ? { datasetOutputSettings: input.datasetOutputSettings }
      : {}),
    ...(input.buildSettings ? { buildSettings: input.buildSettings } : {}),
    localUploads: input.localUploads,
    localTransforms: input.localTransforms,
    localJoins: input.localJoins,
    ...(input.localUnions?.length ? { localUnions: input.localUnions } : {}),
    localOutputs: input.localOutputs,
    ...(input.ontologyLinkOutputs?.length ? { ontologyLinkOutputs: input.ontologyLinkOutputs } : {}),
    ...(input.timeSeriesSyncOutputs?.length ? { timeSeriesSyncOutputs: input.timeSeriesSyncOutputs } : {}),
    ...(input.geotemporalSeriesSyncOutputs?.length ? { geotemporalSeriesSyncOutputs: input.geotemporalSeriesSyncOutputs } : {}),
    ...(input.parameters?.length ? { parameters: normalizePipelineParameters(input.parameters) } : {}),
    ...(input.customFunctions?.length ? { customFunctions: normalizePipelineCustomFunctions(input.customFunctions) } : {}),
    ...(input.mappingBlueprints?.length ? { mappingBlueprints: input.mappingBlueprints } : {}),
    deployment: input.deployment
      ? { ...input.deployment, status: input.deploymentStatus }
      : { status: input.deploymentStatus }
  };
}

export function pipelineWorkspaceSnapshotFromInput(input: PipelineWorkspaceSnapshotInput): PipelineWorkspaceState | null {
  return pipelineWorkspaceFromInput({
    buildSettings: input.buildSettings,
    dataConnectionInputs: input.dataConnectionInputs,
    datasetOutputSettings: input.datasetOutputSettings,
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceName: input.resourceName,
    layout: pipelineWorkspaceLayoutFromInput(input),
    localUploads: input.localUploads,
    localTransforms: input.localTransforms,
    localJoins: input.localJoins,
    localUnions: input.localUnions,
    localOutputs: input.localOutputs,
    ontologyLinkOutputs: input.ontologyLinkOutputs,
    timeSeriesSyncOutputs: input.timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs: input.geotemporalSeriesSyncOutputs,
    parameters: input.parameters,
    customFunctions: input.customFunctions,
    mappingBlueprints: input.mappingBlueprints,
    deployment: input.deployment,
    deploymentStatus: input.deploymentStatus
  });
}

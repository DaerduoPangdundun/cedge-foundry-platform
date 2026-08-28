import { useCallback, type Dispatch, type SetStateAction } from "react";
import type {
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceLifecycleAction,
  PipelineDatasetOutputSettings,
  PipelineMediaSetOutputDefinition,
  PipelineOntologyOutputDefinition,
  PipelineVirtualTableOutputDefinition
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { SectionId, Selection } from "../../../shared/types";
import {
  localOutputDefaultTargetName,
  localOutputLayoutPlanForNode,
  localOutputRecordFromNode,
  nodePositionsWithLocalOutput,
  renamedLocalOutputRecord
} from "../local/pipelineLocalOutputs";
import {
  pipelineOutputDatasetResource,
  pipelineOutputObjectTypeCreateRequest,
  pipelinePreviewTableFromLocalPreview
} from "../outputs/pipelineOutputResourceAdapter";
import type {
  NodePosition,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNode,
  PipelineOutputsPanelMode
} from "../core/pipelineTypes";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import {
  loadPipelineEventReplaySourceGovernanceState,
  onboardPipelineEventReplaySourceState,
  requestPipelineEventReplaySourceApprovalState
} from "../clients/pipelineWorkspaceClient";
import { pipelineDatasetOutputSettingsWithObjectPrimaryKey } from "../outputs/pipelineDatasetOutputSettingsModel";

export interface UsePipelineOutputControllerInput {
  activeProjectId: string | null | undefined;
  activeResourceId: string | null | undefined;
  displayNodes: PipelineNode[];
  defaultVirtualTableSourceId?: string;
  i18n: I18nApi;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  markDeploymentDirtyIfBuilt: () => void;
  onLayoutChanged: () => void;
  onNavigate: (section: SectionId) => void;
  onNotice: (notice: string | null) => void;
  onSelect: (selection: Selection) => void;
  pipelineNameLabel: string;
  scopedPipelineUrl: ScopedPipelineUrl;
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setActiveNodeId: Dispatch<SetStateAction<string | null>>;
  setLocalOutputs: Dispatch<SetStateAction<PipelineLocalOutputRecord[]>>;
  setDatasetOutputSettings: Dispatch<SetStateAction<Record<string, PipelineDatasetOutputSettings>>>;
  setNodePositions: Dispatch<SetStateAction<Record<string, NodePosition>>>;
  setOutputTypeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setOutputsCollapsed: Dispatch<SetStateAction<boolean>>;
  setOutputsPanelMode: Dispatch<SetStateAction<PipelineOutputsPanelMode>>;
  setPendingRevealNodeId: Dispatch<SetStateAction<string | null>>;
}

export interface PipelineOutputController {
  analyzeLocalOutputInContour: (node: PipelineNode | null) => void;
  applyEventReplaySourceLifecycle: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration,
    approvalId: string
  ) => Promise<void>;
  createLocalOutputForNode: (node: PipelineNode | null, options?: { resetName?: boolean; outputType?: "dataset" | "objectType" | "mediaSet" | "virtualTable" }) => boolean;
  openLocalOutputDataset: (node: PipelineNode | null) => boolean;
  openLocalOutputObjectType: (node: PipelineNode | null) => boolean;
  requestEventReplaySourceApproval: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration
  ) => Promise<string>;
  reviewEventReplaySourceGovernance: (
    outputId: string,
    signal?: AbortSignal
  ) => Promise<PipelineEventReplaySourceGovernanceItem | null>;
  updateLocalOutputName: (outputId: string, targetName: string) => void;
  updateLocalOutputMediaSet: (outputId: string, definition: PipelineMediaSetOutputDefinition) => void;
  updateLocalOutputVirtualTable: (outputId: string, definition: PipelineVirtualTableOutputDefinition) => void;
  updateLocalOutputOntology: (outputId: string, definition: PipelineOntologyOutputDefinition) => void;
}

export function pipelineOutputControllerCanOpenNode(
  node: PipelineNode | null,
  deploymentStatus: PipelineLocalDeploymentStatus
): boolean {
  return Boolean(node?.kind === "output" && deploymentStatus === "succeeded");
}

export function pipelineOutputRecordForNode(
  outputs: PipelineLocalOutputRecord[],
  node: PipelineNode | null
): PipelineLocalOutputRecord | null {
  if (!node || node.kind !== "output") return null;
  return outputs.find((record) => record.id === node.id && record.preview.kind === "tabular") ?? null;
}

export function usePipelineOutputController({
  activeProjectId,
  activeResourceId,
  displayNodes,
  defaultVirtualTableSourceId,
  i18n,
  localDeploymentStatus,
  localOutputs,
  markDeploymentDirtyIfBuilt,
  onLayoutChanged,
  onNavigate,
  onNotice,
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
}: UsePipelineOutputControllerInput): PipelineOutputController {
  const createLocalOutputForNode = useCallback((node: PipelineNode | null, options: { resetName?: boolean; outputType?: "dataset" | "objectType" | "mediaSet" | "virtualTable" } = {}) => {
    if (!node?.localPreview || (options.outputType === "mediaSet" ? node.localPreview.kind !== "unstructured" : node.localPreview.kind !== "tabular")) return false;
    const defaultTargetName = localOutputDefaultTargetName(node, i18n.t("pipeline.outputConfig.defaultNewDatasetName"));
    const layoutPlan = localOutputLayoutPlanForNode(node, options.outputType === "mediaSet");
    if (!layoutPlan) return false;
    setLocalOutputs((current) => {
      const existing = current.find((output) => output.id === layoutPlan.outputId);
      const record = localOutputRecordFromNode({
        node,
        defaultTargetName,
        existingRecord: existing,
        resetName: options.resetName,
        outputType: options.outputType,
        virtualTableSourceId: defaultVirtualTableSourceId
      });
      if (!record) return current;
      return existing
        ? current.map((output) => output.id === layoutPlan.outputId ? record : output)
        : [...current, record];
    });
    setNodePositions((current) => nodePositionsWithLocalOutput(current, displayNodes, layoutPlan));
    setOutputsCollapsed(false);
    setOutputsPanelMode(options.outputType === "mediaSet" ? "mediaSet" : options.outputType === "virtualTable" ? "virtualTable" : "outputConfig");
    setActiveNodeId(layoutPlan.outputId);
    setPendingRevealNodeId(null);
    setActionMenuOpen(false);
    setOutputTypeMenuOpen(false);
    markDeploymentDirtyIfBuilt();
    onLayoutChanged();
    return true;
  }, [
    displayNodes,
    defaultVirtualTableSourceId,
    i18n,
    markDeploymentDirtyIfBuilt,
    onLayoutChanged,
    setActionMenuOpen,
    setActiveNodeId,
    setLocalOutputs,
    setNodePositions,
    setOutputTypeMenuOpen,
    setOutputsCollapsed,
    setOutputsPanelMode,
    setPendingRevealNodeId
  ]);

  const updateLocalOutputName = useCallback((outputId: string, targetName: string) => {
    setLocalOutputs((current) => current.map((output) => output.id === outputId
      ? renamedLocalOutputRecord(output, targetName)
      : output));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, setLocalOutputs]);

  const updateLocalOutputOntology = useCallback((
    outputId: string,
    definition: PipelineOntologyOutputDefinition
  ) => {
    setLocalOutputs((current) => current.map((output) => output.id === outputId
      ? { ...output, ontologyOutput: definition }
      : output));
    setDatasetOutputSettings((current) => {
      const settings = current[outputId];
      if (!settings) return current;
      const reconciled = pipelineDatasetOutputSettingsWithObjectPrimaryKey(
        settings,
        definition.primaryKeyColumnKey
      );
      return reconciled === settings ? current : { ...current, [outputId]: reconciled };
    });
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, setDatasetOutputSettings, setLocalOutputs]);

  const updateLocalOutputMediaSet = useCallback((outputId: string, definition: PipelineMediaSetOutputDefinition) => {
    setLocalOutputs((current) => current.map((output) => output.id === outputId
      ? { ...output, targetName: definition.title, mediaSetOutput: definition }
      : output));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, setLocalOutputs]);

  const updateLocalOutputVirtualTable = useCallback((outputId: string, definition: PipelineVirtualTableOutputDefinition) => {
    setLocalOutputs((current) => current.map((output) => output.id === outputId
      ? { ...output, targetName: definition.title, virtualTableOutput: definition }
      : output));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, setLocalOutputs]);

  const requestEventReplaySourceApproval = useCallback(async (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration
  ) => {
    const output = localOutputs.find((candidate) => candidate.id === outputId);
    if (!output) throw new Error(i18n.t("pipeline.eventReplay.outputMissing"));
    const response = await requestPipelineEventReplaySourceApprovalState(scopedPipelineUrl, {
      action,
      outputId,
      expectedOutputCreatedAt: output.createdAt,
      declaration
    });
    onNotice(i18n.t("pipeline.eventReplay.approvalRequested", { approvalId: response.approval.approvalId }));
    return response.approval.approvalId;
  }, [i18n, localOutputs, onNotice, scopedPipelineUrl]);

  const applyEventReplaySourceLifecycle = useCallback(async (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration,
    approvalId: string
  ) => {
    const output = localOutputs.find((candidate) => candidate.id === outputId);
    if (!output) throw new Error(i18n.t("pipeline.eventReplay.outputMissing"));
    const response = await onboardPipelineEventReplaySourceState(scopedPipelineUrl, {
      action,
      approvalId,
      outputId,
      expectedOutputCreatedAt: output.createdAt,
      declaration
    });
    setLocalOutputs(response.workspace.localOutputs);
    markDeploymentDirtyIfBuilt();
    onNotice(i18n.t("pipeline.eventReplay.lifecycleApplied", { action }));
  }, [i18n, localOutputs, markDeploymentDirtyIfBuilt, onNotice, scopedPipelineUrl, setLocalOutputs]);

  const reviewEventReplaySourceGovernance = useCallback(async (outputId: string, signal?: AbortSignal) => {
    const response = await loadPipelineEventReplaySourceGovernanceState(scopedPipelineUrl, signal);
    return response.items.find((item) => item.outputId === outputId) ?? null;
  }, [scopedPipelineUrl]);

  const openLocalOutputDataset = useCallback((node: PipelineNode | null) => {
    if (!pipelineOutputControllerCanOpenNode(node, localDeploymentStatus)) return false;
    const output = pipelineOutputRecordForNode(localOutputs, node);
    if (!output) return false;
    const resource = pipelineOutputDatasetResource({
      output,
      pipelineName: pipelineNameLabel,
      projectId: activeProjectId,
      trainedModelOutput: Boolean(node?.trainedModelOutput)
    });
    if (!resource) {
      onNotice(i18n.t("pipeline.upload.noProject"));
      return true;
    }
    onSelect({
      type: "projectfile",
      id: resource.resourceId,
      payload: {
        ...resource,
        previewTable: pipelinePreviewTableFromLocalPreview(output.preview)
      }
    });
    onNavigate("datasetPreview");
    return true;
  }, [activeProjectId, i18n, localDeploymentStatus, localOutputs, onNavigate, onNotice, onSelect, pipelineNameLabel]);

  const openLocalOutputObjectType = useCallback((node: PipelineNode | null) => {
    const output = pipelineOutputRecordForNode(localOutputs, node);
    if (!output) return false;
    const objectTypeCreateRequest = pipelineOutputObjectTypeCreateRequest({
      output,
      pipelineName: pipelineNameLabel,
      projectId: activeProjectId,
      pipelineResourceId: activeResourceId,
      pipelineResourceType: "data-pipeline"
    });
    if (!objectTypeCreateRequest) return false;
    onSelect({
      type: "datasetObjectCreateRequest",
      id: output.id,
      payload: objectTypeCreateRequest
    });
    onNavigate("ontology");
    return true;
  }, [activeProjectId, activeResourceId, localOutputs, onNavigate, onSelect, pipelineNameLabel]);

  const analyzeLocalOutputInContour = useCallback((node: PipelineNode | null) => {
    if (!pipelineOutputControllerCanOpenNode(node, localDeploymentStatus)) return;
    const output = pipelineOutputRecordForNode(localOutputs, node);
    if (!output) return;
    const resource = pipelineOutputDatasetResource({
      output,
      pipelineName: pipelineNameLabel,
      projectId: activeProjectId,
      trainedModelOutput: Boolean(node?.trainedModelOutput)
    });
    if (!resource) {
      onNotice(i18n.t("pipeline.upload.noProject"));
      return;
    }
    onSelect({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: {
        resource,
        previewTable: pipelinePreviewTableFromLocalPreview(output.preview),
        requestedAt: new Date().toISOString(),
        source: "pipeline-output"
      }
    });
    onNavigate("analysis");
  }, [activeProjectId, i18n, localDeploymentStatus, localOutputs, onNavigate, onNotice, onSelect, pipelineNameLabel]);

  return {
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
  };
}

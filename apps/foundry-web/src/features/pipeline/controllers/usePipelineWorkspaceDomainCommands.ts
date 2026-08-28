import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  PipelineCustomFunctionDefinition,
  PipelineDatasetOutputSettings,
  PipelineParameterDefinition,
  PipelineWorkspaceState
} from "#shared/pipeline";
import {
  extendPipelineTransformBoardSelection,
  pipelineSelectedTransformRecords,
  type PipelineTransformBoardSelectionDirection
} from "../domain/pipelineTransformBoardSelection";
import type {
  PipelineCheckpointStrategy,
  PipelineCustomTransformDraftRequest,
  PipelineEdge,
  PipelineNode
} from "../core/pipelineTypes";
import { pipelineTransformsWithCheckpointStrategy } from "../workspace/pipelineCheckpointModel";
import { buildPipelineExportBundle, downloadPipelineExportBundle } from "../workspace/pipelineExportModel";
import type { PipelineWorkspaceStateController } from "./usePipelineWorkspaceState";

export function usePipelineWorkspaceDomainCommands({
  activeBranchName,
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
  workspace
}: {
  activeBranchName: string;
  currentPipelineWorkspace: () => PipelineWorkspaceState | null;
  graphEdges: PipelineEdge[];
  graphNodes: PipelineNode[];
  i18n: I18nApi;
  markDeploymentDirtyIfBuilt: () => void;
  requestPipelineLayout: () => void;
  selectedTransformNodeIds: string[];
  setActionMenuOpen: Dispatch<SetStateAction<boolean>>;
  setCustomTransformDraftRequest: Dispatch<SetStateAction<PipelineCustomTransformDraftRequest>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedTransformNodeIds: Dispatch<SetStateAction<string[]>>;
  workspace: PipelineWorkspaceStateController;
}) {
  const exportPipeline = useCallback(() => {
    const current = currentPipelineWorkspace();
    if (!current) {
      setNotice(i18n.t("pipeline.export.workspaceRequired"));
      return;
    }
    const bundle = buildPipelineExportBundle({
      branchName: activeBranchName,
      graphEdges,
      graphNodes,
      workspace: current
    });
    if (!downloadPipelineExportBundle(bundle)) {
      setNotice(i18n.t("pipeline.export.unavailable"));
      return;
    }
    setNotice(i18n.t("pipeline.export.downloaded", { fileName: bundle.fileName }));
  }, [activeBranchName, currentPipelineWorkspace, graphEdges, graphNodes, i18n, setNotice]);

  const extendTransformBoardSelection = useCallback((
    nodeId: string,
    direction: PipelineTransformBoardSelectionDirection
  ): string | null => {
    const next = extendPipelineTransformBoardSelection({
      direction,
      edges: graphEdges,
      focusNodeId: nodeId,
      nodes: graphNodes,
      selectedNodeIds: selectedTransformNodeIds
    });
    if (!next) return null;
    setSelectedTransformNodeIds(next.nodeIds);
    workspace.setActiveNodeId(next.focusNodeId);
    setActionMenuOpen(false);
    return next.focusNodeId;
  }, [
    graphEdges,
    graphNodes,
    selectedTransformNodeIds,
    setActionMenuOpen,
    setSelectedTransformNodeIds,
    workspace.setActiveNodeId
  ]);

  const openSelectedTransformsAsCustomFunction = useCallback(() => {
    const selectedRecords = pipelineSelectedTransformRecords(selectedTransformNodeIds, workspace.localTransforms);
    if (selectedRecords.length < 2) {
      setNotice(i18n.t("pipeline.customFunctions.selectBoardSequence"));
      return;
    }
    setCustomTransformDraftRequest((current) => ({
      requestId: (current?.requestId ?? 0) + 1,
      transformIds: selectedRecords.map((record) => record.id)
    }));
    workspace.setOutputsCollapsed(false);
    workspace.setOutputsPanelMode("customFunctions");
    setActionMenuOpen(false);
  }, [
    i18n,
    selectedTransformNodeIds,
    setActionMenuOpen,
    setCustomTransformDraftRequest,
    setNotice,
    workspace.localTransforms,
    workspace.setOutputsCollapsed,
    workspace.setOutputsPanelMode
  ]);

  const updatePipelineParameters = useCallback(async (nextParameters: PipelineParameterDefinition[]) => {
    const { recomputePipelineParameterizedRecords } = await import("../domain/pipelineParametersModel");
    const recomputed = recomputePipelineParameterizedRecords({
      graphNodes,
      localOutputs: workspace.localOutputs,
      localTransforms: workspace.localTransforms,
      parameters: nextParameters
    });
    workspace.setParameters(nextParameters);
    workspace.setLocalTransforms(recomputed.localTransforms);
    workspace.setLocalOutputs(recomputed.localOutputs);
    markDeploymentDirtyIfBuilt();
    requestPipelineLayout();
    const staleCount = recomputed.staleTransformIds.length + recomputed.staleOutputIds.length;
    setNotice(staleCount
      ? i18n.t("pipeline.parameters.updatedWithStale", { count: i18n.number(staleCount) })
      : i18n.t("pipeline.parameters.updated"));
  }, [
    graphNodes,
    i18n,
    markDeploymentDirtyIfBuilt,
    requestPipelineLayout,
    setNotice,
    workspace.localOutputs,
    workspace.localTransforms,
    workspace.setLocalOutputs,
    workspace.setLocalTransforms,
    workspace.setParameters
  ]);

  const updatePipelineCustomFunctions = useCallback(async (nextDefinitions: PipelineCustomFunctionDefinition[]) => {
    const { recomputePipelineCustomFunctionRecords } = await import("../domain/pipelineCustomFunctionsModel");
    const recomputed = recomputePipelineCustomFunctionRecords({
      customFunctions: nextDefinitions,
      graphNodes,
      localOutputs: workspace.localOutputs,
      localTransforms: workspace.localTransforms,
      parameters: workspace.parameters
    });
    workspace.setCustomFunctions(nextDefinitions);
    workspace.setLocalTransforms(recomputed.localTransforms);
    workspace.setLocalOutputs(recomputed.localOutputs);
    markDeploymentDirtyIfBuilt();
    requestPipelineLayout();
    setNotice(recomputed.staleIds.length
      ? i18n.t("pipeline.customFunctions.updatedWithStale", { count: i18n.number(recomputed.staleIds.length) })
      : i18n.t("pipeline.customFunctions.updated"));
  }, [
    graphNodes,
    i18n,
    markDeploymentDirtyIfBuilt,
    requestPipelineLayout,
    setNotice,
    workspace.localOutputs,
    workspace.localTransforms,
    workspace.parameters,
    workspace.setCustomFunctions,
    workspace.setLocalOutputs,
    workspace.setLocalTransforms
  ]);

  const updateOntologyLinkOutputs = useCallback((nextDefinitions: typeof workspace.ontologyLinkOutputs) => {
    workspace.setOntologyLinkOutputs(nextDefinitions);
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setOntologyLinkOutputs]);

  const updateTimeSeriesSyncOutputs = useCallback((nextDefinitions: typeof workspace.timeSeriesSyncOutputs) => {
    workspace.setTimeSeriesSyncOutputs(nextDefinitions);
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setTimeSeriesSyncOutputs]);

  const updateGeotemporalSeriesSyncOutputs = useCallback((nextDefinitions: typeof workspace.geotemporalSeriesSyncOutputs) => {
    workspace.setGeotemporalSeriesSyncOutputs(nextDefinitions);
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setGeotemporalSeriesSyncOutputs]);

  const updateDatasetOutputSettings = useCallback((outputId: string, settings: PipelineDatasetOutputSettings) => {
    workspace.setDatasetOutputSettings((current) => ({ ...current, [outputId]: settings }));
    markDeploymentDirtyIfBuilt();
    requestPipelineLayout();
  }, [markDeploymentDirtyIfBuilt, requestPipelineLayout, workspace.setDatasetOutputSettings]);

  const setTransformCheckpoint = useCallback((nodeId: string, strategy: PipelineCheckpointStrategy | null) => {
    workspace.setLocalTransforms((current) =>
      pipelineTransformsWithCheckpointStrategy(current, nodeId, strategy));
    markDeploymentDirtyIfBuilt();
  }, [markDeploymentDirtyIfBuilt, workspace.setLocalTransforms]);

  return {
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
  };
}

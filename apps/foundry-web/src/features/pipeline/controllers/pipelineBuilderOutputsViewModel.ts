import type { DataConnectionSyncRunExecutionScope } from "../../../shared/types";
import type { PipelineBuilderAppViewProps } from "../view/PipelineBuilderAppView";
import {
  isPipelineMaterializedOutputNode,
  pipelineOutputSyncIds
} from "../graph/pipelineGraphUtils";
import { pipelineJobGroupForOutput } from "../outputs/pipelineJobGroupModel";
import { defaultPipelineBuildSettings } from "../workspace/pipelineBuildSettingsModel";
import { isRemovableLocalPipelineNode } from "../canvas/pipelineNodeCapabilities";
import { pipelineRunStrategySummary } from "./usePipelineRunsController";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

export function pipelineJobGroupExecutionScope(
  activeOutputNode: PipelineBuilderAppViewProps["outputsPanelProps"]["activeOutputNode"],
  syncIds: string[],
  jobGroupName: string,
  options: {
    jobGroupId?: string;
    outputNodes?: NonNullable<PipelineBuilderAppViewProps["outputsPanelProps"]["activeOutputNode"]>[];
    outputIds?: string[];
  } = {}
): DataConnectionSyncRunExecutionScope | undefined {
  if (!activeOutputNode || !syncIds.length) return undefined;
  const selectedOutputNodes = options.outputNodes?.filter((node) =>
    (options.outputIds ?? [activeOutputNode.id]).includes(node.id)
  ) ?? [];
  const outputNodes = selectedOutputNodes.length ? selectedOutputNodes : [activeOutputNode];
  return {
    kind: "pipeline_job_group",
    jobGroupId: options.jobGroupId ?? `${activeOutputNode.id}:default`,
    jobGroupName,
    outputId: activeOutputNode.id,
    outputName: activeOutputNode.label,
    outputIds: outputNodes.map((node) => node.id),
    outputNames: outputNodes.map((node) => node.label),
    syncIds
  };
}

export function buildPipelineBuilderOutputsProps({
  activeProjectId,
  activeNode,
  activeOutputNode,
  buildSettings = defaultPipelineBuildSettings,
  centerNode,
  customTransformDraftRequest,
  applyEventReplaySourceLifecycle,
  activeSyncId,
  deployPanelLoading,
  deployPanelSessionKey,
  deployPipeline,
  deployStarting,
  deploymentArtifacts,
  deploymentError,
  deploymentRun,
  deploymentRunningStage,
  deploymentScope,
  graphNodes = [],
  graphEdges = [],
  dataConnection,
  dataConnectionInputs,
  datasetOutputSettings,
  handleToolAction,
  i18n,
  joinTransforms = [],
  localDeploymentStatus,
  localOutputs = [],
  ontologyLinkOutputs = [],
  timeSeriesSyncOutputs = [],
  geotemporalSeriesSyncOutputs = [],
  unionTransforms = [],
  outputCapabilities,
  localTransforms = [],
  nodeFolders = [],
  parameters = [],
  customFunctions = [],
  openLocalOutputObjectType,
  onOpenWorkflowLineage,
  outputFolderLabel,
  outputFolderSelected,
  outputNodes,
  outputsCollapsed,
  outputsPanelMode,
  pipelinePreview,
  runSelectedSyncs,
  requestEventReplaySourceApproval,
  removeLocalPipelineNode,
  reviewEventReplaySourceGovernance,
  runnableSyncIds,
  running,
  scheduleLoading = false,
  scheduleMutating = false,
  schedules = [],
  schedulePanelRequestKey,
  scheduleTargetOutputId,
  mutateSchedule = async () => false,
  selectedRunnableCount,
  selectedSyncIds,
  setActiveNodeId,
  setBuildSettings,
  setCustomTransformDraftRequest,
  setNodeFolders,
  setNotice,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setSelectedSyncIds,
  setTab,
  syncReadModes,
  updateLocalOutputName,
  updateLocalOutputMediaSet,
  updateLocalOutputVirtualTable,
  updateLocalOutputOntology,
  updateOntologyLinkOutputs,
  updateTimeSeriesSyncOutputs,
  updateGeotemporalSeriesSyncOutputs,
  updateDatasetOutputSettings,
  updatePipelineParameters,
  updatePipelineCustomFunctions
}: PipelineBuilderRuntimeViewModelArgs): PipelineBuilderAppViewProps["outputsPanelProps"] {
  const runStrategy = pipelineRunStrategySummary({
    activeSyncId,
    runnableSyncIds,
    selectedSyncIds,
    syncReadModes
  });
  const runStrategyParts = [
    runStrategy.snapshot ? i18n.t("pipeline.output.runStrategy.snapshot", { count: i18n.number(runStrategy.snapshot) }) : null,
    runStrategy.incremental ? i18n.t("pipeline.output.runStrategy.incremental", { count: i18n.number(runStrategy.incremental) }) : null
  ].filter((item): item is string => Boolean(item));
  const activeJobGroup = activeOutputNode
    ? pipelineJobGroupForOutput(buildSettings, activeOutputNode.id)
    : null;
  const effectiveOutputNodes = outputNodes ?? [];
  const jobGroupOutputNodes = activeJobGroup
    ? effectiveOutputNodes.filter((node) => activeJobGroup.outputIds.includes(node.id))
    : activeOutputNode ? [activeOutputNode] : [];
  const jobGroupSyncIds = activeJobGroup
    ? Array.from(new Set(jobGroupOutputNodes.flatMap((node) => pipelineOutputSyncIds(node))))
    : runStrategy.syncIds;
  const jobGroupExecutionScope = outputsPanelMode === "jobGroup"
    ? pipelineJobGroupExecutionScope(
        activeOutputNode,
        jobGroupSyncIds,
        activeJobGroup?.name ?? i18n.t("pipeline.outputJobGroup.independent"),
        {
          ...(activeJobGroup ? { jobGroupId: activeJobGroup.id, outputIds: activeJobGroup.outputIds } : {}),
          outputNodes: effectiveOutputNodes
        }
      )
    : undefined;

  return {
    projectId: activeProjectId,
    activeNode,
    activeOutputNode,
    activeOutputRecord: localOutputs.find((output) => output.id === activeOutputNode?.id) ?? null,
    activeOutputPreview: activeNode?.id === activeOutputNode?.id ? pipelinePreview : null,
    buildSettings,
    canAddOutput: Boolean(activeNode && activeNode.kind !== "output" && activeNode.localPreview),
    collapsed: outputsCollapsed,
    customTransformDraftRequest,
    deployLoading: deployPanelLoading,
    deployPanelSessionKey,
    deployStarting,
    deploymentArtifacts,
    deploymentError,
    deploymentRun,
    deploymentStatus: localDeploymentStatus,
    deploymentRunningStage,
    deploymentScope,
    graphNodes,
    graphEdges,
    dataConnection,
    dataConnectionInputs,
    datasetOutputSettings,
    mode: outputsPanelMode,
    outputFolderSelected,
    outputFolderLabel,
    outputNodes,
    selectedSyncIds,
    runStrategyLabel: runStrategyParts.length ? runStrategyParts.join(" / ") : i18n.t("pipeline.output.runStrategy.none"),
    running,
    scheduleLoading,
    scheduleMutating,
    schedules,
    schedulePanelRequestKey,
    scheduleTargetOutputId,
    selectedRunnableCount: runStrategy.total || selectedRunnableCount,
    i18n,
    joinIds: joinTransforms.map((join) => join.id),
    unionIds: graphNodes.filter((node) => node.kind === "union").map((node) => node.id),
    localOutputs,
    ontologyLinkOutputs,
    timeSeriesSyncOutputs,
    geotemporalSeriesSyncOutputs,
    outputCapabilities,
    localTransforms,
    nodeFolders,
    parameters,
    customFunctions,
    onBackToOutputs: () => {
      setOutputsPanelMode("outputs");
      setNotice(null);
    },
    onBuildSettingsChange: setBuildSettings ?? (() => undefined),
    onCanDeleteNode: isRemovableLocalPipelineNode,
    onApplyEventReplayLifecycle: applyEventReplaySourceLifecycle,
    onCollapsedChange: setOutputsCollapsed,
    onDeploy: deployPipeline,
    onDeleteNodes: (nodeIds) => {
      const nodesById = new Map(graphNodes.map((node) => [node.id, node]));
      if (!nodeIds.every((nodeId) => {
        const node = nodesById.get(nodeId);
        return Boolean(node && isRemovableLocalPipelineNode(node));
      })) return false;
      return nodeIds.every((nodeId) => removeLocalPipelineNode(nodeId));
    },
    onInspectOutput: (node) => {
      setActiveNodeId(node.id);
      setOutputsCollapsed(false);
      if (isPipelineMaterializedOutputNode(node)) {
        setSelectedSyncIds([]);
        setOutputsPanelMode("outputConfig");
        return;
      }
      setSelectedSyncIds(pipelineOutputSyncIds(node));
      setOutputsPanelMode("outputs");
    },
    onManageLinkOutputs: () => {
      setOutputsCollapsed(false);
      setOutputsPanelMode("linkType");
      setNotice(null);
    },
    onManageTimeSeriesSyncOutputs: () => {
      setOutputsCollapsed(false);
      setOutputsPanelMode("timeSeriesSync");
      setNotice(null);
    },
    onManageGeotemporalSeriesSyncOutputs: () => {
      setOutputsCollapsed(false);
      setOutputsPanelMode("geotemporalSeriesSync");
      setNotice(null);
    },
    onParametersChange: updatePipelineParameters,
    onCustomFunctionsChange: updatePipelineCustomFunctions,
    onCustomTransformDraftRequestConsumed: () => setCustomTransformDraftRequest(null),
    onNodeFoldersChange: setNodeFolders,
    onCenterNode: centerNode,
    onOpenObjectType: openLocalOutputObjectType,
    onOpenWorkflowLineage,
    onOutputNameChange: updateLocalOutputName,
    onMediaSetOutputChange: updateLocalOutputMediaSet,
    onVirtualTableOutputChange: updateLocalOutputVirtualTable,
    onOntologyOutputChange: updateLocalOutputOntology,
    onOntologyLinkOutputsChange: updateOntologyLinkOutputs,
    onTimeSeriesSyncOutputsChange: updateTimeSeriesSyncOutputs,
    onGeotemporalSeriesSyncOutputsChange: updateGeotemporalSeriesSyncOutputs,
    onDatasetOutputSettingsChange: updateDatasetOutputSettings ?? (() => undefined),
    onRequestEventReplayApproval: requestEventReplaySourceApproval,
    onReviewEventReplayGovernance: reviewEventReplaySourceGovernance,
    onRunPlan: () => void runSelectedSyncs(activeSyncId, jobGroupExecutionScope),
    onScheduleMutate: mutateSchedule,
    onSelectedSyncIdsChange: setSelectedSyncIds,
    onViewDeploymentHistory: () => {
      setTab("history");
      setOutputsPanelMode("outputs");
      setOutputsCollapsed(true);
    },
    onToolAction: handleToolAction
  };
}

import { Button, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useState } from "react";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleRecord,
  PipelineBuildSettings,
  PipelineCustomFunctionDefinition,
  PipelineDataConnectionInputBinding,
  PipelineDatasetOutputSettings,
  PipelineDeploymentArtifact,
  PipelineDeploymentScope,
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceLifecycleAction,
  PipelineGraphEdge,
  PipelineGraphOutputPayload,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineMediaSetOutputDefinition,
  PipelineOntologyLinkOutputDefinition,
  PipelineOntologyOutputDefinition,
  PipelineParameterDefinition,
  PipelineOutputRuntimeCapabilities,
  PipelinePreviewResponse,
  PipelineTimeSeriesSyncOutputDefinition,
  PipelineVirtualTableOutputDefinition
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import { compactLabel, isPipelineMaterializedOutputNode } from "../graph/pipelineGraphUtils";
import type {
  PipelineActionId,
  PipelineCustomTransformDraftRequest,
  PipelineDeployPanelSession,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineNode,
  PipelineNodeFolder,
  PipelineOutputsPanelMode,
  Sync
} from "../core/pipelineTypes";
import { PipelineOutputConfigPanel } from "./PipelineOutputConfigPanel";
import { PipelineOutputJobGroupPanel } from "./PipelineOutputJobGroupPanel";
import { PipelineOutputsRail, type PipelineOutputRailTool } from "./PipelineOutputsRail";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { ChecksPanel } from "./ChecksPanel";
import { PipelineSchedulesPanel } from "./PipelineSchedulesPanel";
import { PipelineParametersPanel } from "./PipelineParametersPanel";
import { PipelineCustomFunctionsPanel } from "./PipelineCustomFunctionsPanel";
import { defaultPipelineBuildSettings } from "../workspace/pipelineBuildSettingsModel";
import { PipelineFileTreePanel } from "./PipelineFileTreePanel";
import { pipelineSchedulableOutputNodes } from "../scheduling/pipelineScheduleOutputModel";
import { PipelineLinkTypeOutputsPanel } from "./PipelineLinkTypeOutputsPanel";
import { pipelineObjectTypeOutputs } from "../outputs/pipelineLinkTypeOutputModel";
import { PipelineTimeSeriesSyncOutputsPanel } from "./PipelineTimeSeriesSyncOutputsPanel";
import { PipelineGeotemporalSeriesOutputsPanel } from "./PipelineGeotemporalSeriesOutputsPanel";
import { PipelineMediaSetOutputPanel } from "./PipelineMediaSetOutputPanel";
import { PipelineVirtualTableOutputPanel } from "./PipelineVirtualTableOutputPanel";
import { PipelineSyncOperationalDetails } from "./PipelineSyncOperationalDetails";

const PipelineDeployPanel = lazy(() =>
  import("./PipelineDeployPanel").then((module) => ({ default: module.PipelineDeployPanel }))
);

type PipelineOutputListMetric =
  | { kind: "columns"; count: number }
  | { kind: "mirrorRows"; count: number }
  | { kind: "syncContracts"; count: number };

function pipelineOutputPayload(node: PipelineNode): PipelineGraphOutputPayload {
  return node.payload as PipelineGraphOutputPayload;
}

function pipelineOutputActiveRowCount(node: PipelineNode): number | undefined {
  const count = pipelineOutputPayload(node).activeRowCount;
  return typeof count === "number" && Number.isFinite(count) ? count : undefined;
}

export function pipelineOutputDisplayLabel(node: PipelineNode): string {
  const payload = pipelineOutputPayload(node);
  return node.label || payload.targetObjectTypeId || payload.targetDatasetId || payload.target;
}

export function pipelineOutputReadinessDetail(node: PipelineNode, i18n: I18nApi): string | undefined {
  if (node.status !== "partial") return undefined;
  const syncs = pipelineOutputPayload(node).syncs ?? [];
  const missingObjectRefs = Array.from(new Set(syncs.flatMap((sync) => sync.readiness?.missingObjectRefs ?? [])));
  const unknownDomains = Array.from(new Set(syncs.flatMap((sync) => sync.readiness?.unknownDomains ?? [])));
  if (missingObjectRefs.length) {
    return i18n.t("pipeline.output.partialReadiness.missing", {
      objectRefs: missingObjectRefs.map(readinessObjectRefLabel).join(", ")
    });
  }
  if (unknownDomains.length) {
    return i18n.t("pipeline.output.partialReadiness.unknown", { domains: unknownDomains.join(", ") });
  }
  const blocker = syncs.flatMap((sync) => sync.blockers).find(Boolean);
  return blocker ?? i18n.t("pipeline.output.partialReadiness.generic");
}

function readinessObjectRefLabel(objectRef: string): string {
  return objectRef.replace(/^(?:entityset|navigation):/, "");
}

export function pipelineOutputListMetric(node: PipelineNode): PipelineOutputListMetric {
  const columnCount = node.localPreview?.columns.length;
  if (typeof columnCount === "number") return { kind: "columns", count: columnCount };
  const activeRowCount = pipelineOutputActiveRowCount(node);
  if (activeRowCount !== undefined) return { kind: "mirrorRows", count: activeRowCount };
  return { kind: "syncContracts", count: (pipelineOutputPayload(node).syncs ?? []).length };
}

function pipelineOutputSyncContractCount(outputNodes: PipelineNode[]): number {
  return outputNodes.reduce(
    (count, node) => count + (((node.payload as { syncs?: Sync[] }).syncs ?? []).length),
    0
  );
}

function pipelineOutputMetricLabel(metric: PipelineOutputListMetric, i18n: I18nApi, options: { mappedColumns?: boolean } = {}): string {
  if (metric.kind === "columns") {
    return options.mappedColumns
      ? i18n.t("pipeline.outputConfig.columnsMapped", { mapped: i18n.number(metric.count), total: i18n.number(metric.count) })
      : i18n.t("pipeline.columnsCount", { count: i18n.number(metric.count) });
  }
  if (metric.kind === "mirrorRows") {
    return i18n.t("pipeline.activeMirrorRowsCount", { count: i18n.number(metric.count) });
  }
  return i18n.t("pipeline.syncContractsCount", { count: i18n.number(metric.count) });
}

export function PipelineOutputsPanel({
  projectId,
  activeNode,
  activeOutputNode,
  activeOutputPreview,
  activeOutputRecord,
  buildSettings,
  canAddOutput,
  collapsed,
  customTransformDraftRequest,
  deployLoading,
  deployPanelSession,
  deployStarting,
  deploymentArtifacts = [],
  deploymentError,
  deploymentRun,
  deploymentStatus,
  deploymentRunningStage,
  deploymentScope,
  graphNodes,
  graphEdges = [],
  dataConnection,
  dataConnectionInputs = [],
  datasetOutputSettings = {},
  joinIds,
  localOutputs,
  ontologyLinkOutputs = [],
  timeSeriesSyncOutputs = [],
  geotemporalSeriesSyncOutputs = [],
  unionIds = [],
  outputCapabilities,
  localTransforms,
  nodeFolders = [],
  mode,
  outputFolderSelected,
  outputFolderLabel,
  outputNodes,
  parameters,
  customFunctions = [],
  runStrategyLabel,
  running,
  scheduleLoading,
  scheduleMutating,
  schedules,
  schedulePanelRequestKey,
  scheduleTargetOutputId,
  selectedSyncIds,
  selectedRunnableCount,
  i18n,
  onBackToOutputs,
  onBuildSettingsChange = () => undefined,
  onCanDeleteNode = () => false,
  onApplyEventReplayLifecycle,
  onCollapsedChange,
  onDeploy,
  onDeleteNodes = () => false,
  onInspectOutput,
  onManageLinkOutputs = () => undefined,
  onManageTimeSeriesSyncOutputs = () => undefined,
  onManageGeotemporalSeriesSyncOutputs = () => undefined,
  onParametersChange,
  onCustomFunctionsChange = () => undefined,
  onCustomTransformDraftRequestConsumed,
  onNodeFoldersChange = () => undefined,
  onCenterNode = () => undefined,
  onOpenObjectType,
  onOpenWorkflowLineage,
  onOutputNameChange,
  onMediaSetOutputChange = () => undefined,
  onVirtualTableOutputChange = () => undefined,
  onOntologyLinkOutputsChange = () => undefined,
  onTimeSeriesSyncOutputsChange = () => undefined,
  onGeotemporalSeriesSyncOutputsChange = () => undefined,
  onOntologyOutputChange,
  onDatasetOutputSettingsChange = () => undefined,
  onRequestEventReplayApproval,
  onReviewEventReplayGovernance,
  onRunPlan,
  onScheduleMutate,
  onSelectedSyncIdsChange,
  onConfigureBuildSettings,
  onViewDeploymentHistory,
  onToolAction
}: {
  projectId?: string;
  activeNode: PipelineNode | null;
  activeOutputNode: PipelineNode | null;
  activeOutputPreview?: PipelinePreviewResponse | null;
  activeOutputRecord: PipelineLocalOutputRecord | null;
  buildSettings?: PipelineBuildSettings;
  canAddOutput: boolean;
  collapsed: boolean;
  customTransformDraftRequest?: PipelineCustomTransformDraftRequest;
  deployLoading: boolean;
  deployPanelSession: PipelineDeployPanelSession;
  deployStarting: boolean;
  deploymentArtifacts?: PipelineDeploymentArtifact[];
  deploymentError?: string | null;
  deploymentRun: {
    completedAt: string | null;
    elapsedMs: number;
    startedAt: string | null;
  };
  deploymentStatus: PipelineLocalDeploymentStatus;
  deploymentRunningStage: "initializing" | "building";
  deploymentScope?: PipelineDeploymentScope;
  graphNodes: PipelineNode[];
  graphEdges?: PipelineGraphEdge[];
  dataConnection?: DataConnectionRegistryResponse;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  mode: PipelineOutputsPanelMode;
  outputFolderSelected: boolean;
  outputFolderLabel: string;
  outputNodes: PipelineNode[];
  parameters: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  runStrategyLabel: string;
  running: boolean;
  scheduleLoading: boolean;
  scheduleMutating: boolean;
  schedules: PipelineBuildScheduleRecord[];
  schedulePanelRequestKey: number;
  scheduleTargetOutputId: string | null;
  selectedSyncIds: string[];
  selectedRunnableCount: number;
  i18n: I18nApi;
  joinIds: string[];
  unionIds?: string[];
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  localTransforms: PipelineLocalTransformRecord[];
  nodeFolders?: PipelineNodeFolder[];
  onBackToOutputs: () => void;
  onBuildSettingsChange?: (settings: PipelineBuildSettings) => void;
  onCanDeleteNode?: (node: PipelineNode) => boolean;
  onApplyEventReplayLifecycle: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration,
    approvalId: string
  ) => Promise<void>;
  onCollapsedChange: (collapsed: boolean) => void;
  onDeploy: (scope?: PipelineDeploymentScope) => void;
  onDeleteNodes?: (nodeIds: string[]) => boolean;
  onInspectOutput: (node: PipelineNode) => void;
  onManageLinkOutputs?: () => void;
  onManageTimeSeriesSyncOutputs?: () => void;
  onManageGeotemporalSeriesSyncOutputs?: () => void;
  onParametersChange: (parameters: PipelineParameterDefinition[]) => void;
  onCustomFunctionsChange?: (definitions: PipelineCustomFunctionDefinition[]) => void;
  onCustomTransformDraftRequestConsumed?: () => void;
  onNodeFoldersChange?: (folders: PipelineNodeFolder[]) => void;
  onCenterNode?: (node: PipelineNode) => void;
  onOpenObjectType: (node: PipelineNode | null) => boolean;
  onOpenWorkflowLineage?: (objectTypeId: string) => void;
  onOutputNameChange: (outputId: string, targetName: string) => void;
  onMediaSetOutputChange?: (outputId: string, definition: PipelineMediaSetOutputDefinition) => void;
  onVirtualTableOutputChange?: (outputId: string, definition: PipelineVirtualTableOutputDefinition) => void;
  onOntologyLinkOutputsChange?: (definitions: PipelineOntologyLinkOutputDefinition[]) => void;
  onTimeSeriesSyncOutputsChange?: (definitions: PipelineTimeSeriesSyncOutputDefinition[]) => void;
  onGeotemporalSeriesSyncOutputsChange?: (definitions: PipelineGeotemporalSeriesSyncOutputDefinition[]) => void;
  onOntologyOutputChange: (outputId: string, definition: PipelineOntologyOutputDefinition) => void;
  onDatasetOutputSettingsChange?: (outputId: string, settings: PipelineDatasetOutputSettings) => void;
  onRequestEventReplayApproval: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration
  ) => Promise<string>;
  onReviewEventReplayGovernance: (
    outputId: string,
    signal?: AbortSignal
  ) => Promise<PipelineEventReplaySourceGovernanceItem | null>;
  onRunPlan: () => void;
  onScheduleMutate: (request: PipelineBuildScheduleMutationRequest) => Promise<boolean>;
  onSelectedSyncIdsChange: (syncIds: string[]) => void;
  onConfigureBuildSettings?: () => void;
  onViewDeploymentHistory: () => void;
  onToolAction: (actionId: PipelineActionId, targetLabel?: string) => void;
}) {
  const [inspectionTool, setInspectionTool] = useState<PipelineOutputRailTool | null>(null);
  const [requestedScheduleTargetId, setRequestedScheduleTargetId] = useState<string | null>(null);
  const targetOntologyLabel = outputFolderSelected && outputNodes.length
    ? i18n.t("pipeline.output.runtimeOntology")
    : i18n.t("pipeline.output.noOntology");
  const joinNodes = graphNodes.filter((node) => node.kind === "join" && joinIds.includes(node.id));
  const unionNodes = graphNodes.filter((node) => node.kind === "union" && unionIds.includes(node.id));
  const syncContractCount = pipelineOutputSyncContractCount(outputNodes);
  const hasSyncContracts = syncContractCount > 0;
  const schedulableOutputNodes = pipelineSchedulableOutputNodes(
    outputNodes,
    deploymentStatus,
    deploymentScope
  );

  useEffect(() => {
    setInspectionTool(null);
  }, [mode]);

  useEffect(() => {
    if (!schedulePanelRequestKey) return;
    setRequestedScheduleTargetId(scheduleTargetOutputId);
    setInspectionTool({
      icon: "calendar",
      id: "schedules",
      label: i18n.t("pipeline.output.rail.schedules")
    });
  }, [i18n, schedulePanelRequestKey, scheduleTargetOutputId]);

  if (collapsed) {
    return (
      <PipelineOutputsRail
        i18n={i18n}
        onCollapsedChange={(nextCollapsed) => {
          if (!nextCollapsed) setInspectionTool(null);
          onCollapsedChange(nextCollapsed);
        }}
        onInspectTool={(tool) => {
          if (tool.id === "schedules") setRequestedScheduleTargetId(null);
          setInspectionTool(tool);
          onCollapsedChange(false);
        }}
      />
    );
  }

  if (inspectionTool) {
    if (inspectionTool.id === "files") {
      return (
        <PipelineFileTreePanel
          folders={nodeFolders}
          i18n={i18n}
          nodes={graphNodes}
          onBack={() => {
            setInspectionTool(null);
            onBackToOutputs();
          }}
          onCanDeleteNode={onCanDeleteNode}
          onCenterNode={onCenterNode}
          onDeleteNodes={onDeleteNodes}
          onFoldersChange={onNodeFoldersChange}
        />
      );
    }
    if (inspectionTool.id === "schedules" && dataConnection) {
      return (
        <PipelineSchedulesPanel
          dataConnection={dataConnection}
          dataConnectionInputs={dataConnectionInputs}
          i18n={i18n}
          loading={scheduleLoading}
          mutating={scheduleMutating}
          outputNodes={schedulableOutputNodes}
          requestedTargetOutputId={requestedScheduleTargetId}
          schedules={schedules}
          onBackToOutputs={() => {
            setRequestedScheduleTargetId(null);
            setInspectionTool(null);
            onBackToOutputs();
          }}
          onCollapsedChange={onCollapsedChange}
          onMutate={onScheduleMutate}
        />
      );
    }
    if (inspectionTool.id === "checks" && dataConnection) {
      return (
        <aside className="pipeline-outputs-panel pipeline-output-inspection-panel">
          <header>
            <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
            <Icon icon="tick" />
            <strong>{inspectionTool.label}</strong>
            <Button
              aria-label={i18n.t("pipeline.output.collapse")}
              icon="chevron-right"
              minimal
              onClick={() => onCollapsedChange(true)}
              small
            />
          </header>
          <ChecksPanel
            buildSettings={buildSettings}
            dataConnection={dataConnection}
            dataConnectionInputs={dataConnectionInputs}
            graphEdges={graphEdges}
            graphNodes={graphNodes}
            i18n={i18n}
            localOutputs={localOutputs}
            localTransforms={localTransforms}
            parameters={parameters}
            outputFolderSelected={outputFolderSelected}
          />
        </aside>
      );
    }
    return (
      <PipelineOutputInspectionPanel
        graphNodes={graphNodes}
        i18n={i18n}
        joinIds={joinIds}
        outputFolderLabel={outputFolderLabel}
        outputNodes={outputNodes}
        runStrategyLabel={runStrategyLabel}
        selectedRunnableCount={selectedRunnableCount}
        targetOntologyLabel={targetOntologyLabel}
        tool={inspectionTool}
        onBackToOutputs={() => {
          setInspectionTool(null);
          onBackToOutputs();
        }}
        onCollapsedChange={onCollapsedChange}
      />
    );
  }

  if (mode === "deploy") {
    return (
      <Suspense fallback={<div className="loading-state" role="status">{i18n.t("common.loading")}</div>}>
        <PipelineDeployPanel
          activeOutputNode={activeOutputNode}
          buildSettings={buildSettings}
          deployLoading={deployLoading}
          deployPanelSession={deployPanelSession}
          deployStarting={deployStarting}
          deploymentArtifacts={deploymentArtifacts}
          deploymentError={deploymentError}
          deploymentRun={deploymentRun}
          deploymentRunningStage={deploymentRunningStage}
          deploymentScope={deploymentScope}
          deploymentStatus={deploymentStatus}
          i18n={i18n}
          joinIds={joinIds}
          joinNodes={joinNodes}
          unionIds={unionIds}
          unionNodes={unionNodes}
          localOutputs={localOutputs}
          ontologyLinkOutputs={ontologyLinkOutputs}
          timeSeriesSyncOutputs={timeSeriesSyncOutputs}
          geotemporalSeriesSyncOutputs={geotemporalSeriesSyncOutputs}
          outputNodes={outputNodes}
          selectedSyncIds={selectedSyncIds}
          onClose={onBackToOutputs}
          onDeploy={onDeploy}
          onInspectOutput={onInspectOutput}
          onConfigureBuildSettings={onConfigureBuildSettings}
          onSelectedSyncIdsChange={onSelectedSyncIdsChange}
          onViewDeploymentHistory={onViewDeploymentHistory}
        />
      </Suspense>
    );
  }

  if (mode === "linkType") {
    return (
      <PipelineLinkTypeOutputsPanel
        i18n={i18n}
        links={ontologyLinkOutputs}
        outputs={localOutputs}
        onBack={onBackToOutputs}
        onChange={onOntologyLinkOutputsChange}
        onCollapsedChange={onCollapsedChange}
      />
    );
  }

  if (mode === "mediaSet" && activeOutputRecord?.mediaSetOutput) {
    return (
      <PipelineMediaSetOutputPanel
        i18n={i18n}
        output={activeOutputRecord}
        onBack={onBackToOutputs}
        onChange={onMediaSetOutputChange}
        onCollapsedChange={onCollapsedChange}
      />
    );
  }

  if (mode === "virtualTable" && activeOutputRecord?.virtualTableOutput && dataConnection) {
    return (
      <PipelineVirtualTableOutputPanel
        dataConnection={dataConnection}
        i18n={i18n}
        output={activeOutputRecord}
        onBack={onBackToOutputs}
        onChange={onVirtualTableOutputChange}
        onCollapsedChange={onCollapsedChange}
        onSettingsChange={(settings) => onDatasetOutputSettingsChange(activeOutputRecord.id, settings)}
        settings={datasetOutputSettings[activeOutputRecord.id]}
      />
    );
  }

  if (mode === "timeSeriesSync") {
    return (
      <PipelineTimeSeriesSyncOutputsPanel
        definitions={timeSeriesSyncOutputs}
        i18n={i18n}
        outputs={localOutputs}
        preferredSourceOutputId={localOutputs.find((output) => output.id === activeNode?.id || output.sourceNodeId === activeNode?.id)?.id}
        onBack={onBackToOutputs}
        onChange={onTimeSeriesSyncOutputsChange}
        onCollapsedChange={onCollapsedChange}
      />
    );
  }

  if (mode === "geotemporalSeriesSync") {
    return (
      <PipelineGeotemporalSeriesOutputsPanel
        definitions={geotemporalSeriesSyncOutputs}
        i18n={i18n}
        outputs={localOutputs}
        preferredSourceOutputId={localOutputs.find((output) => output.id === activeNode?.id || output.sourceNodeId === activeNode?.id)?.id}
        onBack={onBackToOutputs}
        onChange={onGeotemporalSeriesSyncOutputsChange}
        onCollapsedChange={onCollapsedChange}
      />
    );
  }

  if (mode === "jobGroup" && activeOutputNode) {
    return (
      <PipelineOutputJobGroupPanel
        activeOutputNode={activeOutputNode}
        buildSettings={buildSettings ?? defaultPipelineBuildSettings}
        i18n={i18n}
        outputNodes={outputNodes}
        running={running}
        runStrategyLabel={runStrategyLabel}
        selectedRunnableCount={selectedRunnableCount}
        onApply={onBuildSettingsChange}
        onBackToOutputs={onBackToOutputs}
        onRunPlan={onRunPlan}
      />
    );
  }

  if (mode === "parameters") {
    return (
      <PipelineParametersPanel
        i18n={i18n}
        localTransforms={localTransforms}
        parameters={parameters}
        onBackToOutputs={onBackToOutputs}
        onCollapsedChange={onCollapsedChange}
        onParametersChange={onParametersChange}
      />
    );
  }

  if (mode === "customFunctions") {
    return (
      <PipelineCustomFunctionsPanel
        customFunctions={customFunctions}
        customTransformDraftRequest={customTransformDraftRequest}
        i18n={i18n}
        localTransforms={localTransforms}
        onBackToOutputs={onBackToOutputs}
        onCollapsedChange={onCollapsedChange}
        onCustomFunctionsChange={onCustomFunctionsChange}
        onCustomTransformDraftRequestConsumed={onCustomTransformDraftRequestConsumed}
      />
    );
  }

  if (mode === "outputConfig" && activeOutputNode && isPipelineMaterializedOutputNode(activeOutputNode)) {
    return (
      <PipelineOutputConfigPanel
        projectId={projectId}
        activeOutputNode={activeOutputNode}
        activeOutputPreview={activeOutputPreview}
        activeOutputRecord={activeOutputRecord}
        settings={datasetOutputSettings[activeOutputNode.id]}
        i18n={i18n}
        onApplyEventReplayLifecycle={onApplyEventReplayLifecycle}
        onBackToOutputs={onBackToOutputs}
        onOpenObjectType={() => onOpenObjectType(activeOutputNode)}
        onOpenWorkflowLineage={onOpenWorkflowLineage}
        onOutputNameChange={onOutputNameChange}
        onOntologyOutputChange={onOntologyOutputChange}
        onSettingsChange={(settings) => onDatasetOutputSettingsChange(activeOutputNode.id, settings)}
        onRequestEventReplayApproval={onRequestEventReplayApproval}
        onReviewEventReplayGovernance={onReviewEventReplayGovernance}
      />
    );
  }

  return (
    <aside className="pipeline-outputs-panel">
      <header>
        <Button
          aria-label={i18n.t("pipeline.output.collapse")}
          icon="chevron-right"
          minimal
          onClick={() => onCollapsedChange(true)}
          small
          title={i18n.t("pipeline.output.collapse")}
        />
        <strong>{i18n.t("pipeline.output.title")}</strong>
        <Button
          disabled={pipelineObjectTypeOutputs(localOutputs).length < 2}
          icon="link"
          onClick={onManageLinkOutputs}
          small
        >{i18n.t("pipeline.linkOutput.manage")}</Button>
        <Button disabled={!localOutputs.length} icon="timeline-line-chart" onClick={onManageTimeSeriesSyncOutputs} small>
          {i18n.t("pipeline.timeSeriesSync.manage")}
        </Button>
        <Button disabled={!localOutputs.length || outputCapabilities?.geotemporalSeriesSync.enabled !== true} icon="globe-network" onClick={onManageGeotemporalSeriesSyncOutputs} small title={outputCapabilities?.geotemporalSeriesSync.enabled === true ? undefined : i18n.t("pipeline.outputType.unavailable")}>
          {i18n.t("pipeline.geotemporal.manage")}
        </Button>
        <Button disabled={!canAddOutput} icon="add" onClick={() => onToolAction("addOutput")} small>{i18n.t("pipeline.output.add")}</Button>
      </header>

      <div className="pipeline-output-content">
        <div className="pipeline-output-main">
          {outputNodes.length ? (
            <div className="pipeline-output-list">
              {!outputFolderSelected ? (
                <div className="pipeline-output-warning">
                  <Icon icon="error" />
                  <span>{i18n.t("pipeline.output.noOntology")}</span>
                </div>
              ) : null}
              {outputNodes.map((node) => {
                const metric = pipelineOutputListMetric(node);
                const readinessDetail = pipelineOutputReadinessDetail(node, i18n);
                return (
                  <button className={activeNode?.id === node.id ? "active" : ""} key={node.id} title={readinessDetail} type="button" onClick={() => onInspectOutput(node)}>
                    <Icon icon="cube" />
                    <span>
                      <strong>{compactLabel(pipelineOutputDisplayLabel(node), 28)}</strong>
                      <small>{pipelineOutputMetricLabel(metric, i18n, { mappedColumns: true })}</small>
                      <small className={!outputFolderSelected ? "warning" : undefined}>{targetOntologyLabel}</small>
                    </span>
                    <Tag minimal intent={statusIntent(node.status)} title={readinessDetail}>{i18n.status(node.status)}</Tag>
                  </button>
                );
              })}
              {activeNode ? (() => {
                const readinessDetail = pipelineOutputReadinessDetail(activeNode, i18n);
                return readinessDetail ? (
                  <div className="pipeline-output-readiness-warning" role="note">
                    <Icon icon="warning-sign" />
                    <span>
                      <strong>{i18n.t("pipeline.output.partialReadiness.title")}</strong>
                      <small>{readinessDetail}</small>
                    </span>
                  </div>
                ) : null;
              })() : null}
            </div>
          ) : (
            <div className="pipeline-output-empty">
              <Icon icon="flow-linear" />
              <strong>{i18n.t("pipeline.output.title")}</strong>
              <p>{i18n.t("pipeline.output.emptyDescription")}</p>
              <Button disabled={!canAddOutput} icon="add" intent="primary" onClick={() => onToolAction("addPipelineOutput")} small>{i18n.t("pipeline.output.addPipelineOutput")}</Button>
            </div>
          )}
        </div>
        <div className="pipeline-output-mini-graph">
          <header>
            <strong>{i18n.t("pipeline.output.miniGraph")}</strong>
            <Icon icon="chevron-down" />
          </header>
          <div aria-hidden>
            <span className="source"><Icon icon="document" /></span>
            <span className="transform active"><Icon icon="flow-linear" /></span>
            <span className="table"><Icon icon="panel-table" /></span>
            <span className="transform"><Icon icon="flow-linear" /></span>
            <span className="table"><Icon icon="panel-table" /></span>
            <span className="transform"><Icon icon="flow-linear" /></span>
          </div>
        </div>
      </div>
      <PipelineSyncOperationalDetails activeNode={activeNode} dataConnection={dataConnection} i18n={i18n} />

      <footer>
        <h3>{i18n.t("pipeline.output.settings")}</h3>
        <dl>
          <dt>{i18n.t("pipeline.output.targetOntology")}</dt>
          <dd>{targetOntologyLabel}</dd>
          <dt>{i18n.t("pipeline.output.folder")}</dt>
          <dd>{outputFolderLabel}</dd>
          {hasSyncContracts ? (
            <>
              <dt>{i18n.t("pipeline.output.selectedSyncs")}</dt>
              <dd>{selectedRunnableCount ? i18n.number(selectedRunnableCount) : i18n.t("pipeline.output.auto")}</dd>
              <dt>{i18n.t("pipeline.output.runStrategy")}</dt>
              <dd>{runStrategyLabel}</dd>
            </>
          ) : (
            <>
              <dt>{i18n.t("pipeline.output.syncContracts")}</dt>
              <dd>{i18n.t("pipeline.output.noSyncContracts")}</dd>
            </>
          )}
        </dl>
        {hasSyncContracts ? (
          <Button disabled={!selectedRunnableCount} fill loading={running} onClick={onRunPlan} small>
            {i18n.t("pipeline.output.runSelectedSyncs")}
          </Button>
        ) : null}
      </footer>
    </aside>
  );
}

function PipelineOutputInspectionPanel({
  graphNodes,
  i18n,
  joinIds,
  outputFolderLabel,
  outputNodes,
  runStrategyLabel,
  selectedRunnableCount,
  targetOntologyLabel,
  tool,
  onBackToOutputs,
  onCollapsedChange
}: {
  graphNodes: PipelineNode[];
  i18n: I18nApi;
  joinIds: string[];
  outputFolderLabel: string;
  outputNodes: PipelineNode[];
  runStrategyLabel: string;
  selectedRunnableCount: number;
  targetOntologyLabel: string;
  tool: PipelineOutputRailTool;
  onBackToOutputs: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const readyOutputs = outputNodes.filter((node) => node.status === "ready").length;
  const syncContractCount = pipelineOutputSyncContractCount(outputNodes);
  const transformCount = graphNodes.filter((node) => Boolean(node.localTransform?.steps.length)).length;
  const outputPreviewItems = outputNodes.slice(0, 6);

  return (
    <aside className="pipeline-outputs-panel pipeline-output-inspection-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <Icon icon={tool.icon as never} />
        <strong>{tool.label}</strong>
        <Button
          aria-label={i18n.t("pipeline.output.collapse")}
          icon="chevron-right"
          minimal
          onClick={() => onCollapsedChange(true)}
          small
          title={i18n.t("pipeline.output.collapse")}
        />
      </header>

      <div className="pipeline-output-inspection">
        <section className="pipeline-output-inspection-summary">
          <strong>{i18n.t("pipeline.action.inspectOutput")}</strong>
          <p>{i18n.t("pipeline.output.inspection.description", { tool: tool.label })}</p>
        </section>

        <dl className="pipeline-output-inspection-metrics">
          <div>
            <dt>{i18n.t("pipeline.output.inspection.outputs")}</dt>
            <dd>{i18n.number(outputNodes.length)}</dd>
          </div>
          <div>
            <dt>{i18n.t("pipeline.output.inspection.readyOutputs")}</dt>
            <dd>{i18n.number(readyOutputs)}</dd>
          </div>
          <div>
            <dt>{i18n.t("pipeline.output.inspection.syncContracts")}</dt>
            <dd>{i18n.number(syncContractCount)}</dd>
          </div>
          <div>
            <dt>{i18n.t("pipeline.output.inspection.transforms")}</dt>
            <dd>{i18n.number(transformCount)}</dd>
          </div>
          <div>
            <dt>{i18n.t("pipeline.output.inspection.joins")}</dt>
            <dd>{i18n.number(joinIds.length)}</dd>
          </div>
        </dl>

        <section className="pipeline-output-inspection-settings">
          <h3>{i18n.t("pipeline.output.inspection.currentSettings")}</h3>
          <dl>
            <dt>{i18n.t("pipeline.output.targetOntology")}</dt>
            <dd>{targetOntologyLabel}</dd>
            <dt>{i18n.t("pipeline.output.folder")}</dt>
            <dd>{outputFolderLabel}</dd>
            <dt>{i18n.t("pipeline.output.selectedSyncs")}</dt>
            <dd>{selectedRunnableCount ? i18n.number(selectedRunnableCount) : i18n.t("pipeline.output.auto")}</dd>
            <dt>{i18n.t("pipeline.output.runStrategy")}</dt>
            <dd>{runStrategyLabel}</dd>
          </dl>
        </section>

        <section className="pipeline-output-inspection-list">
          <h3>{i18n.t("pipeline.output.inspection.outputPreview")}</h3>
          {outputPreviewItems.length ? (
            <div className="pipeline-output-list">
              {outputPreviewItems.map((node) => {
                const metric = pipelineOutputListMetric(node);
                return (
                  <button key={node.id} type="button">
                    <Icon icon="cube" />
                    <span>
                      <strong>{compactLabel(pipelineOutputDisplayLabel(node), 32)}</strong>
                      <small>{pipelineOutputMetricLabel(metric, i18n)}</small>
                    </span>
                    <Tag minimal intent={statusIntent(node.status)}>{i18n.status(node.status)}</Tag>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="pipeline-output-empty">
              <Icon icon="flow-linear" />
              <strong>{i18n.t("pipeline.output.title")}</strong>
              <p>{i18n.t("pipeline.output.emptyDescription")}</p>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import type {
  PipelineBuildSettings,
  PipelineDeploymentArtifact,
  PipelineDeploymentScope,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineJobGroupDefinition,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineOntologyOutputDefinition,
  PipelineTimeSeriesSyncOutputDefinition
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDeploymentScopeFromSelection,
  pipelineDeployOutputSelection,
  pipelineDeployOutputSelectionIds
} from "../workspace/pipelineDeploySelectionModel";
import { compactLabel, pipelineOutputSyncIds } from "../graph/pipelineGraphUtils";
import type { PipelineDeployPanelEntryTab, PipelineDeployPanelSession, PipelineLocalDeploymentStatus, PipelineNode } from "../core/pipelineTypes";
import { defaultPipelineBuildSettings } from "../workspace/pipelineBuildSettingsModel";
import { PipelineDeployExpectationsReport } from "./PipelineDeployExpectationsReport";
import { pipelineDeployExpectationFailure } from "./pipelineDeployExpectationsReportModel";
import { PipelineDeployWriteReport } from "./PipelineDeployWriteReport";
import { pipelineObjectTypeOutputIssues } from "../outputs/pipelineObjectTypeOutputModel";
import { pipelineLinkTypeOutputIssues } from "../outputs/pipelineLinkTypeOutputModel";
import { pipelineTimeSeriesSyncOutputIssues } from "../outputs/pipelineTimeSeriesSyncOutputModel";
import { pipelineGeotemporalSeriesOutputIssues } from "../outputs/pipelineGeotemporalSeriesOutputModel";
import { pipelineInvalidSelectedMediaSetOutputs } from "../outputs/pipelineMediaSetOutputModel";
import { pipelineInvalidSelectedVirtualTableOutputs } from "../outputs/pipelineVirtualTableOutputModel";
import {
  formatPipelineDeploymentDuration,
  formatPipelineDeploymentRecordedDuration,
  formatPipelineDeploymentTimestamp,
  pipelineDeployScopeSummary,
  pipelineDeploymentScopeSummary
} from "./pipelineDeploymentPresentation";
import "./styles/PipelineDeployPanel.css";

type PipelineDeployPanelTab = PipelineDeployPanelEntryTab | "changes" | "errors";
const DEPLOY_PANEL_DEFAULT_WIDTH = 440;
const DEPLOY_PANEL_MIN_WIDTH = 360;
const DEPLOY_PANEL_MAX_WIDTH = 520;
const DEPLOY_PANEL_CANVAS_RESERVE = 420;
const DEPLOY_PANEL_WIDTH_STORAGE_KEY = "foundry.pipeline.deploy-panel-width";

export function clampPipelineDeployPanelWidth(width: number, viewportWidth: number): number {
  const viewportMaximum = Math.max(DEPLOY_PANEL_MIN_WIDTH, viewportWidth - DEPLOY_PANEL_CANVAS_RESERVE);
  return Math.round(Math.min(DEPLOY_PANEL_MAX_WIDTH, viewportMaximum, Math.max(DEPLOY_PANEL_MIN_WIDTH, width)));
}

function storedPipelineDeployPanelWidth(): number {
  if (typeof window === "undefined") return DEPLOY_PANEL_DEFAULT_WIDTH;
  const storedValue = window.localStorage.getItem(DEPLOY_PANEL_WIDTH_STORAGE_KEY);
  const stored = storedValue === null ? Number.NaN : Number(storedValue);
  return clampPipelineDeployPanelWidth(
    Number.isFinite(stored) ? stored : DEPLOY_PANEL_DEFAULT_WIDTH,
    window.innerWidth
  );
}
export type PipelineDeployPlanItem = {
  id: string;
  kind: "output" | "join" | "union";
  label: string;
};

export type PipelineDeployOutputGroup = {
  definition: PipelineJobGroupDefinition;
  outputNodes: PipelineNode[];
};

export function pipelineDeployOutputGroups(
  outputNodes: PipelineNode[],
  buildSettings: PipelineBuildSettings | undefined
): {
  groups: PipelineDeployOutputGroup[];
  singleOutputNodes: PipelineNode[];
} {
  const outputById = new Map(outputNodes.map((node) => [node.id, node]));
  const groupedOutputIds = new Set<string>();
  const groups = (buildSettings?.jobGroups ?? []).flatMap((definition) => {
    const groupOutputNodes = definition.outputIds.flatMap((outputId) => {
      const node = outputById.get(outputId);
      if (!node || groupedOutputIds.has(outputId)) return [];
      groupedOutputIds.add(outputId);
      return [node];
    });
    return groupOutputNodes.length ? [{ definition, outputNodes: groupOutputNodes }] : [];
  });
  return {
    groups,
    singleOutputNodes: outputNodes.filter((node) => !groupedOutputIds.has(node.id))
  };
}

export function pipelineDeployRunningOutputCount(
  scope: PipelineDeploymentScope | undefined,
  fallbackOutputCount: number
): number {
  return scope
    ? scope.outputCount + (scope.unionCount ?? scope.unionIds?.length ?? 0)
    : fallbackOutputCount;
}

export function pipelineDeployDefaultSingleOutputSyncIds(
  activeOutputNode: PipelineNode | null,
  outputNodes: PipelineNode[]
): string[] {
  return activeOutputNode
    ? pipelineDeployOutputSelectionIds(activeOutputNode)
    : pipelineDeployOutputSelectionIds(outputNodes[0] ?? null);
}

export function pipelineDeployNextSelectedSyncIdsForOutputToggle({
  defaultSingleOutputSyncIds,
  node,
  selectedSyncIds
}: {
  defaultSingleOutputSyncIds: string[];
  node: PipelineNode;
  selectedSyncIds: string[];
}): string[] {
  const nodeSyncIds = pipelineDeployOutputSelectionIds(node);
  if (!nodeSyncIds.length) return selectedSyncIds;
  const selectedSyncSet = new Set(selectedSyncIds);
  const selected = nodeSyncIds.some((syncId) => selectedSyncSet.has(syncId));
  if (selected) {
    const next = selectedSyncIds.filter((syncId) => !nodeSyncIds.includes(syncId));
    return next.length ? next : defaultSingleOutputSyncIds;
  }
  return [...selectedSyncIds, ...nodeSyncIds.filter((syncId) => !selectedSyncSet.has(syncId))];
}

export function pipelineDeploySelectedOutputNodes(
  outputNodes: PipelineNode[],
  selectedSyncIds: string[]
): PipelineNode[] {
  const selection = pipelineDeployOutputSelection(outputNodes, selectedSyncIds);
  const selectedOutputIdSet = new Set(selection.selectedOutputIds);
  return outputNodes.filter((node) => selectedOutputIdSet.has(node.id));
}

export function pipelineDeployReportOutputNodes(
  outputNodes: PipelineNode[],
  selectedSyncIds: string[],
  scope?: PipelineDeploymentScope
): PipelineNode[] {
  if (scope?.mode === "selectedOutputs" && scope.outputIds.length) {
    const scopedOutputIds = new Set(scope.outputIds);
    return outputNodes.filter((node) => scopedOutputIds.has(node.id));
  }
  return pipelineDeploySelectedOutputNodes(outputNodes, selectedSyncIds);
}

export function pipelineDeployJoinPlanItems(
  joinNodes: PipelineNode[],
  joinIds: string[]
): PipelineDeployPlanItem[] {
  const joinById = new Map(joinNodes.map((node) => [node.id, node]));
  return joinIds.map((joinId) => {
    const node = joinById.get(joinId);
    return {
      id: joinId,
      kind: "join",
      label: node?.label ?? joinId
    };
  });
}

export function pipelineDeployUnionPlanItems(
  unionNodes: PipelineNode[],
  unionIds: string[]
): PipelineDeployPlanItem[] {
  const unionById = new Map(unionNodes.map((node) => [node.id, node]));
  return unionIds.map((unionId) => {
    const node = unionById.get(unionId);
    return {
      id: unionId,
      kind: "union",
      label: node?.label ?? unionId
    };
  });
}

export function pipelineDeployReportPlanItems({
  joinNodes,
  unionNodes = [],
  outputNodes,
  scope,
  selectedSyncIds
}: {
  joinNodes: PipelineNode[];
  unionNodes?: PipelineNode[];
  outputNodes: PipelineNode[];
  scope?: PipelineDeploymentScope;
  selectedSyncIds: string[];
}): PipelineDeployPlanItem[] {
  const outputItems = pipelineDeployReportOutputNodes(outputNodes, selectedSyncIds, scope).map((node): PipelineDeployPlanItem => ({
    id: node.id,
    kind: "output",
    label: node.label
  }));
  const joinIds = scope?.joinIds ?? joinNodes.map((node) => node.id);
  const unionIds = scope?.unionIds ?? unionNodes.map((node) => node.id);
  return [
    ...outputItems,
    ...pipelineDeployJoinPlanItems(joinNodes, joinIds),
    ...pipelineDeployUnionPlanItems(unionNodes, unionIds)
  ];
}

export function pipelineDeployInvalidObjectOutputNodes(
  outputNodes: PipelineNode[],
  selectedOutputIds: ReadonlySet<string>
): PipelineNode[] {
  return outputNodes.filter((node) => {
    if (!selectedOutputIds.has(node.id)) return false;
    const definition = (node.payload as { ontologyOutput?: PipelineOntologyOutputDefinition }).ontologyOutput;
    return Boolean(definition && pipelineObjectTypeOutputIssues(definition, node.localPreview?.columns ?? []).length);
  });
}

export function pipelineDeployInvalidLinkOutputs(
  definitions: PipelineOntologyLinkOutputDefinition[],
  outputs: PipelineLocalOutputRecord[],
  selectedOutputIds: ReadonlySet<string>
): PipelineOntologyLinkOutputDefinition[] {
  const selected = definitions.filter((definition) =>
    selectedOutputIds.has(definition.fromOutputId) && selectedOutputIds.has(definition.toOutputId)
    && (definition.joinMethod !== "dataset" || selectedOutputIds.has(definition.backingOutputId))
  );
  const counts = new Map<string, number>();
  selected.forEach((definition) => counts.set(definition.id.trim(), (counts.get(definition.id.trim()) ?? 0) + 1));
  return selected.filter((definition) =>
    (counts.get(definition.id.trim()) ?? 0) > 1
    || pipelineLinkTypeOutputIssues(definition, outputs).length > 0
  );
}

export function pipelineDeployInvalidTimeSeriesSyncOutputs(
  definitions: PipelineTimeSeriesSyncOutputDefinition[],
  outputs: PipelineLocalOutputRecord[],
  selectedOutputIds: ReadonlySet<string>
): PipelineTimeSeriesSyncOutputDefinition[] {
  const selected = definitions.filter((definition) => selectedOutputIds.has(definition.sourceOutputId));
  const counts = new Map<string, number>();
  selected.forEach((definition) => counts.set(definition.syncId.trim(), (counts.get(definition.syncId.trim()) ?? 0) + 1));
  return selected.filter((definition) =>
    (counts.get(definition.syncId.trim()) ?? 0) > 1
    || pipelineTimeSeriesSyncOutputIssues(definition, outputs).length > 0
  );
}

export function pipelineDeployInvalidGeotemporalSeriesSyncOutputs(
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  outputs: PipelineLocalOutputRecord[],
  selectedOutputIds: ReadonlySet<string>
): PipelineGeotemporalSeriesSyncOutputDefinition[] {
  const selected = definitions.filter((definition) => selectedOutputIds.has(definition.sourceOutputId));
  const counts = new Map<string, number>();
  selected.forEach((definition) => counts.set(definition.syncId.trim(), (counts.get(definition.syncId.trim()) ?? 0) + 1));
  return selected.filter((definition) =>
    (counts.get(definition.syncId.trim()) ?? 0) > 1
    || pipelineGeotemporalSeriesOutputIssues(definition, outputs).length > 0
  );
}

export type PipelineDeployPanelProps = {
  activeOutputNode: PipelineNode | null;
  buildSettings?: PipelineBuildSettings;
  deployLoading: boolean;
  deployPanelSession: PipelineDeployPanelSession;
  deployStarting: boolean;
  deploymentArtifacts?: PipelineDeploymentArtifact[];
  deploymentError?: string | null;
  deploymentRun: {
    completedAt: string | null;
    elapsedMs: number;
    executionId?: string | null;
    startedAt: string | null;
  };
  deploymentRunningStage: "initializing" | "building";
  deploymentScope?: PipelineDeploymentScope;
  deploymentStatus: PipelineLocalDeploymentStatus;
  i18n: I18nApi;
  joinIds: string[];
  joinNodes: PipelineNode[];
  unionIds?: string[];
  unionNodes?: PipelineNode[];
  localOutputs?: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  outputNodes: PipelineNode[];
  selectedSyncIds: string[];
  onClose: () => void;
  onConfigureBuildSettings?: () => void;
  onDeploy: (scope?: PipelineDeploymentScope) => void;
  onInspectOutput?: (node: PipelineNode) => void;
  onSelectedSyncIdsChange: (syncIds: string[]) => void;
  onViewDeploymentHistory: () => void;
};

export function PipelineDeployPanel({
  activeOutputNode,
  buildSettings = defaultPipelineBuildSettings,
  deployLoading,
  deployPanelSession,
  deployStarting,
  deploymentArtifacts = [],
  deploymentError,
  deploymentRun,
  deploymentRunningStage,
  deploymentScope,
  deploymentStatus,
  i18n,
  joinIds,
  joinNodes,
  unionIds = [],
  unionNodes = [],
  localOutputs = [],
  ontologyLinkOutputs = [],
  timeSeriesSyncOutputs = [],
  geotemporalSeriesSyncOutputs = [],
  outputNodes,
  selectedSyncIds,
  onClose,
  onConfigureBuildSettings,
  onDeploy,
  onInspectOutput,
  onSelectedSyncIdsChange,
  onViewDeploymentHistory
}: PipelineDeployPanelProps) {
  const [activeTab, setActiveTab] = useState<PipelineDeployPanelTab>(deploymentError ? "errors" : deployPanelSession.initialTab);
  const [panelWidth, setPanelWidth] = useState(storedPipelineDeployPanelWidth);
  const resizeState = useRef<{ startX: number; startWidth: number } | null>(null);
  useEffect(() => {
    setActiveTab(deployPanelSession.initialTab);
  }, [deployPanelSession]);
  useEffect(() => {
    if (deploymentError) setActiveTab("errors");
  }, [deploymentError, deployPanelSession]);
  const expectationFailure = pipelineDeployExpectationFailure(deploymentError);
  const failedOutput = expectationFailure
    ? outputNodes.find((node) => node.id === expectationFailure.outputLabel)
    : undefined;
  const deploymentRunning = deploymentStatus === "running";
  const deploymentSucceeded = deploymentStatus === "succeeded";
  const deploymentDirty = deploymentStatus === "dirty";
  const outputCount = outputNodes.length;
  const hasDeployableNodes = outputCount > 0 || unionNodes.length > 0;
  const hasPreviousDeployment = hasDeployableNodes && (deploymentSucceeded || deploymentDirty) && Boolean(deploymentRun.completedAt || deploymentScope);
  const lastDeploymentLabel = formatPipelineDeploymentTimestamp(deploymentRun.completedAt, i18n);
  const runningStartLabel = formatPipelineDeploymentTimestamp(deploymentRun.startedAt, i18n);
  const runningDurationLabel = formatPipelineDeploymentDuration(deploymentRun.elapsedMs, i18n);
  const recordedDurationLabel = formatPipelineDeploymentRecordedDuration(
    deploymentRun.elapsedMs,
    Boolean(deploymentRun.startedAt),
    i18n
  );
  const deployOutputNodes = activeOutputNode
    ? [
        ...outputNodes.filter((node) => node.id === activeOutputNode.id),
        ...outputNodes.filter((node) => node.id !== activeOutputNode.id)
      ]
    : outputNodes;
  const outputSelection = pipelineDeployOutputSelection(outputNodes, selectedSyncIds);
  const deploymentScopeRequest = pipelineDeploymentScopeFromSelection(outputNodes, selectedSyncIds, joinIds, unionIds);
  const runningOutputCount = pipelineDeployRunningOutputCount(deploymentScopeRequest, outputCount + unionNodes.length);
  const selectedDeployPlanItems = pipelineDeployReportPlanItems({
    joinNodes,
    unionNodes,
    outputNodes,
    scope: deploymentScopeRequest,
    selectedSyncIds
  });
  const selectedOutputIdSet = new Set(outputSelection.selectedOutputIds);
  const invalidObjectOutputNodes = pipelineDeployInvalidObjectOutputNodes(outputNodes, selectedOutputIdSet);
  const invalidLinkOutputs = pipelineDeployInvalidLinkOutputs(ontologyLinkOutputs, localOutputs, selectedOutputIdSet);
  const invalidTimeSeriesSyncOutputs = pipelineDeployInvalidTimeSeriesSyncOutputs(timeSeriesSyncOutputs, localOutputs, selectedOutputIdSet);
  const invalidGeotemporalSeriesSyncOutputs = pipelineDeployInvalidGeotemporalSeriesSyncOutputs(geotemporalSeriesSyncOutputs, localOutputs, selectedOutputIdSet);
  const invalidMediaSetOutputs = pipelineInvalidSelectedMediaSetOutputs(localOutputs, selectedOutputIdSet);
  const invalidVirtualTableOutputs = pipelineInvalidSelectedVirtualTableOutputs(localOutputs, selectedOutputIdSet);
  const deployOutputGroups = pipelineDeployOutputGroups(deployOutputNodes, buildSettings);
  const defaultSingleOutputSyncIds = pipelineDeployDefaultSingleOutputSyncIds(activeOutputNode, outputNodes);
  const buildScopeLabel = pipelineDeployScopeSummary({
    i18n,
    outputCount,
    selectedOutputCount: outputSelection.selectedOutputCount,
    singleJobsSelected: outputSelection.singleJobsSelected
  });
  function setAllOutputsSelected() {
    onSelectedSyncIdsChange([]);
  }

  function setSingleJobsSelected() {
    onSelectedSyncIdsChange(selectedSyncIds.length ? selectedSyncIds : defaultSingleOutputSyncIds);
  }

  function toggleOutputSelection(node: PipelineNode) {
    onSelectedSyncIdsChange(pipelineDeployNextSelectedSyncIdsForOutputToggle({
      defaultSingleOutputSyncIds,
      node,
      selectedSyncIds
    }));
  }

  function renderOutputSelection(node: PipelineNode) {
    return (
      <label className="nested deep" key={node.id}>
        <input checked={selectedOutputIdSet.has(node.id)} disabled={deployStarting} onChange={() => toggleOutputSelection(node)} type="checkbox" />
        {deploymentSucceeded ? <Icon className="pipeline-deploy-built-icon" icon="tick-circle" /> : <span className="radio" />}
        <Icon icon="panel-table" />
        {node.label}
      </label>
    );
  }

  function deployTabId(tab: PipelineDeployPanelTab): string {
    return `pipeline-deploy-tab-${tab}`;
  }

  function deployPanelId(tab: PipelineDeployPanelTab): string {
    return `pipeline-deploy-panel-${tab}`;
  }

  function setAndStorePanelWidth(nextWidth: number) {
    const width = clampPipelineDeployPanelWidth(nextWidth, window.innerWidth);
    setPanelWidth(width);
    window.localStorage.setItem(DEPLOY_PANEL_WIDTH_STORAGE_KEY, String(width));
  }

  function startPanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    resizeState.current = { startX: event.clientX, startWidth: panelWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resizePanel(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizeState.current) return;
    setPanelWidth(clampPipelineDeployPanelWidth(
      resizeState.current.startWidth + resizeState.current.startX - event.clientX,
      window.innerWidth
    ));
  }

  function finishPanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizeState.current) return;
    resizeState.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    window.localStorage.setItem(DEPLOY_PANEL_WIDTH_STORAGE_KEY, String(panelWidth));
  }

  const resizeHandle = (
    <div
      aria-label={i18n.t("pipeline.deployPanel.resize")}
      aria-orientation="vertical"
      className="pipeline-deploy-resize-handle"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          setAndStorePanelWidth(panelWidth + 20);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          setAndStorePanelWidth(panelWidth - 20);
        }
      }}
      onPointerDown={startPanelResize}
      onPointerMove={resizePanel}
      onPointerUp={finishPanelResize}
      role="separator"
      tabIndex={0}
    />
  );

  function renderDeployTab(tab: PipelineDeployPanelTab, label: string) {
    const selected = activeTab === tab;
    return (
      <button
        aria-controls={deployPanelId(tab)}
        aria-selected={selected}
        className={selected ? "active" : ""}
        id={deployTabId(tab)}
        role="tab"
        type="button"
        onClick={() => setActiveTab(tab)}
      >
        {label}
      </button>
    );
  }

  function renderBuildReport(scope: PipelineDeploymentScope | undefined) {
    const reportPlanItems = pipelineDeployReportPlanItems({
      joinNodes,
      unionNodes,
      outputNodes,
      scope,
      selectedSyncIds
    });
    return (
      <section className="pipeline-deploy-section">
        <strong>{i18n.t("pipeline.deployPanel.buildReport")}</strong>
        <div className="pipeline-deploy-run-grid">
          <span>{i18n.t("pipeline.deployPanel.lastDeployment")}</span>
          <strong>{hasPreviousDeployment ? lastDeploymentLabel : i18n.t("pipeline.deployPanel.none")}</strong>
          <span>{i18n.t("pipeline.deployPanel.startTime")}</span>
          <strong>{runningStartLabel}</strong>
          <span>{i18n.t("pipeline.deployPanel.duration")}</span>
          <strong>{recordedDurationLabel}</strong>
          {deploymentRun.executionId ? (
            <>
              <span>{i18n.t("pipeline.deployPanel.executionId")}</span>
              <strong>{deploymentRun.executionId}</strong>
            </>
          ) : null}
          <span>{i18n.t("pipeline.deployPanel.lastDeploymentScope")}</span>
          <strong>{pipelineDeploymentScopeSummary(scope, i18n)}</strong>
        </div>
        <div className="pipeline-deploy-output-tree">
          {reportPlanItems.map((item) => renderPlanItem(item))}
        </div>
        <PipelineDeployExpectationsReport
          artifacts={deploymentArtifacts}
          deploymentError={deploymentError}
          i18n={i18n}
        />
        <PipelineDeployWriteReport artifacts={deploymentArtifacts} i18n={i18n} />
      </section>
    );
  }

  function renderPlanItem(item: PipelineDeployPlanItem) {
    const itemType = item.kind === "join"
      ? i18n.t("pipeline.deployPanel.planItem.join")
      : item.kind === "union"
        ? i18n.t("pipeline.action.union")
        : i18n.t("pipeline.deployPanel.planItem.output");
    return (
      <span className="nested deep pipeline-deploy-plan-item" key={item.id}>
        <Icon icon={item.kind === "output" ? "panel-table" : "git-merge"} />
        <span className="pipeline-deploy-plan-item-text">
          <strong>{item.label}</strong>
          <small>{itemType}</small>
        </span>
      </span>
    );
  }

  if (deploymentRunning) {
    const buildingOutputs = deploymentRunningStage === "building";
    return (
      <aside className="pipeline-outputs-panel deploy-panel running" aria-live="polite" role="status" style={{ "--pipeline-deploy-width": `${panelWidth}px` } as CSSProperties}>
        {resizeHandle}
        <header className="pipeline-deploy-panel-heading">
          <Icon icon="refresh" />
          <strong>
            {buildingOutputs
              ? i18n.t("pipeline.deployPanel.runningTaskOf", { total: i18n.number(runningOutputCount) })
              : i18n.t("pipeline.deployPanel.initializing")}
          </strong>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
        </header>
        <div className="pipeline-deploy-content">
          <div className="pipeline-deploy-run-grid">
            <span>{i18n.t("pipeline.deployPanel.startTime")}</span>
            <strong>{runningStartLabel}</strong>
            <span>{i18n.t("pipeline.deployPanel.duration")}</span>
            <strong>{runningDurationLabel}</strong>
          </div>
          {activeTab === "buildReport" ? renderBuildReport(deploymentScopeRequest) : (
            <section className="pipeline-deploy-section">
              <strong>{i18n.t("pipeline.deployPanel.deploymentTasks")}</strong>
              <ul className="pipeline-deploy-task-list">
                <li><Icon icon="tick" /> {i18n.t("pipeline.deployPanel.deployedLogic", { count: i18n.number(runningOutputCount) })}</li>
                {buildingOutputs ? (
                  <li>
                    <Icon icon="tick" />
                    {i18n.t("pipeline.deployPanel.buildingOutputs", { built: i18n.number(runningOutputCount), total: i18n.number(runningOutputCount) })}
                    <Button minimal onClick={() => setActiveTab("buildReport")} small>
                      {i18n.t("pipeline.deployPanel.buildReport")}
                    </Button>
                  </li>
                ) : null}
              </ul>
            </section>
          )}
          <Button disabled fill small>{i18n.t("pipeline.deployPanel.cancelDeployment")}</Button>
          <Button fill intent="primary" onClick={onViewDeploymentHistory} small>{i18n.t("pipeline.deployPanel.viewDeploymentHistory")}</Button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="pipeline-outputs-panel deploy-panel" style={{ "--pipeline-deploy-width": `${panelWidth}px` } as CSSProperties}>
      {resizeHandle}
      <header className="pipeline-deploy-panel-heading">
        <strong>{i18n.t("pipeline.deployPanel.title")}</strong>
        <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
      </header>
      <div className="pipeline-deploy-content">
        <p>{i18n.t("pipeline.deployPanel.description")}</p>
        <div className="pipeline-deploy-row">
          <span>{i18n.t("pipeline.deployPanel.lastDeployment")}</span>
          {hasPreviousDeployment ? (
            <span className="pipeline-deploy-success-stamp">
              <Tag intent="success" minimal>{i18n.t("pipeline.deployPanel.succeeded")}</Tag>
              {lastDeploymentLabel}
            </span>
          ) : (
            <Tag minimal>{i18n.t("pipeline.deployPanel.none")}</Tag>
          )}
        </div>
        {hasPreviousDeployment ? (
          <div className="pipeline-deploy-row">
            <span>{i18n.t("pipeline.deployPanel.lastDeploymentScope")}</span>
            <Tag minimal>{pipelineDeploymentScopeSummary(deploymentScope, i18n)}</Tag>
          </div>
        ) : null}
        {deployLoading ? (
          <div className="pipeline-deploy-loading">
            <Spinner size={44} />
          </div>
        ) : (
          <>
            <nav className="pipeline-deploy-tabs" aria-label={i18n.t("pipeline.deployPanel.title")} role="tablist">
              {renderDeployTab("settings", i18n.t("pipeline.deployPanel.settings"))}
              {renderDeployTab("changes", i18n.t("pipeline.deployPanel.viewChanges"))}
              {renderDeployTab("buildReport", i18n.t("pipeline.deployPanel.buildReport"))}
              {renderDeployTab("errors", i18n.t("pipeline.deployPanel.errors", {
                count: i18n.number(deploymentError ? 1 : 0)
              }))}
            </nav>
            {activeTab === "settings" ? (
              <div
                className="pipeline-deploy-tab-panel"
                id={deployPanelId("settings")}
                role="tabpanel"
                aria-labelledby={deployTabId("settings")}
              >
                {invalidObjectOutputNodes.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span>
                      <strong>{i18n.t("pipeline.objectOutput.deployBlocked")}</strong>
                      <small>{invalidObjectOutputNodes.map((node) => node.label).join(", ")}</small>
                    </span>
                  </div>
                ) : null}
                {invalidLinkOutputs.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span>
                      <strong>{i18n.t("pipeline.linkOutput.deployBlocked")}</strong>
                      <small>{invalidLinkOutputs.map((link) => link.label || link.id || i18n.t("pipeline.linkOutput.untitled")).join(", ")}</small>
                    </span>
                  </div>
                ) : null}
                {invalidTimeSeriesSyncOutputs.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span>
                      <strong>{i18n.t("pipeline.timeSeriesSync.deployBlocked")}</strong>
                      <small>{invalidTimeSeriesSyncOutputs.map((sync) => sync.title || sync.syncId || i18n.t("pipeline.timeSeriesSync.untitled")).join(", ")}</small>
                    </span>
                  </div>
                ) : null}
                {invalidMediaSetOutputs.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span><strong>{i18n.t("pipeline.mediaSet.deployBlocked")}</strong><small>{invalidMediaSetOutputs.map((output) => output.targetName).join(", ")}</small></span>
                  </div>
                ) : null}
                {invalidVirtualTableOutputs.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span><strong>{i18n.t("pipeline.virtualTable.deployBlocked")}</strong><small>{invalidVirtualTableOutputs.map((output) => output.targetName).join(", ")}</small></span>
                  </div>
                ) : null}
                {invalidGeotemporalSeriesSyncOutputs.length ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span>
                      <strong>{i18n.t("pipeline.geotemporal.deployBlocked")}</strong>
                      <small>{invalidGeotemporalSeriesSyncOutputs.map((sync) => sync.title || sync.syncId || i18n.t("pipeline.geotemporal.untitled")).join(", ")}</small>
                    </span>
                  </div>
                ) : null}
                <section className="pipeline-deploy-section">
                  <header>
                    <strong>{i18n.t("pipeline.deployPanel.computeProfile")}</strong>
                    <Button disabled={!onConfigureBuildSettings || deployStarting} onClick={onConfigureBuildSettings} small>
                      {i18n.t("pipeline.deployPanel.configure")}
                    </Button>
                  </header>
                  <div className="pipeline-compute-profile">
                    <span>{i18n.t("pipeline.deployPanel.defaultProfile")}</span>
                    <Tag minimal>{i18n.t(`pipeline.buildSettings.profile.${buildSettings.computeProfile}`)}</Tag>
                  </div>
                </section>
                <section className="pipeline-deploy-section">
                  <strong>{i18n.t("pipeline.deployPanel.selectOutputs")}</strong>
                  <p>{i18n.t("pipeline.deployPanel.selectOutputsDescription")}</p>
                  <div className="pipeline-deploy-row">
                    <Tag intent={outputSelection.singleJobsSelected ? "primary" : undefined} minimal>{buildScopeLabel}</Tag>
                    {activeOutputNode ? (
                      <span title={activeOutputNode.label}>
                        {i18n.t("pipeline.deployPanel.openedFromOutput", { output: compactLabel(activeOutputNode.label, 34) })}
                      </span>
                    ) : null}
                  </div>
                  {hasDeployableNodes ? (
                    <div className={`pipeline-deploy-output-tree${deployStarting ? " is-disabled" : ""}`}>
                      {outputNodes.length ? (
                        <label>
                          <input checked={outputSelection.allOutputsSelected} disabled={deployStarting} onChange={setAllOutputsSelected} type="checkbox" />
                          {i18n.t("pipeline.deployPanel.all")}
                        </label>
                      ) : null}
                      {deployOutputGroups.groups.map(({ definition, outputNodes: groupOutputNodes }) => (
                        <div className="pipeline-deploy-job-group" key={definition.id}>
                          <div className="pipeline-deploy-job-group-header nested">
                            <Icon icon="folder-close" />
                            <strong>{definition.name}</strong>
                            <Tag minimal>
                              {i18n.t(`pipeline.buildSettings.profile.${definition.computeProfile ?? buildSettings.computeProfile}`)}
                            </Tag>
                          </div>
                          {groupOutputNodes.map(renderOutputSelection)}
                        </div>
                      ))}
                      {deployOutputGroups.singleOutputNodes.length ? (
                        <>
                          <label className="nested">
                            <input checked={outputSelection.singleJobsSelected} disabled={deployStarting} onChange={setSingleJobsSelected} type="checkbox" />
                            {i18n.t("pipeline.deployPanel.singleJobs")}
                          </label>
                          {deployOutputGroups.singleOutputNodes.map(renderOutputSelection)}
                        </>
                      ) : null}
                      {unionNodes.length ? (
                        <div className="pipeline-deploy-job-group">
                          <div className="pipeline-deploy-job-group-header nested">
                            <Icon icon="git-merge" />
                            <strong>{i18n.t("pipeline.action.union")}</strong>
                            <Tag minimal>{i18n.number(unionNodes.length)}</Tag>
                          </div>
                          {unionNodes.map((node) => (
                            <span className="nested deep pipeline-deploy-plan-item" key={node.id}>
                              <Icon icon="git-merge" />
                              <span className="pipeline-deploy-plan-item-text">
                                <strong>{node.label}</strong>
                                <small>{i18n.t("pipeline.action.union")}</small>
                              </span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="pipeline-deploy-empty-state pipeline-deploy-empty-state--neutral" role="status">
                      <Icon icon="panel-table" />
                      <span>
                        <strong>{i18n.t("pipeline.deployPanel.noOutputsTitle")}</strong>
                        <small>{i18n.t("pipeline.deployPanel.noOutputsDescription")}</small>
                      </span>
                    </div>
                  )}
                </section>
              </div>
            ) : null}
            {activeTab === "changes" ? (
              <section
                className="pipeline-deploy-section"
                id={deployPanelId("changes")}
                role="tabpanel"
                aria-labelledby={deployTabId("changes")}
              >
                <strong>{i18n.t("pipeline.deployPanel.viewChanges")}</strong>
                <div className="pipeline-deploy-run-grid">
                  <span>{i18n.t("pipeline.deployPanel.lastDeploymentScope")}</span>
                  <strong>{pipelineDeploymentScopeSummary(deploymentScope, i18n)}</strong>
                  <span>{i18n.t("pipeline.deployPanel.selectOutputs")}</span>
                  <strong>{pipelineDeploymentScopeSummary(deploymentScopeRequest, i18n)}</strong>
                </div>
                <div className="pipeline-deploy-output-tree">
                  {selectedDeployPlanItems.map((item) => renderPlanItem(item))}
                </div>
              </section>
            ) : null}
            {activeTab === "buildReport" ? (
              <div
                className="pipeline-deploy-tab-panel"
                id={deployPanelId("buildReport")}
                role="tabpanel"
                aria-labelledby={deployTabId("buildReport")}
              >
                {renderBuildReport(hasPreviousDeployment ? deploymentScope : deploymentScopeRequest)}
              </div>
            ) : null}
            {activeTab === "errors" ? (
              <section
                className="pipeline-deploy-section"
                id={deployPanelId("errors")}
                role="tabpanel"
                aria-labelledby={deployTabId("errors")}
              >
                <strong>{i18n.t("pipeline.deployPanel.errors", {
                  count: i18n.number(deploymentError ? 1 : 0)
                })}</strong>
                {deploymentError ? (
                  <div className="pipeline-deploy-expectation-failure" role="alert">
                    <Icon icon="error" />
                    <span>
                      <strong>{i18n.t("pipeline.deployPanel.deploymentFailed")}</strong>
                      {failedOutput && expectationFailure ? (
                        <>
                          <small>{failedOutput.label} · {expectationFailure.expectationId}</small>
                          <small>{expectationFailure.reason}</small>
                          {onInspectOutput ? (
                            <Button
                              icon="properties"
                              minimal
                              onClick={() => onInspectOutput(failedOutput)}
                              small
                              text={i18n.t("pipeline.deployPanel.openOutputSettings")}
                            />
                          ) : null}
                        </>
                      ) : <small>{deploymentError}</small>}
                    </span>
                  </div>
                ) : (
                  <div className="pipeline-deploy-empty-state" role="status">
                    <Icon icon="tick-circle" />
                    <span>
                      <strong>{i18n.t("pipeline.deployPanel.errorsEmptyTitle")}</strong>
                      <small>{i18n.t("pipeline.deployPanel.errorsEmptyDescription")}</small>
                    </span>
                  </div>
                )}
              </section>
            ) : null}
          </>
        )}
      </div>
      <footer className="pipeline-output-config-footer">
        <Button icon="flows" onClick={() => setActiveTab("changes")} small>{i18n.t("pipeline.deployPanel.viewChanges")}</Button>
        <Button icon="document" onClick={() => setActiveTab("buildReport")} small>{i18n.t("pipeline.deployPanel.buildReport")}</Button>
        <Button icon="history" onClick={onViewDeploymentHistory} small>{i18n.t("pipeline.deployPanel.viewDeploymentHistory")}</Button>
        <Button
          disabled={deployLoading || deployStarting || !hasDeployableNodes || deploymentRunning || invalidObjectOutputNodes.length > 0 || invalidLinkOutputs.length > 0 || invalidTimeSeriesSyncOutputs.length > 0 || invalidGeotemporalSeriesSyncOutputs.length > 0 || invalidMediaSetOutputs.length > 0 || invalidVirtualTableOutputs.length > 0}
          icon="send-message"
          intent="success"
          loading={deployStarting}
          onClick={() => onDeploy(deploymentScopeRequest)}
          small
        >
          {i18n.t(deploymentDirty ? "pipeline.deployPanel.saveAndDeploy" : "pipeline.deployPanel.deployPipeline")}
        </Button>
      </footer>
    </aside>
  );
}

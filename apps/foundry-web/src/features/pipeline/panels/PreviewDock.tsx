import { Button, Icon, Tag } from "@blueprintjs/core";
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { usePipelinePreviewDockController } from "../controllers/usePipelinePreviewDockController";
import { pipelineSamplingStrategyLabelKey, pipelineSamplingStrategyNodeId } from "../domain/pipelineSamplingStrategyModel";
import { defaultPipelineSamplingStrategy, type PipelineNode, type PipelineSamplingStrategy, type PreviewTab, type Source } from "../core/pipelineTypes";
import { pipelinePreviewDataSelectionGroups } from "./pipelinePreviewDataSelectionModel";
import { PreviewSidebar } from "./PreviewSidebar";
import { PreviewTableContent } from "./PreviewTableContent";
import type { PipelinePreviewBehavior } from "../preview/pipelinePreviewPreference";

export function PreviewDock({
  activeNode,
  collapsed,
  graphNodes,
  i18n,
  preview,
  previewError,
  previewLoading,
  previewBehavior,
  previewConfirmationRequired,
  previewTab,
  samplingStrategies,
  scheduleCount,
  sources,
  onCollapsedChange,
  onConfirmPreview,
  onManageSchedules,
  onSelectGraphNode,
  onRetryPreview,
  onPreviewTabChange,
  onPreviewBehaviorChange
}: {
  activeNode: PipelineNode | null;
  collapsed: boolean;
  graphNodes: PipelineNode[];
  i18n: I18nApi;
  preview: PipelinePreviewResponse | null;
  previewError: string | null;
  previewLoading: boolean;
  previewBehavior: PipelinePreviewBehavior;
  previewConfirmationRequired: boolean;
  previewTab: PreviewTab;
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  scheduleCount: number;
  sources: Source[];
  onCollapsedChange: (collapsed: boolean) => void;
  onConfirmPreview: () => void;
  onManageSchedules: () => void;
  onSelectGraphNode: (node: PipelineNode) => void;
  onRetryPreview: () => void;
  onPreviewTabChange: (tab: PreviewTab) => void;
  onPreviewBehaviorChange: (behavior: PipelinePreviewBehavior) => void;
}) {
  const dockRef = useRef<HTMLElement | null>(null);
  const resizeRef = useRef<{
    pointerId: number;
    startHeight: number;
    startY: number;
    maximumHeight: number;
  } | null>(null);
  const [previewHeight, setPreviewHeight] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const {
    applyKeepValues,
    applyRemoveValues,
    applySort,
    calculateRowCount,
    clearFilter,
    clearSort,
    closeColumnMenu,
    closeProfile,
    columnMenuKey,
    copyColumnName,
    filterLabel,
    filters,
    openColumnProfile,
    previewModel,
    profileColumnKey,
    profileLoading,
    selectedProfileValues,
    sort,
    sortLabel,
    toggleColumnMenu,
    toggleProfileValue,
    updateCalculateRowCount
  } = usePipelinePreviewDockController({
    activeNode,
    graphNodes,
    i18n,
    preview,
    previewTab,
    sources
  });
  const {
    batchInferenceStep,
    batchSchemaErrors,
    datasetName,
    displayName,
    graphSummary,
    isBatchInferencePreview,
    isTrainedModelDownstreamPreview,
    isTrainedModelPreview,
    location,
    previewProfile,
    previewProvenance,
    previewCanShowTotalCount,
    previewRowLabel,
    previewTotalRowCount,
    previewTabs,
    profiledRows,
    showColumnSidebar,
    tableColumns,
    tableRows,
    unstructuredPreview,
    visibleRowCount,
    visibleRows
  } = previewModel;
  const profileColumn = previewProfile.column;
  const effectiveSamplingStrategies = samplingStrategies ?? {};
  const activeSamplingStrategy = activeNode
    ? effectiveSamplingStrategies[pipelineSamplingStrategyNodeId(activeNode)] ?? defaultPipelineSamplingStrategy
    : defaultPipelineSamplingStrategy;
  const showDataSelectionPanel = previewTab === "selection";
  const showSuggestionsPanel = previewTab === "suggestions";
  const activePreviewTabButtonId = `pipeline-preview-tab-${previewTab}`;
  const activePreviewPanelId = `pipeline-preview-panel-${previewTab}`;
  const outputCount = graphNodes.filter((node) => node.kind === "output").length;

  function boundedPreviewHeight(height: number, maximumHeight?: number): number {
    const graphRegionHeight = dockRef.current?.parentElement?.getBoundingClientRect().height ?? 0;
    const effectiveMaximum = maximumHeight
      ?? Math.max(240, graphRegionHeight ? graphRegionHeight - 160 : 640);
    return Math.round(Math.max(180, Math.min(effectiveMaximum, height)));
  }

  function beginResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || collapsed) return;
    const dock = dockRef.current;
    const graphRegion = dock?.parentElement;
    if (!dock || !graphRegion) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      startHeight: dock.getBoundingClientRect().height,
      startY: event.clientY,
      maximumHeight: Math.max(240, graphRegion.getBoundingClientRect().height - 160)
    };
    setResizing(true);
  }

  function updateResize(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    setPreviewHeight(boundedPreviewHeight(
      resize.startHeight + resize.startY - event.clientY,
      resize.maximumHeight
    ));
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    resizeRef.current = null;
    setResizing(false);
  }

  function resizeFromKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (collapsed || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const currentHeight = dockRef.current?.getBoundingClientRect().height ?? previewHeight ?? 320;
    setPreviewHeight(boundedPreviewHeight(currentHeight + (event.key === "ArrowUp" ? 32 : -32)));
  }

  function renderProfileBar() {
    return (
      <div className="pipeline-preview-filter-row">
        <span className="pipeline-preview-sampling-chip">
          <Icon icon="th" />
          {i18n.t(pipelineSamplingStrategyLabelKey(activeSamplingStrategy))}
        </span>
        {profileColumn ? (
          <div className="pipeline-preview-profile-title">
            <strong>{profileColumn.label}</strong>
            <Tag minimal>{profileColumn.type}</Tag>
            <span>{i18n.t("pipeline.preview.rowsCount", { count: i18n.number(profiledRows.length) })}</span>
          </div>
        ) : null}
        {selectedProfileValues.length ? (
          <div className="pipeline-preview-profile-actions">
            <Button icon="filter-keep" intent="primary" minimal onClick={applyKeepValues} small>
              {selectedProfileValues.length === 1
                ? i18n.t("pipeline.preview.keepValue", { value: selectedProfileValues[0] })
                : i18n.t("pipeline.preview.keepValues")}
            </Button>
            <Button icon="filter-remove" intent="danger" minimal onClick={applyRemoveValues} small>
              {selectedProfileValues.length === 1
                ? i18n.t("pipeline.preview.removeValue", { value: selectedProfileValues[0] })
                : i18n.t("pipeline.preview.removeValues")}
            </Button>
          </div>
        ) : null}
        {sort ? (
          <button className="pipeline-preview-sort-chip" type="button" onClick={clearSort}>
            <Icon icon={(sort.direction === "asc" ? "sort-asc" : "sort-desc") as never} />
            <span>{sortLabel()}</span>
            <Icon icon="cross" />
          </button>
        ) : null}
        {filters.map((filter) => (
          <button className="pipeline-preview-filter-chip" key={filter.columnKey} type="button" onClick={() => clearFilter(filter.columnKey)}>
            <Icon icon="filter-keep" />
            <span>{filterLabel(filter)}</span>
            <Icon icon="cross" />
          </button>
        ))}
        {profileColumn ? (
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={closeProfile} small />
        ) : null}
      </div>
    );
  }

  return (
    <section
      className={`pipeline-preview-dock${collapsed ? " collapsed" : ""}`}
      ref={dockRef}
      style={!collapsed && previewHeight !== null ? { height: `${previewHeight}px` } : undefined}
    >
      {!collapsed ? (
        <div
          aria-label={i18n.t("pipeline.preview.resize")}
          aria-orientation="horizontal"
          className={`pipeline-preview-resize-handle${resizing ? " active" : ""}`}
          onDoubleClick={() => setPreviewHeight(null)}
          onKeyDown={resizeFromKeyboard}
          onPointerCancel={endResize}
          onPointerDown={beginResize}
          onPointerMove={updateResize}
          onPointerUp={endResize}
          role="separator"
          tabIndex={0}
          title={i18n.t("pipeline.preview.resizeHint")}
        />
      ) : null}
      <div className="pipeline-preview-tabs">
        <div className="pipeline-preview-tablist" role="tablist">
          {previewTabs.map(({ id, label, icon }) => (
            <button
              aria-controls={`pipeline-preview-panel-${id}`}
              aria-selected={previewTab === id}
              className={previewTab === id ? "active" : ""}
              id={`pipeline-preview-tab-${id}`}
              key={id}
              role="tab"
              type="button"
              onClick={() => {
                if (collapsed) onCollapsedChange(false);
                onPreviewTabChange(id);
              }}
            >
              <Icon icon={icon as never} />
              {label}
            </button>
          ))}
          {batchSchemaErrors.length ? (
            <button className="pipeline-preview-errors-tab" type="button" onClick={() => collapsed && onCollapsedChange(false)}>
              <Icon icon="error" />
              {i18n.t("pipeline.preview.tab.pipelineErrors")}
            </button>
          ) : null}
        </div>
        <Button
          aria-label={collapsed ? i18n.t("pipeline.preview.expand") : i18n.t("pipeline.preview.collapse")}
          icon={collapsed ? "chevron-up" : "chevron-down"}
          minimal
          onClick={() => onCollapsedChange(!collapsed)}
          small
          title={collapsed ? i18n.t("pipeline.preview.expand") : i18n.t("pipeline.preview.collapse")}
        />
        <Button
          aria-label={i18n.t("pipeline.preview.behavior.title")}
          icon={previewBehavior === "confirmation" ? "hand" : "automatic-updates"}
          minimal
          onClick={() => onPreviewBehaviorChange(previewBehavior === "confirmation" ? "automatic" : "confirmation")}
          small
          title={i18n.t(previewBehavior === "confirmation"
            ? "pipeline.preview.behavior.confirmation"
            : "pipeline.preview.behavior.automatic")}
        />
      </div>

      {!collapsed ? <div
        aria-labelledby={activePreviewTabButtonId}
        className={showDataSelectionPanel ? "pipeline-preview-body data-selection" : "pipeline-preview-body"}
        id={activePreviewPanelId}
        role="tabpanel"
      >
        {showDataSelectionPanel ? (
          <PipelinePreviewDataSelectionPanel
            graphNodes={graphNodes}
            i18n={i18n}
            onSelectGraphNode={(node) => {
              onSelectGraphNode(node);
              onPreviewTabChange("preview");
            }}
          />
        ) : showSuggestionsPanel ? (
          <PipelinePreviewSuggestionsPanel
            activeNode={activeNode}
            graphSummary={graphSummary}
            i18n={i18n}
            outputCount={outputCount}
            visibleRowCount={visibleRowCount}
            onPreviewTabChange={onPreviewTabChange}
          />
        ) : previewConfirmationRequired ? (
          <PipelinePreviewRequestState i18n={i18n} onConfirm={onConfirmPreview} state="confirmation" />
        ) : previewLoading && !preview ? (
          <PipelinePreviewRequestState i18n={i18n} state="loading" />
        ) : previewError && !preview ? (
          <PipelinePreviewRequestState error={previewError} i18n={i18n} state="error" onRetry={onRetryPreview} />
        ) : (
          <>
            <PreviewSidebar
              activeNode={activeNode}
              batchInferenceStep={batchInferenceStep}
              displayName={displayName}
              i18n={i18n}
              isBatchInferencePreview={isBatchInferencePreview}
              isTrainedModelDownstreamPreview={isTrainedModelDownstreamPreview}
              location={location}
              scheduleCount={scheduleCount}
              profileColumnKey={profileColumnKey}
              showColumnSidebar={showColumnSidebar}
              tableColumns={tableColumns}
              unstructuredPreview={unstructuredPreview}
              onOpenColumnProfile={openColumnProfile}
              onManageSchedules={onManageSchedules}
            />

            <PreviewTableContent
              batchSchemaErrors={batchSchemaErrors}
              columnMenuKey={columnMenuKey}
              datasetName={datasetName}
              i18n={i18n}
              isTrainedModelPreview={isTrainedModelPreview}
              previewLoading={previewLoading}
              previewProfile={previewProfile}
              previewCanShowTotalCount={previewCanShowTotalCount}
              previewRowLabel={previewRowLabel}
              previewTotalRowCount={previewTotalRowCount}
              calculateRowCount={calculateRowCount}
              profileColumnKey={profileColumnKey}
              profileLoading={profileLoading}
              renderProfileBar={renderProfileBar}
              selectedProfileValues={selectedProfileValues}
              tableColumns={tableColumns}
              unstructuredPreview={unstructuredPreview}
              visibleRows={visibleRows}
              onApplySort={applySort}
              onCloseColumnMenu={closeColumnMenu}
              onCopyColumnName={copyColumnName}
              onOpenColumnProfile={openColumnProfile}
              onToggleColumnMenu={toggleColumnMenu}
              onToggleProfileValue={toggleProfileValue}
              onCalculateRowCountChange={updateCalculateRowCount}
            />

            <aside className="pipeline-preview-summary">
              <Tag minimal icon="database">{i18n.t("common.sources", { count: i18n.number(graphSummary.sources) })}</Tag>
              <Tag minimal icon="flow-linear">{i18n.t("pipeline.syncsCount", { count: i18n.number(graphSummary.syncs) })}</Tag>
              <Tag minimal icon="cube">{i18n.t("pipeline.agentsCount", { count: i18n.number(graphSummary.agents) })}</Tag>
              {previewProvenance ? (
                <div className="pipeline-preview-provenance" data-testid="pipeline-preview-provenance">
                  <div className="pipeline-preview-provenance__chips">
                    <Tag icon="diagram-tree" minimal title={i18n.t("pipeline.preview.provider")}>
                      {previewProvenance.providerLabel}
                    </Tag>
                    <Tag
                      icon={previewProvenance.actionable ? "tick-circle" : "warning-sign"}
                      intent={previewProvenance.actionable ? "success" : "warning"}
                      minimal
                      title={i18n.t("pipeline.preview.actionability")}
                    >
                      {previewProvenance.actionabilityLabel}
                    </Tag>
                  </div>
                  {previewProvenance.diagnostics.length ? (
                    <ul aria-label={i18n.t("pipeline.preview.diagnostics")} className="pipeline-preview-provenance__diagnostics">
                      {previewProvenance.diagnostics.map((diagnostic) => (
                        <li key={diagnostic}>{diagnostic}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </aside>
          </>
        )}
      </div> : null}
    </section>
  );
}

function PipelinePreviewRequestState({
  error,
  i18n,
  onRetry,
  onConfirm,
  state
}: {
  error?: string;
  i18n: I18nApi;
  onRetry?: () => void;
  onConfirm?: () => void;
  state: "loading" | "error" | "confirmation";
}) {
  const isConfirmation = state === "confirmation";
  return (
    <div aria-live="polite" className={`pipeline-preview-request-state ${state}`} role={state === "error" ? "alert" : "status"}>
      <Icon icon={state === "loading" ? "refresh" : isConfirmation ? "hand" : "error"} />
      <strong>{i18n.t(isConfirmation ? "pipeline.preview.confirmation.title" : state === "loading" ? "pipeline.preview.loadingTitle" : "pipeline.preview.loadFailedTitle")}</strong>
      <p>{i18n.t(isConfirmation ? "pipeline.preview.confirmation.description" : state === "loading" ? "pipeline.preview.loadingDescription" : "pipeline.preview.loadFailedDescription")}</p>
      {state === "error" && error ? <code>{error}</code> : null}
      {isConfirmation && onConfirm ? (
        <Button icon="eye-open" intent="primary" onClick={onConfirm} small>
          {i18n.t("pipeline.preview.confirmation.run")}
        </Button>
      ) : null}
      {state === "error" && onRetry ? (
        <Button icon="refresh" intent="primary" onClick={onRetry} small>
          {i18n.t("common.refresh")}
        </Button>
      ) : null}
    </div>
  );
}

function PipelinePreviewSuggestionsPanel({
  activeNode,
  graphSummary,
  i18n,
  outputCount,
  visibleRowCount,
  onPreviewTabChange
}: {
  activeNode: PipelineNode | null;
  graphSummary: {
    agents: number;
    sources: number;
    syncs: number;
  };
  i18n: I18nApi;
  outputCount: number;
  visibleRowCount: number;
  onPreviewTabChange: (tab: PreviewTab) => void;
}) {
  return (
    <section className="pipeline-preview-suggestions" aria-label={i18n.t("pipeline.preview.suggestions.title")}>
      <header>
        <strong>{i18n.t("pipeline.preview.suggestions.title")}</strong>
        <p>{i18n.t("pipeline.preview.suggestions.description")}</p>
      </header>
      <div className="pipeline-preview-suggestions__grid">
        <article className="pipeline-preview-suggestion">
          <Icon icon="panel-table" />
          <span>
            <strong>{i18n.t("pipeline.preview.suggestions.selectDataTitle")}</strong>
            <small>{i18n.t("pipeline.preview.suggestions.selectDataDescription", {
              sources: i18n.number(graphSummary.sources),
              syncs: i18n.number(graphSummary.syncs)
            })}</small>
          </span>
          <Button icon="arrow-right" onClick={() => onPreviewTabChange("selection")} small>
            {i18n.t("pipeline.preview.suggestions.selectDataAction")}
          </Button>
        </article>
        <article className="pipeline-preview-suggestion">
          <Icon icon="eye-open" />
          <span>
            <strong>{i18n.t("pipeline.preview.suggestions.previewTitle")}</strong>
            <small>{activeNode
              ? i18n.t("pipeline.preview.suggestions.previewDescription", { rows: i18n.number(visibleRowCount) })
              : i18n.t("pipeline.preview.suggestions.previewNeedsSelection")}</small>
          </span>
          <Button disabled={!activeNode} icon="arrow-right" onClick={() => onPreviewTabChange("preview")} small>
            {i18n.t("pipeline.preview.suggestions.previewAction")}
          </Button>
        </article>
        <article className="pipeline-preview-suggestion">
          <Icon icon="send-message" />
          <span>
            <strong>{i18n.t("pipeline.preview.suggestions.deployTitle")}</strong>
            <small>{i18n.t("pipeline.preview.suggestions.deployDescription", {
              outputs: i18n.number(outputCount)
            })}</small>
          </span>
        </article>
      </div>
    </section>
  );
}

function PipelinePreviewDataSelectionPanel({
  graphNodes,
  i18n,
  onSelectGraphNode
}: {
  graphNodes: PipelineNode[];
  i18n: I18nApi;
  onSelectGraphNode: (node: PipelineNode) => void;
}) {
  const groups = pipelinePreviewDataSelectionGroups(graphNodes);
  const sourceCount = groups.filter((group) => group.sourceNode).length;
  const syncCount = groups.reduce((count, group) => count + group.syncNodes.length, 0);
  const dataSelectionDescriptionKey = syncCount
    ? "pipeline.preview.dataSelection.description"
    : "pipeline.preview.dataSelection.sourceOnlyDescription";

  return (
    <section className="pipeline-preview-data-selection" aria-label={i18n.t("pipeline.preview.dataSelection.title")}>
      <header>
        <div>
          <strong>{i18n.t("pipeline.preview.dataSelection.title")}</strong>
          <p>{i18n.t(dataSelectionDescriptionKey)}</p>
        </div>
        <div className="pipeline-preview-data-selection__summary">
          <Tag minimal icon="database">{i18n.t("common.sources", { count: i18n.number(sourceCount) })}</Tag>
          <Tag minimal icon="flow-linear">{i18n.t("pipeline.syncsCount", { count: i18n.number(syncCount) })}</Tag>
        </div>
      </header>
      {groups.length ? (
        <div className="pipeline-preview-data-selection__list">
          {groups.map((group) => (
            <section className="pipeline-preview-data-selection__group" key={`${group.sourceId}-${group.sourceLabel}`}>
              {group.sourceNode ? (
                <button type="button" onClick={() => onSelectGraphNode(group.sourceNode as PipelineNode)}>
                  <Icon icon="database" />
                  <span>{group.sourceLabel}</span>
                  <small>{i18n.t("common.sources", { count: i18n.number(1) })}</small>
                </button>
              ) : (
                <div className="pipeline-preview-data-selection__orphan">
                  <Icon icon="database" />
                  <span>{group.sourceLabel}</span>
                </div>
              )}
              {group.syncNodes.map((syncNode) => (
                <button className="sync" key={syncNode.id} type="button" onClick={() => onSelectGraphNode(syncNode)}>
                  <Icon icon="flow-linear" />
                  <span>{syncNode.label}</span>
                  <small>{syncNode.subtitle}</small>
                </button>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <div className="pipeline-preview-data-selection__empty">
          <Icon icon="search" />
          <strong>{i18n.t("pipeline.preview.dataSelection.empty")}</strong>
        </div>
      )}
    </section>
  );
}

import {
  useMemo,
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type WheelEvent
} from "react";
import type { PipelineOutputRuntimeCapabilities, PipelinePreviewResponse } from "#shared/pipeline";
import { Button, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import { PipelineCanvasToolbar } from "../canvas/PipelineCanvasToolbar";
import { PipelineGraphCoach } from "../canvas/PipelineGraphCoach";
import { buildPipelineCanvasGraphView } from "../graph/pipelineCanvasGraphViewModel";
import { effectivePipelineColorGroups } from "../graph/pipelineColorGroupModel";
import type { PipelineNodeDisplayLabels } from "../graph/pipelineNodeDisplayModel";
import type { PipelineToolActionOrigin } from "../domain/pipelineToolActions";
import type { PipelinePreviewBehavior } from "../preview/pipelinePreviewPreference";
import type {
  ActiveNodeOverlayStyles,
  CanvasViewport,
  JoinConfig,
  JoinDraft,
  NodeBounds,
  PipelineActionId,
  PipelineCreateRequest,
  PipelineEdge,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNode,
  PipelineColorGroupDefinition,
  PipelineNodeFolder,
  PipelineNodeViewColor,
  PipelineNodeViewState,
  PipelineSamplingStrategy,
  PipelineSyncReadMode,
  PipelineWelcomeActionId,
  PreviewTab,
  Source
} from "../core/pipelineTypes";
import { PreviewDock } from "../panels/PreviewDock";
import { PipelineWelcomeCard } from "../welcome/PipelineWelcomeCard";
import {
  PipelineModelPickerOverlay,
  PipelineOutputTypeMenu,
  PipelineZoomTools
} from "./PipelineCanvasOverlays";
import { PipelineCanvasWorld } from "./PipelineCanvasWorld";
import { PipelineJoinBanner } from "./PipelineJoinBanner";
import type { PipelineTransformBoardSelectionDirection } from "../domain/pipelineTransformBoardSelection";

type NodePointerHandler = (event: ReactPointerEvent<HTMLDivElement>, node: PipelineNode) => void;

export function PipelineCanvasSurface({
  actionMenuOpen,
  activeNode,
  activeNodeId,
  activeNodePreviewUnavailable,
  activeOverlayStyles,
  canvasRef,
  canvasSearchOpen,
  collapsedColorGroups,
  colorGroups,
  consumeSuppressedNodeClick,
  displayNodes,
  draggingNodeId,
  extendTransformBoardSelection,
  graphEdges,
  graphNodeCount,
  handleCanvasPointerDown,
  handleCanvasPointerMove,
  handleCanvasWheel,
  handleNodeClick,
  handleNodePointerDown,
  handleNodePointerMove,
  i18n,
  joinDraft,
  joinLeftNode,
  joinRightNode,
  joinConfig,
  localDeploymentStatus,
  localOutputs,
  localQuery,
  modelPickerOpen,
  nodeBounds,
  nodeDisplayLabels,
  nodeRefs,
  nodeFolders,
  nodeViewStates,
  outputTypeMenuOpen,
  outputCapabilities,
  virtualTableSourceAvailable = false,
  panning,
  pipelineCoachVisible,
  pipelinePreview,
  pipelinePreviewBehavior,
  pipelinePreviewConfirmationRequired,
  pipelinePreviewError,
  pipelinePreviewLoading,
  pipelineStarted,
  previewCollapsed,
  previewTab,
  samplingStrategies,
  scheduleCount,
  selectedTransformNodeIds,
  sources,
  syncReadModes,
  viewport,
  worldRef,
  analyzeLocalOutputInContour,
  centerNode,
  clearJoinState,
  closeModelPicker,
  createDatasetOutputFromMenu,
  createMediaSetOutputFromMenu,
  createVirtualTableOutputFromMenu,
  createObjectTypeOutputFromMenu,
  createLinkTypeOutputFromMenu,
  createTimeSeriesSyncOutputFromMenu,
  createGeotemporalSeriesSyncOutputFromMenu,
  finishCanvasPan,
  finishNodeDrag,
  fitGraphToView,
  handleToolAction,
  onLocalQueryChange,
  onCollapsedColorGroupsChange,
  onColorGroupChange,
  onSelectColorGroupNodes,
  onCreateCustomTransformFromSelection,
  onImportDataToFoundry,
  onManageSchedules,
  onNodesHiddenChange,
  onOpenCustomFunctions,
  onCreatePipeline,
  onPipelineCoachVisibleChange,
  onConfirmPipelinePreview,
  onPipelinePreviewBehaviorChange,
  onPreviewCollapsedChange,
  onPreviewTabChange,
  onRetryPipelinePreview,
  onRestoreHiddenNode,
  onStartPipelineFromWelcome,
  onTourNotice,
  onToggleCanvasSearch,
  onUploadFromComputer,
  openExistingJoinConfig,
  openNodeContextMenuFromButton,
  openNodeContextMenuFromNode,
  setActionMenuOpen,
  startJoinDraft,
  startSelectedModelFromPicker,
  zoomBy
}: {
  actionMenuOpen: boolean;
  activeNode: PipelineNode | null;
  activeNodeId: string | null;
  activeNodePreviewUnavailable: boolean;
  activeOverlayStyles: ActiveNodeOverlayStyles | null;
  canvasRef: Ref<HTMLDivElement>;
  canvasSearchOpen: boolean;
  collapsedColorGroups?: PipelineNodeViewColor[];
  colorGroups?: PipelineColorGroupDefinition[];
  consumeSuppressedNodeClick: (nodeId: string) => boolean;
  displayNodes: PipelineNode[];
  draggingNodeId: string | null;
  extendTransformBoardSelection: (
    nodeId: string,
    direction: PipelineTransformBoardSelectionDirection
  ) => string | null;
  graphEdges: PipelineEdge[];
  graphNodeCount: number;
  handleCanvasPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handleCanvasPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handleCanvasWheel: (event: WheelEvent<HTMLDivElement>) => void;
  handleNodeClick: (node: PipelineNode, consumeSuppressedClick: (nodeId: string) => boolean) => void;
  handleNodePointerDown: NodePointerHandler;
  handleNodePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  i18n: I18nApi;
  joinDraft: JoinDraft | null;
  joinLeftNode: PipelineNode | null;
  joinRightNode: PipelineNode | null;
  joinConfig: JoinConfig | null;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  localQuery: string;
  modelPickerOpen: boolean;
  nodeBounds: Record<string, NodeBounds>;
  nodeDisplayLabels: PipelineNodeDisplayLabels;
  nodeRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
  nodeFolders?: PipelineNodeFolder[];
  nodeViewStates?: Record<string, PipelineNodeViewState>;
  outputTypeMenuOpen: boolean;
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  virtualTableSourceAvailable?: boolean;
  panning: boolean;
  pipelineCoachVisible: boolean;
  pipelinePreview: PipelinePreviewResponse | null;
  pipelinePreviewBehavior: PipelinePreviewBehavior;
  pipelinePreviewConfirmationRequired: boolean;
  pipelinePreviewError: string | null;
  pipelinePreviewLoading: boolean;
  pipelineStarted: boolean;
  previewCollapsed: boolean;
  previewTab: PreviewTab;
  samplingStrategies?: Record<string, PipelineSamplingStrategy>;
  scheduleCount: number;
  selectedTransformNodeIds: string[];
  sources: Source[];
  syncReadModes?: Record<string, PipelineSyncReadMode>;
  viewport: CanvasViewport;
  worldRef: Ref<HTMLDivElement>;
  analyzeLocalOutputInContour: (node: PipelineNode) => void;
  centerNode: (node: PipelineNode) => void;
  clearJoinState: () => void;
  closeModelPicker: () => void;
  createDatasetOutputFromMenu: () => void;
  createMediaSetOutputFromMenu: () => void;
  createVirtualTableOutputFromMenu: () => void;
  createObjectTypeOutputFromMenu: () => void;
  createLinkTypeOutputFromMenu: () => void;
  createTimeSeriesSyncOutputFromMenu: () => void;
  createGeotemporalSeriesSyncOutputFromMenu: () => void;
  finishCanvasPan: (event: ReactPointerEvent<HTMLDivElement>) => void;
  finishNodeDrag: NodePointerHandler;
  fitGraphToView: () => void;
  handleToolAction: (actionId: PipelineActionId, targetLabel?: string, origin?: PipelineToolActionOrigin) => void;
  onLocalQueryChange: (query: string) => void;
  onCollapsedColorGroupsChange: (colors: PipelineNodeViewColor[]) => void;
  onColorGroupChange: (
    previousColor: PipelineNodeViewColor | null,
    nextGroup: PipelineColorGroupDefinition | null
  ) => void;
  onSelectColorGroupNodes: (nodeIds: string[]) => void;
  onCreateCustomTransformFromSelection: () => void;
  onImportDataToFoundry: () => void;
  onManageSchedules: () => void;
  onNodesHiddenChange: (nodeIds: string[], hidden: boolean) => void;
  onOpenCustomFunctions: () => void;
  onCreatePipeline: (request: PipelineCreateRequest) => Promise<boolean>;
  onPipelineCoachVisibleChange: (visible: boolean) => void;
  onConfirmPipelinePreview: () => void;
  onPipelinePreviewBehaviorChange: (behavior: PipelinePreviewBehavior) => void;
  onPreviewCollapsedChange: (collapsed: boolean) => void;
  onPreviewTabChange: (tab: PreviewTab) => void;
  onRetryPipelinePreview: () => void;
  onRestoreHiddenNode: (nodeId: string) => void;
  onStartPipelineFromWelcome: (actionId: PipelineWelcomeActionId) => void;
  onTourNotice: () => void;
  onToggleCanvasSearch: () => void;
  onUploadFromComputer: () => void;
  openExistingJoinConfig: (node: PipelineNode) => boolean;
  openNodeContextMenuFromButton: (event: ReactMouseEvent<HTMLButtonElement>, node: PipelineNode) => void;
  openNodeContextMenuFromNode: (event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => void;
  setActionMenuOpen: (open: boolean) => void;
  startJoinDraft: () => void;
  startSelectedModelFromPicker: () => void;
  zoomBy: (factor: number) => void;
}) {
  const effectiveNodeViewStates = nodeViewStates ?? {};
  const effectiveSamplingStrategies = samplingStrategies ?? {};
  const effectiveSyncReadModes = syncReadModes ?? {};
  const effectiveColorGroups = useMemo(() => effectivePipelineColorGroups(
    colorGroups,
    effectiveNodeViewStates,
    (color) => i18n.t(`pipeline.legend.color.${color}`)
  ), [colorGroups, effectiveNodeViewStates, i18n]);
  const colorGroupNameByColor = useMemo(
    () => new Map(effectiveColorGroups.map((group) => [group.color, group.name])),
    [effectiveColorGroups]
  );
  const graphView = useMemo(() => buildPipelineCanvasGraphView({
    displayNodes,
    graphEdges,
    nodeViewStates: effectiveNodeViewStates,
    nodeFolders,
    collapsedColorGroups,
    colorGroupLabel: (color, nodeCount) => ({
      label: colorGroupNameByColor.get(color) ?? i18n.t("pipeline.legend.groupLabel", {
        color: i18n.t(`pipeline.legend.color.${color}`)
      }),
      subtitle: i18n.t("pipeline.history.nodeCount", { count: nodeCount })
    })
  }), [
    collapsedColorGroups,
    colorGroupNameByColor,
    displayNodes,
    graphEdges,
    i18n,
    nodeFolders,
    effectiveNodeViewStates
  ]);
  const canvasNodeViewStates = useMemo(() => ({
    ...effectiveNodeViewStates,
    ...Object.fromEntries(graphView.collapsedColorGroups.map((group) => [
      group.node.id,
      { color: group.color }
    ]))
  }), [effectiveNodeViewStates, graphView.collapsedColorGroups]);
  const activeNodeVisible = activeNode && !graphView.hiddenNodeIds.has(activeNode.id) ? activeNode : null;

  return (
    <>
      <div
        className={`pipeline-canvas${panning ? " panning" : ""}${!pipelineStarted ? " welcome" : ""}`}
        ref={canvasRef}
        style={{
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          backgroundSize: `${28 * viewport.zoom}px ${28 * viewport.zoom}px`
        }}
        onPointerCancel={finishCanvasPan}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishCanvasPan}
        onWheel={handleCanvasWheel}
      >
        {pipelineStarted ? (
          <PipelineCanvasToolbar
            canvasSearchOpen={canvasSearchOpen}
            collapsedColorGroups={collapsedColorGroups}
            colorGroups={colorGroups}
            i18n={i18n}
            localQuery={localQuery}
            nodes={displayNodes}
            nodeViewStates={effectiveNodeViewStates}
            onLocalQueryChange={onLocalQueryChange}
            onCreateCustomTransformFromSelection={onCreateCustomTransformFromSelection}
            onCollapsedColorGroupsChange={onCollapsedColorGroupsChange}
            onColorGroupChange={onColorGroupChange}
            onImportDataToFoundry={onImportDataToFoundry}
            onNodesHiddenChange={onNodesHiddenChange}
            onSelectColorGroupNodes={onSelectColorGroupNodes}
            onOpenCustomFunctions={onOpenCustomFunctions}
            onToggleCanvasSearch={onToggleCanvasSearch}
            onToolAction={handleToolAction}
            onUploadFromComputer={onUploadFromComputer}
            selectedTransformBoardCount={selectedTransformNodeIds.length}
          />
        ) : null}
        {modelPickerOpen ? (
          <PipelineModelPickerOverlay
            i18n={i18n}
            onClose={closeModelPicker}
            onStart={startSelectedModelFromPicker}
          />
        ) : null}
        {outputTypeMenuOpen && activeNode && activeOverlayStyles ? (
          <PipelineOutputTypeMenu
            i18n={i18n}
            outputCapabilities={outputCapabilities}
            virtualTableSourceAvailable={virtualTableSourceAvailable}
            sourceKind={activeNode.localPreview?.kind}
            style={activeOverlayStyles.menu}
            onCreateDatasetOutput={createDatasetOutputFromMenu}
            onCreateMediaSetOutput={createMediaSetOutputFromMenu}
            onCreateVirtualTableOutput={createVirtualTableOutputFromMenu}
            onCreateObjectTypeOutput={createObjectTypeOutputFromMenu}
            onCreateLinkTypeOutput={createLinkTypeOutputFromMenu}
            onCreateTimeSeriesSyncOutput={createTimeSeriesSyncOutputFromMenu}
            onCreateGeotemporalSeriesSyncOutput={createGeotemporalSeriesSyncOutputFromMenu}
          />
        ) : null}
        {joinDraft && joinLeftNode ? (
          <PipelineJoinBanner
            i18n={i18n}
            joinLeftNode={joinLeftNode}
            joinRightNode={joinRightNode}
            onCancel={clearJoinState}
            onStart={startJoinDraft}
          />
        ) : null}
        {!pipelineStarted ? (
          <PipelineWelcomeCard
            i18n={i18n}
            onCreatePipeline={onCreatePipeline}
            onTour={onTourNotice}
          />
        ) : null}
        <PipelineCanvasWorld
          actionMenuOpen={actionMenuOpen}
          activeNode={activeNodeVisible}
          activeNodeId={activeNodeVisible ? activeNodeId : null}
          activeNodePreviewUnavailable={activeNodePreviewUnavailable}
          activeOverlayStyles={activeNodeVisible ? activeOverlayStyles : null}
          analyzeLocalOutputInContour={analyzeLocalOutputInContour}
          centerNode={centerNode}
          consumeSuppressedNodeClick={consumeSuppressedNodeClick}
          displayNodes={graphView.visibleNodes}
          draggingNodeId={draggingNodeId}
          extendTransformBoardSelection={extendTransformBoardSelection}
          finishNodeDrag={finishNodeDrag}
          graphEdges={graphView.visibleEdges}
          handleNodeClick={handleNodeClick}
          handleNodePointerDown={handleNodePointerDown}
          handleNodePointerMove={handleNodePointerMove}
          handleToolAction={handleToolAction}
          i18n={i18n}
          joinConfig={joinConfig}
          joinDraft={joinDraft}
          localDeploymentStatus={localDeploymentStatus}
          localOutputs={localOutputs}
          nodeBounds={nodeBounds}
          nodeById={graphView.visibleNodeById}
          nodeDisplayLabels={nodeDisplayLabels}
          nodeRefs={nodeRefs}
          nodeViewStates={canvasNodeViewStates}
          onExpandColorGroup={(color) => onCollapsedColorGroupsChange(
            (collapsedColorGroups ?? []).filter((candidate) => candidate !== color)
          )}
          onPreviewCollapsedChange={onPreviewCollapsedChange}
          onPreviewTabChange={onPreviewTabChange}
          openExistingJoinConfig={openExistingJoinConfig}
          openNodeContextMenuFromButton={openNodeContextMenuFromButton}
          openNodeContextMenuFromNode={openNodeContextMenuFromNode}
          pipelineCoachVisible={pipelineCoachVisible}
          searchQuery={localQuery}
          selectedTransformNodeIds={selectedTransformNodeIds}
          setActionMenuOpen={setActionMenuOpen}
          syncReadModes={effectiveSyncReadModes}
          viewport={viewport}
          worldRef={worldRef}
        />
        {graphView.hiddenNodes.length ? (
          <PipelineHiddenNodesTray
            hiddenNodes={graphView.hiddenNodes}
            i18n={i18n}
            onRestore={onRestoreHiddenNode}
          />
        ) : null}
        {pipelineCoachVisible && activeNodeVisible ? (
          <PipelineGraphCoach
            i18n={i18n}
            onClose={() => onPipelineCoachVisibleChange(false)}
          />
        ) : null}
        {pipelineStarted ? (
          <PipelineZoomTools
            i18n={i18n}
            zoom={viewport.zoom}
            onFit={fitGraphToView}
            onZoomIn={() => zoomBy(1.15)}
            onZoomOut={() => zoomBy(1 / 1.15)}
          />
        ) : null}
        {pipelineStarted && !graphNodeCount ? (
          <PipelineEmptyCanvasPrompt
            i18n={i18n}
            onAddData={() => handleToolAction("addData")}
            onUseImageTable={() => onStartPipelineFromWelcome("imageTable")}
          />
        ) : null}
      </div>
      {pipelineStarted ? (
        <PreviewDock
          activeNode={activeNodeVisible}
          collapsed={previewCollapsed}
          graphNodes={graphView.visibleNodes}
          preview={pipelinePreview}
          previewBehavior={pipelinePreviewBehavior}
          previewConfirmationRequired={pipelinePreviewConfirmationRequired}
          previewError={pipelinePreviewError}
          previewLoading={pipelinePreviewLoading}
          previewTab={previewTab}
          samplingStrategies={effectiveSamplingStrategies}
          scheduleCount={scheduleCount}
          sources={sources}
          i18n={i18n}
          onCollapsedChange={onPreviewCollapsedChange}
          onConfirmPreview={onConfirmPipelinePreview}
          onManageSchedules={onManageSchedules}
          onSelectGraphNode={(node) => handleNodeClick(node, () => false)}
          onPreviewTabChange={onPreviewTabChange}
          onPreviewBehaviorChange={onPipelinePreviewBehaviorChange}
          onRetryPreview={onRetryPipelinePreview}
        />
      ) : null}
    </>
  );
}

function PipelineHiddenNodesTray({
  hiddenNodes,
  i18n,
  onRestore
}: {
  hiddenNodes: PipelineNode[];
  i18n: I18nApi;
  onRestore: (nodeId: string) => void;
}) {
  return (
    <section className="pipeline-hidden-nodes-tray pipeline-canvas-floating-ui" aria-label={i18n.t("pipeline.canvas.hiddenNodes")}>
      <strong>{i18n.t("pipeline.canvas.hiddenNodes")}</strong>
      <div>
        {hiddenNodes.map((node) => (
          <button
            key={node.id}
            aria-label={`${i18n.t("pipeline.canvas.restoreNode")} ${node.label}`}
            type="button"
            onClick={() => onRestore(node.id)}
          >
            <span>{node.label}</span>
            <small>{i18n.t("pipeline.canvas.restoreNode")}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

function PipelineEmptyCanvasPrompt({
  i18n,
  onAddData,
  onUseImageTable
}: {
  i18n: I18nApi;
  onAddData: () => void;
  onUseImageTable: () => void;
}) {
  return (
    <section className="pipeline-empty-canvas-prompt pipeline-canvas-floating-ui">
      <div className="pipeline-empty-canvas-prompt__icon" aria-hidden>
        <Icon icon="flow-linear" />
      </div>
      <div className="pipeline-empty-canvas-prompt__copy">
        <strong>{i18n.t("pipeline.emptyCanvas.title")}</strong>
        <p>{i18n.t("pipeline.emptyCanvas.description")}</p>
      </div>
      <div className="pipeline-empty-canvas-prompt__actions">
        <Button icon="download" intent="primary" onClick={onAddData} small>
          {i18n.t("pipeline.emptyCanvas.addData")}
        </Button>
        <Button icon="media" onClick={onUseImageTable} small>
          {i18n.t("pipeline.emptyCanvas.useImageTable")}
        </Button>
      </div>
    </section>
  );
}

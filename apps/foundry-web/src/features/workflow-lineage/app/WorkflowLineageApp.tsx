import {
  escapeSvgText,
  keyboardEventTargetsEditableControl,
  markdownPlainText,
  structuredCloneRecord,
  workflowLineageActionRule,
  workflowLineageAipUsageAccent,
  workflowLineageLocalId,
  workflowLineageNodeAccent,
  workflowLineageOntologyPermissionAccent,
  workflowLineageResourcePermissionAccent,
  workflowLineageOntologyStatus
} from "../controllers/WorkflowLineageControllerUtils";
import { useWorkflowLineageController } from "../controllers/useWorkflowLineageController";
import { useWorkflowLineageSecurityAnalysis } from "../security/useWorkflowLineageSecurityAnalysis";
import { WorkflowLineageColorLegend } from "../graph/color/WorkflowLineageColorLegend";
import { clearWorkflowLineageDraftSession } from "../persistence/WorkflowLineageDraftSession";
import { useWorkflowLineageWorkshopLanding } from "../home/useWorkflowLineageWorkshopLanding";
import {
  WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE,
  workflowLineageCustomColorPalette
} from "../graph/color/useWorkflowLineageCustomColors";
import {
  workflowLineageAvailableMetadataColorModes,
  workflowLineageMetadataColorModes,
  type WorkflowLineageMetadataColorMode
} from "../graph/color/WorkflowLineageOfficialColorModes";
import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  lazy,
  Suspense,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent
} from "react";
import type {
  WorkflowLineageAipUsageMetric,
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageBranchResource,
  WorkflowLineageEdge,
  WorkflowLineageGraphColorMode,
  WorkflowLineageGraphState,
  WorkflowLineageNode,
  WorkflowLineageResponse,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import { ApiError } from "../../../shared/api";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord, FoundryData, SectionId, Selection } from "../../../shared/types";
import { matchesQuery, statusIntent } from "../../../shared/utils";
import { SQL_STUDIO_TABLE_ROUTE_PARAM, sqlStudioTableRouteTargetFromHref } from "../../sql-studio/model/sqlStudioRoute";
import "../../../styles/workflow-lineage.css";

import {
  branchResourceNodeId,
  canvasBoundsForNodes,
  canvasHeight,
  canvasWidth,
  clamp,
  clearBrowserSelection,
  codeLineageDataSourcesFromRegistry,
  codeLineageSeedFromSelection,
  codeLineageSessionStorageKey,
  compact,
  dataConnectionLineagePreviewTableForRoute,
  dataConnectionMirrorLineageGraphFromRegistry,
  defaultRelationshipType,
  defaultViewport,
  edgeLabelPosition,
  edgePath,
  emptyStats,
  formatTime,
  isActionLikeNode,
  isObjectLikeNode,
  layoutPositionsForNodes,
  maxZoom,
  minZoom,
  nodeHeight,
  nodeWidth,
  readWorkflowLineageLayout,
  readCodeLineageSessionState,
  statusLabels,
  workflowAuditLabel,
  workflowLineageLayoutStorageKey,
  writeWorkflowLineageLayout,
  writeCodeLineageSessionState,
  workflowLineageDependencyNodeIds,
  workflowLineageDirectionalSelectionNodeIds,
  type CanvasPanState,
  type CanvasInteractionMode,
  type CanvasViewport,
  type CodeLineageDataSource,
  type NodeDragState,
  type NodePosition,
  type RelationshipDraft,
  type ResourceFilter,
  type WorkflowLineageLayoutMode,
  type WorkflowTab
} from "../domain/WorkflowLineageModel";
import {
  CodeLineageCanvasVertices,
  CodeLineageGraphLegend,
  CodeLineageVertexDetails,
  CodeLineageVertexPanel,
  WorkflowLineageGraphContextSlots,
  WorkflowLineageHome,
  WorkflowLineagePreviewDock,
  WorkflowLineageSelectionSummary,
  WorkflowLineageSidePanel
} from "../panels/WorkflowLineagePanels";
import {
  WorkflowLineagePresentationTool,
  WorkflowLineageTextNodeCard,
  WorkflowLineageTextNodeContextMenu
} from "../graph/presentation/WorkflowLineageTextPresentation";
import { WorkflowLineageCanvasToolbar } from "../graph/canvas/WorkflowLineageCanvasToolbar";
import { WorkflowLineageModeRail } from "../panels/WorkflowLineageModeRail";
import { workflowLineagePanelVisibility } from "../domain/WorkflowLineagePanelVisibility";
import {
  workflowLineageAutomationTriggerNodeIds,
  workflowLineageGraphWithAutomationTriggers
} from "../graph/WorkflowLineageAutomationTriggers";
import {
  workflowLineageNodeIsCrossOntology,
  workflowLineageNodeOntologyContext,
  workflowLineageOntologyContexts
} from "../domain/WorkflowLineageOntologyContext";
import { WorkflowLineageOntologySelector } from "../panels/WorkflowLineageOntologySelector";
import {
  WorkflowLineageAipUsagePanel,
  workflowLineageAipUsage,
  workflowLineageAipUsageValue
} from "../panels/WorkflowLineageAipUsagePanel";
import { WorkflowLineageBulkDialogs } from "../bulk-actions/WorkflowLineageBulkDialogs";
import {
  workflowLineageActionCriteriaCandidate,
  workflowLineageActionTypeId,
  workflowLineageFunctionUpgradeCandidate,
  workflowLineageModelReplacementCandidate,
  workflowLineageNodeMatchesFocusResource,
  workflowLineageOntologyObjectTypeId,
  workflowLineageWorkshopFunctionUpgradeCandidate,
  workflowLineageWorkshopPublishCandidate
} from "../bulk-actions/WorkflowLineageBulkOperations";
import {
  pushWorkflowLineageGraphHistorySnapshot,
  restoredWorkflowLineageGraphEditSnapshot,
  workflowLineageGraphEditSnapshot,
  type WorkflowLineageGraphEditSnapshot
} from "../graph/history/WorkflowLineageGraphHistory";

const LazyWorkflowLineageMarketplacePanel = lazy(() =>
  import("../integrations/marketplace/WorkflowLineageMarketplacePanel")
    .then((module) => ({ default: module.WorkflowLineageMarketplacePanel }))
);
const LazyWorkflowLineageNodeColorMenu = lazy(() =>
  import("../graph/color/WorkflowLineageNodeColorMenu")
    .then((module) => ({ default: module.WorkflowLineageNodeColorMenu }))
);
const LazyWorkflowLineageResourceSearchPopover = lazy(() =>
  import("../panels/WorkflowLineageResourceSearchPopover")
    .then((module) => ({ default: module.WorkflowLineageResourceSearchPopover }))
);
const LazyWorkflowLineageRunHistoryPanel = lazy(() =>
  import("../integrations/run-history/WorkflowLineageRunHistoryPanel")
    .then((module) => ({ default: module.WorkflowLineageRunHistoryPanel }))
);
const LazyWorkflowLineageSecurityAnalysisDialog = lazy(() =>
  import("../security/WorkflowLineageSecurityAnalysisDialog")
    .then((module) => ({ default: module.WorkflowLineageSecurityAnalysisDialog }))
);

type CanvasSelectionDragState = {
  additive: boolean;
  currentX: number;
  currentY: number;
  pointerId: number;
  startX: number;
  startY: number;
};

type CanvasSelectionRect = {
  height: number;
  left: number;
  top: number;
  width: number;
};

type TextNodeContextMenuState = {
  nodeId: string;
  left: number;
  top: number;
};

type PanelVisibilityState = {
  leftCollapsed: boolean;
  previewCollapsed: boolean;
  rightCollapsed: boolean;
};

export function WorkflowLineageApp({
  data,
  projectContext,
  query,
  selection,
  onNavigate,
  onSelect
}: {
  data: FoundryData;
  projectContext: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const controller = useWorkflowLineageController({ data, projectContext, query, selection, onNavigate, onSelect });
  const { context, workspace, graph, bulk, graphView, commands } = controller;
  const {
    i18n,
    currentProjectId,
    dataConnectionLineageGraph,
    codeLineageSeed
  } = context;
  const {
    activeTab,
    setActiveTab,
    filter,
    setFilter,
    localQuery,
    setLocalQuery,
    branchResourceQuery,
    setBranchResourceQuery,
    toolbarSearchOpen,
    setToolbarSearchOpen,
    canvasInteractionMode,
    setCanvasInteractionMode,
    graphColorMode,
    setGraphColorMode,
    aipUsageOutcome,
    setAipUsageOutcome,
    aipUsagePanelOpen,
    setAipUsagePanelOpen,
    graphDependencyScope,
    setGraphDependencyScope,
    graphLayoutMode,
    graphSaving,
    graphShareCopied,
    graphShareFallbackUrl,
    setGraphShareFallbackUrl,
    textNodes,
    hiddenNodeIds,
    selectedTextNodeId,
    editingTextNodeId,
    setEditingTextNodeId,
    textNodeDraft,
    setTextNodeDraft,
    textNodeContextMenu,
    presentationFrames,
    activePresentationFrameId,
    presentationMode,
    presentationSaving,
    renamingFrameId,
    setRenamingFrameId,
    frameNameDraft,
    setFrameNameDraft,
    selectedNodeIds,
    lineage,
    workflowSettings,
    loading,
    notice,
    setNotice,
    workflowNameEditing,
    workflowNameDraft,
    setWorkflowNameDraft,
    workflowNameSaving,
    relationshipDraft,
    setRelationshipDraft,
    relationshipSaving,
    relationshipDeletingId,
    homeVisible,
    setHomeVisible,
    nodePositions,
    viewport,
    leftCollapsed,
    setLeftCollapsed,
    rightCollapsed,
    setRightCollapsed,
    previewCollapsed,
    setPreviewCollapsed,
    codeLineageVertexPanelOpen,
    codeLineageVertices,
    selectedCodeLineageVertexId,
    setSelectedCodeLineageVertexId,
    codeLineageExpanded,
    selectedCodeLineageVertex,
    draggingNodeId,
    panning,
    canvasSelectionRect,
    canvasRef,
    codeLineageAddVertexButtonRef
  } = workspace;
  const {
    nodes,
    branchResources,
    workflowName,
    workflowAudit,
    workspaceLabel,
    branchLabel,
    relationshipEditingEnabled,
    displayNodes,
    graphMemberNodes,
    hiddenNodeIdSet,
    nodeById,
    selectedNodeIdSet,
    selectedNodes,
    aipUsageNodes,
    selectedAipUsageNodes,
    selectedNode
  } = graph;
  const {
    selectedOntologyObjectTypeIds,
    selectedOntologyActionTypeIds,
    selectedNodesSupportBulkDelete,
    selectedWorkshopPublishCandidates,
    selectedNodesSupportBulkPublish,
    selectedActionCriteriaCandidates,
    selectedNodesSupportBulkActionCriteria,
    selectedFunctionUpgradeCandidates,
    selectedNodesSupportBulkFunctionUpgrade,
    selectedWorkshopFunctionUpgradeCandidates,
    selectedNodesSupportBulkWorkshopFunctionUpgrade,
    selectedModelReplacementCandidates,
    selectedNodesSupportBulkModelReplacement,
    reloadWorkflowLineage,
    bulkPublish,
    bulkModelReplacement,
    bulkWorkshopFunctionUpgrade,
    bulkDelete,
    bulkActionCriteria,
    bulkFunctionUpgrade
  } = bulk;
  const {
    connectedNodeIds,
    visibleNodes,
    hiddenMatchingNodes,
    graphNodes,
    graphEdges,
    visibleResources,
    branchPanelResources,
    hiddenBranchResourceNodeIds,
    relatedEdges,
    selectedResources,
    detailsNode,
    detailsPinned,
    detailsRelatedEdges,
    detailsResources,
    setDetailsPinned,
    selectedPreviewTable,
    resourceCountByNodeId,
    relationMetricsByNodeId,
    dependencyGroupsByNodeId,
    toggleDependencyGroup,
    graphColorModeLabel,
    activeAipUsageMetric,
    maxAipUsageValue,
    graphDependencyScopeLabel,
    graphLayoutModeLabel,
    graphSaved,
    canUndoGraphChange,
    canRedoGraphChange,
    graphColorLegendItems,
    customColorGroupByNodeId,
    customColorGroups,
    nodeColorContextMenu,
    canvasBounds,
    fitGraphToView,
    zoomBy,
    centerNode,
    applyGraphLayout,
    resetLayout,
    resetSelectedNodePosition
  } = graphView;
  const {
    startWorkflowNameEdit,
    cancelWorkflowNameEdit,
    saveWorkflowName,
    saveRelationship,
    deleteRelationship,
    recordGraphChange,
    undoGraphChange,
    redoGraphChange,
    saveLayoutSnapshot: saveLayoutSnapshotFromController,
    removeNodesFromGraph,
    restoreNodesToGraph,
    addTextNode,
    startEditingTextNode,
    saveTextNodeEdit,
    deleteTextNode,
    colorTextNode,
    assignNodesToGroup,
    clearNodeColors,
    createColorGroup,
    handleColorGroupDragStart,
    handleNodeColorDrop,
    openNodeColorContextMenu,
    handleTextNodePointerDown,
    handleTextNodePointerMove,
    finishTextNodeDrag,
    commitTextNodeResize,
    openTextNodeContextMenu,
    createPresentationFrame,
    applyPresentationFrame,
    exitPresentationMode,
    startRenamingPresentationFrame,
    savePresentationFrameName,
    removePresentationFrame,
    openSavedGraph,
    copySavedGraphLink,
    exportGraphSvg,
    openReviewIssues,
    openResourcesTab,
    focusBranchResources,
    openGraphFromHome,
    openWorkshopFromHome,
    addCodeLineageDataSource,
    removeCodeLineageDataSource,
    openCodeLineageDataset,
    openCodeLineageVertexPanel,
    closeCodeLineageVertexPanel,
    selectCodeLineageVertex,
    setSingleNodeSelection,
    updateGraphSelection,
    selectNode,
    selectResource,
    handleNodePointerDown,
    handleNodePointerMove,
    finishNodeDrag,
    handleNodeClick,
    openSqlStudioTable,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    finishCanvasPan,
    handleCanvasWheel
  } = commands;
  const [workshopPreviewNodeId, setWorkshopPreviewNodeId] = useState<string | null>(
    () => selectedNode?.kind === "workshop" ? selectedNode.id : null
  );
  useEffect(() => {
    if (selectedNode?.kind === "workshop") setWorkshopPreviewNodeId(selectedNode.id);
  }, [selectedNode?.id, selectedNode?.kind]);
  const workshopPreviewNode = graphNodes.find((node) => node.id === workshopPreviewNodeId);
  const [marketplacePanelOpen, setMarketplacePanelOpen] = useState(false);
  const ontologyStatusAvailable = graphMemberNodes.some((node) => workflowLineageOntologyStatus(node) !== null);
  const actionRuleAvailable = graphMemberNodes.some((node) => workflowLineageActionRule(node) !== null);
  const availableMetadataColorModes = useMemo(
    () => workflowLineageAvailableMetadataColorModes(graphMemberNodes),
    [graphMemberNodes]
  );
  const graphMemberNodeIdSet = useMemo(
    () => new Set(graphMemberNodes.map((node) => node.id)),
    [graphMemberNodes]
  );
  const securityAnalysis = useWorkflowLineageSecurityAnalysis({
    locale: i18n.locale,
    projectId: currentProjectId
  });
  const [pendingSecurityColorMode, setPendingSecurityColorMode] = useState<
    "ontologyPermission" | "resourcePermission"
  >("ontologyPermission");
  const [automationTriggersVisible, setAutomationTriggersVisible] = useState(false);
  const ontologyContexts = useMemo(
    () => workflowLineageOntologyContexts(graphMemberNodes),
    [graphMemberNodes]
  );
  const [selectedOntologyId, setSelectedOntologyId] = useState("");
  const effectiveOntologyId = ontologyContexts.some((context) => context.id === selectedOntologyId)
    ? selectedOntologyId
    : ontologyContexts[0]?.id ?? "";
  const automationTriggerNodeIds = useMemo(
    () => workflowLineageAutomationTriggerNodeIds(selectedNode, graphNodes, graphEdges),
    [graphEdges, graphNodes, selectedNode]
  );
  const automationGraph = useMemo(
    () => workflowLineageGraphWithAutomationTriggers({
      edges: graphEdges,
      nodes: graphNodes,
      triggerNodeIds: automationTriggerNodeIds,
      triggersVisible: automationTriggersVisible
    }),
    [automationTriggerNodeIds, automationTriggersVisible, graphEdges, graphNodes]
  );
  useEffect(() => {
    setAutomationTriggersVisible(false);
  }, [selectedNode?.id]);
  const securityPermissionByNodeId = useMemo(
    () => new Map(securityAnalysis.analysis?.permissions.map((permission) => [permission.nodeId, permission]) ?? []),
    [securityAnalysis.analysis]
  );
  const resourcePermissionByNodeId = useMemo(
    () => new Map(
      securityAnalysis.analysis?.resourcePermissions.map((permission) => [permission.nodeId, permission]) ?? []
    ),
    [securityAnalysis.analysis]
  );
  const activeColorLegendItems = useMemo(() => {
    if (
      (graphColorMode !== "ontologyPermission" && graphColorMode !== "resourcePermission")
      || !securityAnalysis.analysis
    ) return graphColorLegendItems;
    const counts = new Map<string, number>();
    const permissions = graphColorMode === "ontologyPermission"
      ? securityAnalysis.analysis.permissions
      : securityAnalysis.analysis.resourcePermissions;
    permissions.forEach((permission) => {
      if (!graphMemberNodeIdSet.has(permission.nodeId)) return;
      counts.set(permission.effectivePermission, (counts.get(permission.effectivePermission) ?? 0) + 1);
    });
    return Array.from(counts, ([value, count]) => ({
      count,
      label: i18n.t(
        `${graphColorMode === "ontologyPermission"
          ? "workflowLineage.permission"
          : "workflowLineage.resourcePermission"}.${value}` as MessageKey
      ),
      value
    })).sort((left, right) => left.label.localeCompare(right.label, i18n.locale));
  }, [graphColorLegendItems, graphColorMode, graphMemberNodeIdSet, i18n, securityAnalysis.analysis]);
  const { detailsPanelOpen, workshopPanelOpen } = workflowLineagePanelVisibility({
    leftCollapsed,
    presentationMode,
    previewCollapsed,
    selectedNodeKind: detailsNode?.kind,
    workshopPreviewAvailable: Boolean(workshopPreviewNode)
  });

  function changeGraphColorMode(mode: WorkflowLineageGraphColorMode) {
    if (mode === graphColorMode) return;
    if (mode === "ontologyPermission" || mode === "resourcePermission") {
      setPendingSecurityColorMode(mode);
      if (!securityAnalysis.analysis) {
        securityAnalysis.openDialog();
        return;
      }
    }
    recordGraphChange();
    setGraphColorMode(mode);
    if (mode === "modelRequests" || mode === "tokenUsage") setAipUsagePanelOpen(true);
  }

  function saveLayoutSnapshot() {
    return saveLayoutSnapshotFromController();
  }

  const workshopLanding = useWorkflowLineageWorkshopLanding(
    currentProjectId,
    homeVisible && !codeLineageSeed && !dataConnectionLineageGraph
  );
  async function startNewWorkflowFromHome() {
    if (!currentProjectId) {
      setNotice(i18n.t("workflowLineage.home.selectProjectForNewWorkflow"));
      return;
    }
    if (workflowSettings?.updatedBy || workflowSettings?.graph) {
      setNotice(i18n.t("workflowLineage.home.singleWorkflowPerProject"));
      return;
    }
    clearWorkflowLineageDraftSession(currentProjectId);
    if (await openGraphFromHome()) startWorkflowNameEdit();
  }

  if (homeVisible && !codeLineageSeed && !dataConnectionLineageGraph) {
    return (
      <WorkflowLineageHome
        available={Boolean(workflowSettings?.updatedBy || workflowSettings?.graph)}
        currentProjectId={currentProjectId}
        i18n={i18n}
        loading={loading}
        workshopApps={workshopLanding.apps}
        workshopAppsLoading={workshopLanding.loading}
        notice={notice}
        title={workflowName}
        workspaceLabel={workspaceLabel}
        onNewWorkflow={() => { void startNewWorkflowFromHome(); }}
        onNoticeDismiss={() => setNotice(null)}
        onOpenGraph={() => { void openGraphFromHome(); }}
        onOpenWorkshop={openWorkshopFromHome}
      />
    );
  }

  return (
    <section className="workflow-lineage-app workflow-lineage-official" aria-label={i18n.t("workflowLineage.title")}>
      {securityAnalysis.open ? <Suspense fallback={null}><LazyWorkflowLineageSecurityAnalysisDialog
        busy={securityAnalysis.busy}
        directoryBusy={securityAnalysis.directoryBusy}
        error={securityAnalysis.error}
        i18n={i18n}
        mode={pendingSecurityColorMode}
        open={securityAnalysis.open}
        principals={securityAnalysis.principals}
        query={securityAnalysis.query}
        onAnalyze={(principal) => {
          void securityAnalysis.analyze(principal).then((result) => {
            if (!result) return;
            if (graphColorMode !== pendingSecurityColorMode) recordGraphChange();
            setGraphColorMode(pendingSecurityColorMode);
          });
        }}
        onClose={() => {
          securityAnalysis.close();
          if (
            (graphColorMode === "ontologyPermission" || graphColorMode === "resourcePermission")
            && !securityAnalysis.analysis
          ) {
            setGraphColorMode("nodeType");
          }
        }}
        onQueryChange={securityAnalysis.setQuery}
      /></Suspense> : null}
      <WorkflowLineageBulkDialogs bulk={bulk} i18n={i18n} />
      <WorkflowLineageGraphContextSlots
        branchLabel={branchLabel}
        canRedo={canRedoGraphChange}
        canUndo={canUndoGraphChange}
        codeLineageMode={Boolean(codeLineageSeed)}
        editingTitle={workflowNameEditing}
        graphSaving={graphSaving}
        i18n={i18n}
        loading={loading}
        nodePositions={nodePositions}
        savingTitle={workflowNameSaving}
        savedGraphAvailable={Boolean(workflowSettings?.graph)}
        selectedNode={selectedNode ?? null}
        shareCopied={graphShareCopied}
        title={workflowName}
        titleAudit={workflowAudit}
        titleDraft={workflowNameDraft}
        workspaceLabel={workspaceLabel}
        onCancelTitleEdit={cancelWorkflowNameEdit}
        onCenterSelectedNode={() => selectedNode ? centerNode(selectedNode) : undefined}
        onEditTitle={startWorkflowNameEdit}
        onFocusBranchResources={focusBranchResources}
        onCopySavedGraphLink={() => { void copySavedGraphLink(); }}
        onExportGraphSvg={() => exportGraphSvg({
          ontology: new Map(
            Array.from(securityPermissionByNodeId, ([nodeId, permission]) => [
              nodeId,
              permission.effectivePermission
            ])
          ),
          resource: new Map(
            Array.from(resourcePermissionByNodeId, ([nodeId, permission]) => [
              nodeId,
              permission.effectivePermission
            ])
          )
        })}
        onOpenSavedGraph={openSavedGraph}
        onOpenReview={openReviewIssues}
        onRedo={redoGraphChange}
        onResetSelectedNodePosition={resetSelectedNodePosition}
        onSaveLayoutSnapshot={saveLayoutSnapshot}
        onSaveTitle={saveWorkflowName}
        onTitleDraftChange={setWorkflowNameDraft}
        onUndo={undoGraphChange}
      />

      {notice ? (
        <Callout className="workflow-lineage-notice" intent="primary">
          <div className="workflow-lineage-notice-content">
            <span>{notice}</span>
            {graphShareFallbackUrl ? (
              <InputGroup
                aria-label={i18n.t("workflowLineage.graphActions.copyLink")}
                fill
                onFocus={(event) => event.currentTarget.select()}
                readOnly
                small
                value={graphShareFallbackUrl}
              />
            ) : null}
          </div>
          <Button
            aria-label={i18n.t("common.cancel")}
            icon="cross"
            minimal
            onClick={() => {
              setNotice(null);
              setGraphShareFallbackUrl(null);
            }}
            small
          />
        </Callout>
      ) : null}

      <main className={`workflow-lineage-shell${detailsPanelOpen ? "" : " left-collapsed"}${rightCollapsed ? " right-collapsed" : ""}${codeLineageSeed ? " code-lineage-mode" : ""}${presentationMode ? " presentation-mode" : ""}`}>
        {!codeLineageSeed && !presentationMode ? (
          <WorkflowLineageModeRail
            branchPanelOpen={!rightCollapsed}
            branchResourceCount={branchResources.length}
            detailsAvailable={Boolean(detailsNode)}
            detailsPanelOpen={detailsPanelOpen}
            i18n={i18n}
            marketplacePanelOpen={marketplacePanelOpen}
            searchActive={toolbarSearchOpen || Boolean(localQuery)}
            onBranchPanelToggle={() => {
              setActiveTab("graph");
              setMarketplacePanelOpen(false);
              setRightCollapsed((current) => !current);
            }}
            onDetailsPanelToggle={() => {
              if (!detailsNode) return;
              if (workshopPanelOpen && selectedNode?.kind === "workshop") {
                setPreviewCollapsed(true);
                setLeftCollapsed(false);
                return;
              }
              setLeftCollapsed((current) => !current);
            }}
            onGraphOpen={() => setActiveTab("graph")}
            onMarketplacePanelToggle={() => {
              setActiveTab("graph");
              if (marketplacePanelOpen) {
                setMarketplacePanelOpen(false);
                setRightCollapsed(true);
              } else {
                setMarketplacePanelOpen(true);
                setRightCollapsed(false);
              }
            }}
            onSearchOpen={() => {
              setActiveTab("graph");
              setToolbarSearchOpen(true);
            }}
          />
        ) : null}
        {!codeLineageSeed && detailsPanelOpen ? (
          <WorkflowLineageSidePanel
            branchLabel={branchLabel}
            i18n={i18n}
            deletingRelationshipId={relationshipDeletingId}
            projectId={currentProjectId}
            relationshipDraft={relationshipDraft}
            relationshipEditingEnabled={relationshipEditingEnabled}
            relationshipSaving={relationshipSaving}
            pinned={detailsPinned}
            relatedEdges={detailsRelatedEdges}
            resources={detailsResources}
            selectedNode={detailsNode}
            targetNodes={displayNodes.filter((node) => node.id !== detailsNode?.id)}
            onCollapsedChange={setLeftCollapsed}
            onDeleteRelationship={deleteRelationship}
            onPinnedChange={setDetailsPinned}
            onPreviewCollapsedChange={(collapsed) => {
              setPreviewCollapsed(collapsed);
              if (!collapsed && detailsNode?.kind === "workshop") setLeftCollapsed(true);
            }}
            onRelationshipDraftChange={setRelationshipDraft}
            onResourceSelect={selectResource}
            onSaveRelationship={saveRelationship}
            previewCollapsed={previewCollapsed}
          />
        ) : null}

        <section className={`workflow-lineage-graph-pane tab-${activeTab}${previewCollapsed ? " preview-collapsed" : ""}${workshopPanelOpen ? " workshop-open" : ""}${aipUsagePanelOpen && selectedAipUsageNodes.length ? " aip-usage-open" : ""}`}>
          {!codeLineageSeed ? <div className="workflow-lineage-graph-toolbar workflow-lineage-floating-ui">
            <WorkflowLineageCanvasToolbar
              automationTriggerAvailable={automationTriggerNodeIds.size > 0}
              automationTriggersVisible={automationTriggersVisible}
              dependencyScope={graphDependencyScope}
              dependencyScopeLabel={graphDependencyScopeLabel}
              hasSelection={Boolean(selectedNodeIds.length)}
              i18n={i18n}
              interactionMode={canvasInteractionMode}
              layoutMode={graphLayoutMode}
              layoutModeLabel={graphLayoutModeLabel}
              relationshipEditingEnabled={relationshipEditingEnabled && !loading}
              searchActive={toolbarSearchOpen || Boolean(localQuery)}
              selectedTextNodeId={selectedTextNodeId}
              settings={{
                aipUsageAvailable: Boolean(aipUsageNodes.length),
                aipUsagePanelOpen,
                previewCollapsed,
                onAipUsageToggle: () => setAipUsagePanelOpen((current) => !current),
                onFocusBranchResources: focusBranchResources,
                onOpenHistory: () => setActiveTab("history"),
                onOpenResources: openResourcesTab,
                onResetLayout: resetLayout,
                onTogglePreview: () => setPreviewCollapsed((current) => !current)
              }}
              onAddTextNode={addTextNode}
              onAutomationTriggersToggle={() => setAutomationTriggersVisible((current) => !current)}
              onDependencyScopeChange={setGraphDependencyScope}
              onFitGraph={() => fitGraphToView()}
              onInteractionModeChange={setCanvasInteractionMode}
              onLayoutModeChange={applyGraphLayout}
              onSearchToggle={() => setToolbarSearchOpen((current) => !current)}
            />
            {toolbarSearchOpen || localQuery ? (
              <Suspense fallback={null}><LazyWorkflowLineageResourceSearchPopover
                i18n={i18n}
                matchingNodes={hiddenMatchingNodes}
                query={localQuery}
                showAvailableResources={Boolean(hiddenNodeIds.length)}
                onClose={() => setToolbarSearchOpen(false)}
                onQueryChange={setLocalQuery}
                onRestoreNodes={restoreNodesToGraph}
              /></Suspense>
            ) : null}
          </div> : codeLineageVertices.length ? (
            <div className="workflow-lineage-code-toolbar workflow-lineage-floating-ui">
              <Button
                active={codeLineageVertexPanelOpen}
                aria-label={i18n.t("workflowLineage.codeLineage.addVertex")}
                ref={codeLineageAddVertexButtonRef}
                icon="plus"
                onClick={openCodeLineageVertexPanel}
                small
              >
                {i18n.t("workflowLineage.codeLineage.addVertex")}
              </Button>
            </div>
          ) : null}
          {activeTab === "graph" ? (
            <>
              <div
                className={`workflow-lineage-canvas-shell mode-${canvasInteractionMode}${panning ? " panning" : ""}`}
                ref={canvasRef}
                style={{
                  backgroundPosition: `${viewport.x}px ${viewport.y}px`,
                  backgroundSize: `${32 * viewport.zoom}px ${32 * viewport.zoom}px`
                }}
                onPointerCancel={finishCanvasPan}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={finishCanvasPan}
                onWheel={handleCanvasWheel}
              >
                {!codeLineageSeed && displayNodes.length > 0 ? (
                  <>
                  <WorkflowLineageOntologySelector
                    contexts={ontologyContexts}
                    i18n={i18n}
                    selectedOntologyId={effectiveOntologyId}
                    onSelect={setSelectedOntologyId}
                  />
                  <WorkflowLineageColorLegend
                    actionRuleAvailable={actionRuleAvailable}
                    aipUsageAvailable={Boolean(aipUsageNodes.length)}
                    availableMetadataColorModes={availableMetadataColorModes}
                    colorMode={graphColorMode}
                    colorModeLabel={graphColorModeLabel}
                    i18n={i18n}
                    items={activeColorLegendItems}
                    ontologyStatusAvailable={ontologyStatusAvailable}
                    securityPrincipalLabel={securityAnalysis.analysis
                      ? i18n.t("workflowLineage.security.viewingAs", {
                          user: securityAnalysis.analysis.principal.displayName
                        })
                      : undefined}
                    onAddCustomColorGroup={() => createColorGroup(
                      [],
                      workflowLineageCustomColorPalette[
                        customColorGroups.length % workflowLineageCustomColorPalette.length
                      ] ?? "#2d72d2"
                    )}
                    onColorGroupDragStart={handleColorGroupDragStart}
                    onColorModeChange={changeGraphColorMode}
                    onOpenSecurityAnalysis={() => {
                      if (graphColorMode !== "ontologyPermission" && graphColorMode !== "resourcePermission") return;
                      setPendingSecurityColorMode(graphColorMode);
                      securityAnalysis.openDialog();
                    }}
                  />
                  </>
                ) : null}
                {codeLineageSeed && codeLineageVertexPanelOpen ? (
                  <CodeLineageVertexPanel
                    dataConnection={data.dataConnection}
                    datasetName={codeLineageSeed.datasetName}
                    i18n={i18n}
                    resource={codeLineageSeed.resource}
                    selectedDataSourceId={selectedCodeLineageVertexId}
                    onAddDataSource={addCodeLineageDataSource}
                    onClose={closeCodeLineageVertexPanel}
                  />
                ) : null}
                {codeLineageSeed && selectedCodeLineageVertex && !codeLineageVertexPanelOpen ? (
                  <CodeLineageVertexDetails
                    i18n={i18n}
                    vertex={selectedCodeLineageVertex}
                    onClose={() => setSelectedCodeLineageVertexId(null)}
                    onOpenDataset={openCodeLineageDataset}
                    onRemove={() => removeCodeLineageDataSource(selectedCodeLineageVertex.id)}
                  />
                ) : null}
                {codeLineageSeed && codeLineageExpanded ? <CodeLineageGraphLegend i18n={i18n} /> : null}
                {!codeLineageSeed && !presentationMode && !rightCollapsed && marketplacePanelOpen ? (
                  <Suspense fallback={<div aria-busy="true" className="workflow-lineage-panel-loading" role="status" />}><LazyWorkflowLineageMarketplacePanel
                    currentProjectId={currentProjectId}
                    graphNodes={graphNodes}
                    hiddenNodeIdSet={hiddenNodeIdSet}
                    i18n={i18n}
                    onClose={() => {
                      setMarketplacePanelOpen(false);
                      setRightCollapsed(true);
                    }}
                    onGraphNodesSelect={updateGraphSelection}
                    onRestoreNodes={restoreNodesToGraph}
                  /></Suspense>
                ) : null}
                {!codeLineageSeed && !presentationMode && !rightCollapsed && !marketplacePanelOpen ? (
                  <aside className="workflow-lineage-branch-panel workflow-lineage-floating-ui">
                    <header>
                      <div>
                        <strong>{i18n.t("workflowLineage.resourcesOnBranch")}</strong>
                        <span>{i18n.t("workflowLineage.resourcesOnBranchSubtitle")}</span>
                      </div>
                      <Button
                        aria-label={i18n.t("workflowLineage.collapseResources")}
                        icon="cross"
                        minimal
                        onClick={() => setRightCollapsed(true)}
                        small
                        title={i18n.t("workflowLineage.collapseResources")}
                      />
                    </header>
                    <div className="workflow-lineage-branch-search-controls">
                      <InputGroup
                        aria-label={i18n.t("workflowLineage.branchSearch.placeholder")}
                        leftIcon="search"
                        onChange={(event) => setBranchResourceQuery(event.currentTarget.value)}
                        placeholder={i18n.t("workflowLineage.branchSearch.placeholder")}
                        small
                        value={branchResourceQuery}
                      />
                      {hiddenBranchResourceNodeIds.length ? (
                        <Button
                          icon="plus"
                          intent="primary"
                          onClick={() => restoreNodesToGraph(hiddenBranchResourceNodeIds)}
                          outlined
                          small
                        >
                          {i18n.t("workflowLineage.branchSearch.addAllModified", { count: i18n.number(hiddenBranchResourceNodeIds.length) })}
                        </Button>
                      ) : null}
                    </div>
                    <div className="workflow-lineage-resource-list">
                      {branchPanelResources.map((resource) => {
                        const resourceNodeId = branchResourceNodeId(resource.id);
                        const hidden = hiddenNodeIdSet.has(resourceNodeId);
                        return (
                          <article className={`workflow-lineage-branch-search-result ${resource.status}`} key={resource.id}>
                            <button className="workflow-lineage-resource-card" type="button" onClick={() => hidden ? restoreNodesToGraph([resourceNodeId]) : selectResource(resource)}>
                              <span>
                                <Icon icon="git-branch" />
                                <strong>{resource.name}</strong>
                              </span>
                              <small>{resource.kind} - {resource.change}</small>
                              <p>{resource.summary}</p>
                            </button>
                            <Button icon={hidden ? "plus" : "locate"} onClick={() => hidden ? restoreNodesToGraph([resourceNodeId]) : selectResource(resource)} outlined small>
                              {i18n.t(hidden ? "workflowLineage.branchSearch.addToGraph" : "workflowLineage.branchSearch.viewOnGraph")}
                            </Button>
                          </article>
                        );
                      })}
                      {!branchPanelResources.length ? <div className="workflow-lineage-empty compact"><Icon icon="search" /><strong>{i18n.t("workflowLineage.noResources")}</strong></div> : null}
                    </div>
                  </aside>
                ) : null}
                {!codeLineageSeed && selectedNodes.length > 1 ? (
                  <WorkflowLineageSelectionSummary
                    i18n={i18n}
                    nodes={selectedNodes}
                    onClear={() => {
                      setSingleNodeSelection("");
                      onSelect(null);
                    }}
                    onRemove={() => removeNodesFromGraph(selectedNodeIds)}
                    onDeleteResources={selectedNodesSupportBulkDelete
                      ? () => { void bulkDelete.openDialog(selectedOntologyObjectTypeIds, selectedOntologyActionTypeIds); }
                      : undefined}
                    onPublishWorkshop={selectedNodesSupportBulkPublish
                      ? () => bulkPublish.openDialog(selectedWorkshopPublishCandidates)
                      : undefined}
                    onUpdateActionCriteria={selectedNodesSupportBulkActionCriteria
                      ? () => bulkActionCriteria.openDialog(selectedActionCriteriaCandidates)
                      : undefined}
                    onUpgradeFunctions={selectedNodesSupportBulkFunctionUpgrade
                      ? () => bulkFunctionUpgrade.openDialog(selectedFunctionUpgradeCandidates)
                      : undefined}
                    onUpgradeWorkshopFunctions={selectedNodesSupportBulkWorkshopFunctionUpgrade
                      ? () => bulkWorkshopFunctionUpgrade.openDialog(selectedWorkshopFunctionUpgradeCandidates)
                      : undefined}
                    onReplaceModels={selectedNodesSupportBulkModelReplacement
                      ? () => { void bulkModelReplacement.openDialog(selectedModelReplacementCandidates); }
                      : undefined}
                  />
                ) : null}
                <div
                  className="workflow-lineage-canvas-world"
                  style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
                >
                  <div className="workflow-lineage-canvas" style={{ width: canvasBounds.width, height: canvasBounds.height }}>
                    <svg
                      className="workflow-lineage-edges"
                      viewBox={`${canvasBounds.minX} ${canvasBounds.minY} ${canvasBounds.width} ${canvasBounds.height}`}
                      style={{
                        left: canvasBounds.minX,
                        top: canvasBounds.minY,
                        width: canvasBounds.width,
                        height: canvasBounds.height
                      }}
                      aria-hidden
                    >
                      {automationGraph.edges.map((edge) => {
                        const from = nodeById.get(edge.from);
                        const to = nodeById.get(edge.to);
                        if (!from || !to) return null;
                        const selected = selectedNodeIdSet.has(edge.from) || selectedNodeIdSet.has(edge.to);
                        const label = edgeLabelPosition(from, to);
                        return (
                          <g className={`workflow-lineage-edge ${edge.branchState ?? "live"} ${selected ? "selected" : ""}`} key={edge.id}>
                            <path d={edgePath(from, to)} />
                            {edge.label ? (
                              <text x={label.x} y={label.y}>{edge.label}</text>
                            ) : null}
                          </g>
                        );
                      })}
                    </svg>
                    {automationGraph.nodes.map((node) => {
                      const selected = selectedNodeIdSet.has(node.id);
                      const related = selected || connectedNodeIds.has(node.id);
                      const branchResourceCount = resourceCountByNodeId.get(node.id) ?? 0;
                      const metrics = relationMetricsByNodeId.get(node.id) ?? { upstream: 0, downstream: 0, resources: 0 };
                      const dependencyGroups = dependencyGroupsByNodeId.get(node.id) ?? [];
                      const statusLabel = i18n.t(statusLabels[node.status]);
                      const diagnostic = node.provenance.diagnostics?.[0];
                      const issueLabel = diagnostic ? `${statusLabel}: ${diagnostic}` : statusLabel;
                      const aipUsage = workflowLineageAipUsage(node);
                      const aipUsageValue = aipUsage
                        ? workflowLineageAipUsageValue(aipUsage, activeAipUsageMetric, aipUsageOutcome)
                        : 0;
                      const aipUsageAccent = (graphColorMode === "modelRequests" || graphColorMode === "tokenUsage") && aipUsage
                        ? workflowLineageAipUsageAccent(aipUsageValue, maxAipUsageValue, aipUsageOutcome)
                        : undefined;
                      const ontologyStatusAccent = graphColorMode === "ontologyStatus"
                        ? workflowLineageNodeAccent(node, graphColorMode)
                        : undefined;
                      const actionRuleAccent = graphColorMode === "actionRule"
                        ? workflowLineageNodeAccent(node, graphColorMode)
                        : undefined;
                      const metadataColorAccent = workflowLineageMetadataColorModes.includes(
                        graphColorMode as WorkflowLineageMetadataColorMode
                      )
                        ? workflowLineageNodeAccent(node, graphColorMode)
                        : undefined;
                      const ontologyPermissionAccent = graphColorMode === "ontologyPermission"
                        ? workflowLineageOntologyPermissionAccent(
                            securityPermissionByNodeId.get(node.id)?.effectivePermission ?? null
                          )
                        : undefined;
                      const resourcePermissionAccent = graphColorMode === "resourcePermission"
                        ? workflowLineageResourcePermissionAccent(
                            resourcePermissionByNodeId.get(node.id)?.effectivePermission ?? null
                          )
                        : undefined;
                      const customColorAccent = graphColorMode === "custom"
                        ? customColorGroupByNodeId.get(node.id)?.color
                        : undefined;
                      const nodeAccent = aipUsageAccent
                        ?? ontologyStatusAccent
                        ?? actionRuleAccent
                        ?? metadataColorAccent
                        ?? ontologyPermissionAccent
                        ?? resourcePermissionAccent
                        ?? customColorAccent
                        ?? workflowLineageNodeAccent(node, graphColorMode);
                      const nodeOntology = workflowLineageNodeOntologyContext(node);
                      const crossOntology = workflowLineageNodeIsCrossOntology(
                        node,
                        effectiveOntologyId || null
                      );
                      const foreignOntologyLabel = ontologyContexts.find((context) =>
                        context.id === nodeOntology?.id
                      )?.name ?? nodeOntology?.name ?? nodeOntology?.id ?? "";
                      return (
                        <div
                          className={[
                            "workflow-lineage-node",
                            node.kind,
                            node.status,
                            node.branchState,
                            `color-mode-${graphColorMode}`,
                            selected ? "selected" : "",
                            related ? "related" : "",
                            crossOntology ? "cross-ontology" : "",
                            draggingNodeId === node.id ? "dragging" : ""
                          ].filter(Boolean).join(" ")}
                          data-node-id={node.id}
                          key={node.id}
                          onClick={(event) => handleNodeClick(event, node)}
                          onContextMenu={(event) => openNodeColorContextMenu(event, node.id)}
                          onDragOver={(event) => {
                            if (event.dataTransfer.types.includes(WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE)) {
                              event.preventDefault();
                              event.dataTransfer.dropEffect = "copy";
                            }
                          }}
                          onDrop={(event) => handleNodeColorDrop(event, node.id)}
                          onDoubleClick={() => {
                            if (node.kind === "workshop") {
                              setSingleNodeSelection(node.id);
                              setLeftCollapsed(true);
                              setPreviewCollapsed(false);
                              return;
                            }
                            centerNode(node);
                          }}
                          onPointerCancel={(event) => finishNodeDrag(event, node)}
                          onPointerDown={(event) => handleNodePointerDown(event, node)}
                          onPointerMove={handleNodePointerMove}
                          onPointerUp={(event) => finishNodeDrag(event, node)}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            selectNode(node);
                          }}
                          role="button"
                          style={{
                            left: node.x,
                            top: node.y,
                            borderLeftColor: nodeAccent,
                            "--workflow-lineage-node-accent": nodeAccent
                          } as CSSProperties}
                          tabIndex={0}
                          title={node.label}
                        >
                          {node.kind !== "source" ? <span className="workflow-lineage-node-port in" aria-hidden /> : null}
                          {node.kind !== "output" ? <span className="workflow-lineage-node-port out" aria-hidden /> : null}
                          <span className="workflow-lineage-node-header">
                            <span className="workflow-lineage-node-icon"><Icon icon={node.icon as never} /></span>
                            <strong title={node.label}>{compact(node.label, 25)}</strong>
                            <span className="workflow-lineage-node-flags">
                              {node.status === "partial" || node.status === "blocked" ? (
                                <span aria-label={issueLabel} className="workflow-lineage-node-warning" title={issueLabel}>
                                  <Icon icon="warning-sign" />
                                </span>
                              ) : null}
                              {crossOntology ? (
                                <span
                                  aria-label={i18n.t("workflowLineage.ontology.foreign", {
                                    ontology: foreignOntologyLabel
                                  })}
                                  className="workflow-lineage-node-ontology-warning"
                                  title={i18n.t("workflowLineage.ontology.foreign", {
                                    ontology: foreignOntologyLabel
                                  })}
                                >
                                  <Icon icon="warning-sign" />
                                </span>
                              ) : null}
                              {branchResourceCount ? (
                                <span
                                  aria-label={`${i18n.t("workflowLineage.resourcesOnBranch")}: ${i18n.number(branchResourceCount)}`}
                                  className="workflow-lineage-node-resource-badge"
                                  title={`${i18n.t("workflowLineage.resourcesOnBranch")}: ${i18n.number(branchResourceCount)}`}
                                >
                                  <Icon icon="git-branch" />
                                  {i18n.number(branchResourceCount)}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span className="workflow-lineage-node-copy">
                            <small>{compact(node.subtitle, 34)}</small>
                          </span>
                          <span className="workflow-lineage-node-metrics">
                            {aipUsage ? <span aria-label={`${graphColorModeLabel}: ${i18n.number(aipUsageValue)}`} className="workflow-lineage-node-aip-usage" title={`${graphColorModeLabel}: ${i18n.number(aipUsageValue)}`}><Icon icon={activeAipUsageMetric === "token_usage" ? "numerical" : "predictive-analysis"} />{i18n.number(aipUsageValue)}</span> : null}
                            {dependencyGroups.map((group) => {
                              const kindLabel = i18n.t(`workflowLineage.kind.${group.kind}` as MessageKey);
                              const actionLabel = i18n.t(
                                group.expanded
                                  ? "workflowLineage.dependency.hide"
                                  : "workflowLineage.dependency.show",
                                {
                                  count: i18n.number(group.count),
                                  kind: kindLabel
                                }
                              );
                              return (
                                <Button
                                  active={group.expanded}
                                  aria-label={actionLabel}
                                  aria-pressed={group.expanded}
                                  className="workflow-lineage-node-dependency"
                                  icon={group.icon as never}
                                  key={group.id}
                                  minimal
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    toggleDependencyGroup(group);
                                  }}
                                  onDoubleClick={(event) => event.stopPropagation()}
                                  onPointerDown={(event) => event.stopPropagation()}
                                  small
                                  text={i18n.number(group.count)}
                                  title={actionLabel}
                                />
                              );
                            })}
                            <span aria-label={`${i18n.t("workflowLineage.detail.resources")}: ${i18n.number(metrics.resources)}`} title={`${i18n.t("workflowLineage.detail.resources")}: ${i18n.number(metrics.resources)}`}><Icon icon="git-branch" />{i18n.number(metrics.resources)}</span>
                          </span>
                        </div>
                      );
                    })}
                    {!codeLineageSeed ? textNodes.map((node) => (
                      <WorkflowLineageTextNodeCard
                        draft={editingTextNodeId === node.id ? textNodeDraft : node.markdown}
                        editing={editingTextNodeId === node.id}
                        i18n={i18n}
                        key={node.id}
                        node={node}
                        selected={selectedTextNodeId === node.id}
                        onCancel={() => {
                          setEditingTextNodeId(null);
                          setTextNodeDraft("");
                        }}
                        onContextMenu={(event) => openTextNodeContextMenu(event, node.id)}
                        onDoubleClick={() => startEditingTextNode(node)}
                        onDragOver={(event) => {
                          if (event.dataTransfer.types.includes(WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE)) {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "copy";
                          }
                        }}
                        onDrop={(event) => handleNodeColorDrop(event, node.id)}
                        onDraftChange={setTextNodeDraft}
                        onPointerDown={(event) => handleTextNodePointerDown(event, node)}
                        onPointerMove={handleTextNodePointerMove}
                        onPointerUp={finishTextNodeDrag}
                        onResizeCommit={(element) => commitTextNodeResize(node.id, element)}
                        onSave={saveTextNodeEdit}
                      />
                    )) : null}
                    {codeLineageSeed ? (
                      <CodeLineageCanvasVertices
                        expanded={codeLineageExpanded}
                        i18n={i18n}
                        selectedVertexId={selectedCodeLineageVertexId}
                        vertices={codeLineageVertices}
                        onOpenDataset={openCodeLineageDataset}
                        onSelect={selectCodeLineageVertex}
                      />
                    ) : null}
                  </div>
                </div>
                {textNodeContextMenu ? (
                  <WorkflowLineageTextNodeContextMenu
                    customColorGroups={customColorGroups}
                    i18n={i18n}
                    left={textNodeContextMenu.left}
                    nodeId={textNodeContextMenu.nodeId}
                    top={textNodeContextMenu.top}
                    onAssignColorGroup={(nodeId, groupId) => assignNodesToGroup([nodeId], groupId)}
                    onClearColor={(nodeId) => clearNodeColors([nodeId])}
                    onCreateColorGroup={(nodeId, color) => createColorGroup([nodeId], color)}
                    onDelete={() => deleteTextNode(textNodeContextMenu.nodeId)}
                    onEdit={() => {
                      const node = textNodes.find((candidate) => candidate.id === textNodeContextMenu.nodeId);
                      if (node) startEditingTextNode(node);
                    }}
                  />
                ) : null}
                {nodeColorContextMenu ? (
                  <Suspense fallback={null}><LazyWorkflowLineageNodeColorMenu
                    context={nodeColorContextMenu}
                    customColorGroups={customColorGroups}
                    i18n={i18n}
                    onAssign={assignNodesToGroup}
                    onClear={clearNodeColors}
                    onCreate={createColorGroup}
                  /></Suspense>
                ) : null}
                {canvasSelectionRect ? (
                  <div
                    aria-hidden
                    className="workflow-lineage-selection-rect"
                    style={canvasSelectionRect}
                  />
                ) : null}
                <div className="workflow-lineage-zoom-tools workflow-lineage-floating-ui">
                  <Button aria-label={i18n.t("workflowLineage.zoomIn")} icon="zoom-in" onClick={() => zoomBy(1.15)} small title={i18n.t("workflowLineage.zoomIn")} />
                  <Button aria-label={i18n.t("workflowLineage.zoomOut")} icon="zoom-out" onClick={() => zoomBy(1 / 1.15)} small title={i18n.t("workflowLineage.zoomOut")} />
                  {!codeLineageSeed ? <Button aria-label={i18n.t("workflowLineage.zoomToFit")} icon="zoom-to-fit" onClick={() => fitGraphToView()} small title={i18n.t("workflowLineage.zoomToFit")} /> : null}
                  {!codeLineageSeed ? (
                    <WorkflowLineagePresentationTool
                      activeFrameId={activePresentationFrameId}
                      busy={presentationSaving || graphSaving}
                      frameNameDraft={frameNameDraft}
                      frames={presentationFrames}
                      graphSaved={graphSaved}
                      i18n={i18n}
                      presentationMode={presentationMode}
                      renamingFrameId={renamingFrameId}
                      onApply={applyPresentationFrame}
                      onCreate={() => { void createPresentationFrame(); }}
                      onDelete={(frameId) => { void removePresentationFrame(frameId); }}
                      onFrameNameDraftChange={setFrameNameDraft}
                      onExit={exitPresentationMode}
                      onRenameCancel={() => setRenamingFrameId(null)}
                      onRenameSave={() => { void savePresentationFrameName(); }}
                      onRenameStart={startRenamingPresentationFrame}
                    />
                  ) : null}
                </div>
                {codeLineageSeed && !codeLineageVertices.length ? (
                  <div className="workflow-lineage-code-empty" onPointerDown={(event) => event.stopPropagation()}>
                    <Icon icon="graph" />
                    <strong>{i18n.t("workflowLineage.codeLineage.emptyTitle")}</strong>
                    <div>
                      <Button
                        ref={codeLineageAddVertexButtonRef}
                        intent="primary"
                        icon="plus"
                        onClick={(event) => {
                          event.stopPropagation();
                          openCodeLineageVertexPanel();
                        }}
                        small
                      >
                        {i18n.t("workflowLineage.codeLineage.addVertex")}
                      </Button>
                    </div>
                  </div>
                ) : !codeLineageSeed && !graphMemberNodes.length ? (
                  <div className="workflow-lineage-empty workflow-lineage-empty-graph" onPointerDown={(event) => event.stopPropagation()}>
                    <Icon icon={loading ? "refresh" : "diagram-tree"} />
                    <strong>{i18n.t(loading
                      ? "workflowLineage.emptyGraph.loadingTitle"
                      : "workflowLineage.emptyGraph.title")}</strong>
                    <p>{i18n.t(loading
                      ? "workflowLineage.emptyGraph.loadingDescription"
                      : "workflowLineage.emptyGraph.description")}</p>
                    <Button
                      disabled={loading}
                      icon="plus"
                      intent="primary"
                      onClick={(event) => {
                        event.stopPropagation();
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        setToolbarSearchOpen(true);
                      }}
                    >
                      {i18n.t("workflowLineage.emptyGraph.addResources")}
                    </Button>
                  </div>
                ) : !visibleNodes.length ? (
                  <div className="workflow-lineage-empty">
                    <Icon icon="search" />
                    <strong>{i18n.t("workflowLineage.noMatches")}</strong>
                  </div>
                ) : null}
              </div>
              {!codeLineageSeed && aipUsagePanelOpen && selectedAipUsageNodes.length ? (
                <WorkflowLineageAipUsagePanel
                  i18n={i18n}
                  metric={graphColorMode === "tokenUsage" ? "token_usage" : "model_requests"}
                  nodes={selectedAipUsageNodes}
                  outcome={aipUsageOutcome}
                  onClose={() => setAipUsagePanelOpen(false)}
                  onMetricChange={(metric) => {
                    const mode: WorkflowLineageGraphColorMode = metric === "token_usage" ? "tokenUsage" : "modelRequests";
                    if (mode !== graphColorMode) recordGraphChange();
                    setGraphColorMode(mode);
                  }}
                  onOutcomeChange={setAipUsageOutcome}
                />
              ) : null}
              {!codeLineageSeed && !presentationMode ? <WorkflowLineagePreviewDock
                branchLabel={branchLabel}
                collapsed={previewCollapsed}
                graphNodes={graphNodes}
                i18n={i18n}
                projectId={currentProjectId}
                relatedEdges={relatedEdges}
                previewTable={selectedPreviewTable}
                resources={selectedResources}
                selectedNode={selectedNode}
                selectedNodeIds={selectedNodeIds}
                workshopPreviewNode={workshopPreviewNode}
                onCollapsedChange={setPreviewCollapsed}
                onGraphNodesSelect={(nodeIds) => {
                  if (!nodeIds.length) return;
                  updateGraphSelection(nodeIds);
                  const node = nodeById.get(nodeIds.at(-1)!);
                  if (node) centerNode(node);
                }}
                onOpenSqlStudioTable={openSqlStudioTable}
                onResourceSelect={selectResource}
              /> : null}
            </>
          ) : activeTab === "resources" ? (
            <div className="workflow-lineage-resources-table">
              {visibleResources.map((resource) => (
                <button className="workflow-lineage-resource-row" key={resource.id} type="button" onClick={() => selectResource(resource)}>
                  <span><Icon icon="document" />{resource.name}</span>
                  <small>{resource.kind}</small>
                  <Tag minimal intent={statusIntent(resource.status)} className={resource.status}>{i18n.t(statusLabels[resource.status])}</Tag>
                  <em>{resource.change}</em>
                  <time>{formatTime(resource.updatedAt, i18n)}</time>
                </button>
              ))}
              {!visibleResources.length ? <div className="workflow-lineage-empty"><Icon icon="search" /><strong>{i18n.t("workflowLineage.noResources")}</strong></div> : null}
            </div>
          ) : (
            <div className="workflow-lineage-history">
              <Suspense fallback={<div aria-busy="true" className="workflow-lineage-panel-loading" role="status" />}>
                <LazyWorkflowLineageRunHistoryPanel i18n={i18n} projectId={currentProjectId} selectedNode={selectedNode} />
              </Suspense>
              <section className="workflow-lineage-graph-history" aria-label={i18n.t("workflowLineage.graphHistory.title")}>
                <header><strong>{i18n.t("workflowLineage.graphHistory.title")}</strong><small>{i18n.t("workflowLineage.graphHistory.description")}</small></header>
                {(lineage?.history ?? []).map((item) => (
                  <article key={item.id}>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                    <Tag minimal intent={statusIntent(item.status)}>{i18n.t(statusLabels[item.status])}</Tag>
                  </article>
                ))}
              </section>
            </div>
          )}
        </section>

      </main>
    </section>
  );
}

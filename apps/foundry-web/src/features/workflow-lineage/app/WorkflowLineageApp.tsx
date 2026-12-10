import {
  workflowLineageActionRule,
  workflowLineageAipUsageAccent,
  workflowLineageNodeAccent,
  workflowLineageOntologyPermissionAccent,
  workflowLineageResourcePermissionAccent,
  workflowLineageOntologyStatus
} from "../controllers/WorkflowLineageControllerUtils";
import { useWorkflowLineageController } from "../controllers/useWorkflowLineageController";
import { WorkflowLineageLoading } from "../loading/WorkflowLineageLoading";
import { useWorkflowLineageSecurityAnalysis } from "../security/useWorkflowLineageSecurityAnalysis";
import { WorkflowLineageColorLegend } from "../graph/color/WorkflowLineageColorLegend";
import { CodeLineageToolbar, CodeLineageToolRail } from "../panels/CodeLineageControls";
import { WorkflowLineageDatasetDetails, type WorkflowLineageDatasetPanel } from "../panels/WorkflowLineageDatasetDetails";
import { workflowLineageRelatedArtifacts } from "../domain/WorkflowLineageArtifactRelations";
import { workflowLineageFlowEdgeIds } from "../domain/WorkflowLineageImpact";
import { WorkflowLineageBranchResourcesPanel, WorkflowLineageResourcesTable } from "../panels/WorkflowLineageResourceLists";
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
import { Button, Callout, Icon, InputGroup } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {
  useEffect,
  useLayoutEffect,
  lazy,
  Suspense,
  useMemo,
  useRef,
  useState,
  type CSSProperties
} from "react";
import type {
  WorkflowLineageGraphColorMode,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import type { MessageKey } from "../../../i18n";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { FileExplorerRecord, FoundryData, SectionId, Selection } from "../../../shared/types";
import "../../../styles/workflow-lineage.css";

import { edgeLabelPosition, edgePath } from "../domain/WorkflowLineageModel";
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
import { WorkflowLineageNodeCardContent } from "../graph/canvas/WorkflowLineageNodeCardContent";
import { WorkflowLineageModeRail } from "../panels/WorkflowLineageModeRail";
import { useWorkflowLineageDatasetSearch } from "../controllers/useWorkflowLineageDatasetSearch";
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

const datasetLineageColors: Partial<Record<WorkflowLineageNode["kind"], string>> = {
  source: "var(--code-lineage-source)",
  sync: "var(--dataset-lineage-pipeline)",
  output: "var(--code-lineage-dataset)",
  ontology: "var(--dataset-lineage-object)",
  workshop: "var(--dataset-lineage-workshop)"
};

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
  authSession,
  projectContext,
  query,
  selection,
  onNavigate,
  onOpenOntologyProposal,
  onSelect
}: {
  data: FoundryData;
  authSession?: PlatformAuthSessionResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onOpenOntologyProposal: (draftId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const controller = useWorkflowLineageController({ data, projectContext, query, selection, onNavigate, onOpenOntologyProposal, onSelect });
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
    setHiddenNodeIds,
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
    codeLineageExpanded,
    selectedCodeLineageVertex,
    draggingNodeId,
    panning,
    canvasSelectionRect,
    canvasRef,
    codeLineage
  } = workspace;
  const {
    nodes,
    branchResources,
    workflowName,
    workflowAudit,
    workflowDisplayName,
    workflowTitleEditable,
    canSaveGraph,
    artifactViewActive,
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
    selectedOntologyObjectTypeBindings,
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
    openHistoryFromHome,
    openResourceFromHome,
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
  const [datasetPanel, setDatasetPanel] = useState<WorkflowLineageDatasetPanel>("properties");
  const [flowAnimationEnabled, setFlowAnimationEnabled] = useState(true);
  const ontologyStatusAvailable = graphMemberNodes.some((node) => workflowLineageOntologyStatus(node) !== null);
  const hasCanvasAnnotations = !codeLineageSeed && textNodes.length > 0;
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
  const [impactPanelRequest, setImpactPanelRequest] = useState(0);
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
  const flowEdgeIds = useMemo(() => workflowLineageFlowEdgeIds(
    automationGraph.edges,
    flowAnimationEnabled ? selectedNodeIds : []
  ), [automationGraph.edges, flowAnimationEnabled, selectedNodeIds]);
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
    if (artifactViewActive && graphColorMode === "nodeType") {
      return graphColorLegendItems.map((item) => ({
        ...item,
        color: datasetLineageColors[item.value as WorkflowLineageNode["kind"]] ?? item.color
      }));
    }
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
  }, [artifactViewActive, graphColorLegendItems, graphColorMode, graphMemberNodeIdSet, i18n, securityAnalysis.analysis]);
  const { detailsPanelOpen, workshopPanelOpen } = workflowLineagePanelVisibility({
    leftCollapsed,
    presentationMode,
    previewCollapsed,
    selectedNodeKind: detailsNode?.kind,
    workshopPreviewAvailable: Boolean(workshopPreviewNode)
  });
  const datasetDetail = artifactViewActive && detailsNode?.artifact?.resourceType === "dataset" ? detailsNode : null;
  const graphActive = activeTab === "graph";
  const datasetDetailsOpen = Boolean(datasetDetail && detailsPanelOpen && rightCollapsed && graphActive);
  const publishedEdges = lineage?.edges ?? graphEdges;
  const relatedArtifacts = useMemo(() => workflowLineageRelatedArtifacts(datasetDetail, publishedEdges, nodeById),
    [datasetDetail, nodeById, publishedEdges]);
  const datasetBuild = datasetDetail?.artifact?.publication;
  const datasetProducer = relatedArtifacts.find((artifact) => artifact.type === "pipeline");
  const datasetSchedulesAvailable = datasetBuild?.dataBranchName === "main"
    && Boolean(datasetBuild.outputId && datasetProducer?.node.resourceId);
  const supportedDatasetPanel = ((datasetPanel === "build" && !datasetBuild)
    || (datasetPanel === "schedules" && !datasetSchedulesAvailable)) ? "properties" : datasetPanel;
  const activeDatasetPanel = datasetDetailsOpen ? supportedDatasetPanel : null;
  const selectionDetailsOpen = graphActive && detailsPanelOpen && !datasetDetail;
  const branchPanelOpen = graphActive && !rightCollapsed && !marketplacePanelOpen;
  const marketplaceOpen = graphActive && !rightCollapsed && marketplacePanelOpen;
  const searchActive = graphActive && (toolbarSearchOpen || Boolean(localQuery));
  const datasetSearch = useWorkflowLineageDatasetSearch(
    searchActive && !codeLineageSeed && !presentationMode ? currentProjectId : null,
    localQuery
  );
  const codePanelsVisible = graphActive && !presentationMode;
  const inspectorOpen = codeLineageSeed
    ? codePanelsVisible && (codeLineageVertexPanelOpen || codeLineage.detailsPanelOpen)
    : selectionDetailsOpen || datasetDetailsOpen;

  function toggleDatasetPanel(panel: WorkflowLineageDatasetPanel) {
    setActiveTab("graph");
    setMarketplacePanelOpen(false);
    setRightCollapsed(true);
    setLeftCollapsed(activeDatasetPanel === panel);
    setDatasetPanel(panel);
  }

  function showBranchResources() {
    setMarketplacePanelOpen(false);
    focusBranchResources();
  }

  function closeGraphSearch() {
    setToolbarSearchOpen(false);
    setLocalQuery("");
  }

  function toggleGraphSearch() {
    setActiveTab("graph");
    if (searchActive) closeGraphSearch();
    else setToolbarSearchOpen(true);
  }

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

  function saveCodeLineageView() {
    if (!codeLineage.vertices.length) return;
    setNotice(i18n.t(codeLineage.saveLayout()
      ? "workflowLineage.notice.savedLocally"
      : "workflowLineage.notice.graphSaveFailed"));
  }

  function openSavedCodeLineageView() {
    setNotice(i18n.t(codeLineage.openSavedLayout()
      ? "workflowLineage.notice.graphOpened"
      : "workflowLineage.noResources"));
  }

  const codeFitKey = codeLineageSeed && codeLineage.vertices.length && !codeLineage.vertexPanelOpen
    ? `${codeLineageSeed.resource.resourceId}:${codeLineage.vertices.length}:${codeLineage.expanded}:${Boolean(codeLineage.selectedVertexId)}:${codeLineage.detailsPanelOpen}`
    : "";
  const lastCodeFitKey = useRef("");
  useLayoutEffect(() => {
    if (lastCodeFitKey.current === codeFitKey) return;
    lastCodeFitKey.current = codeFitKey;
    if (codeFitKey) fitGraphToView();
  }, [codeFitKey, fitGraphToView]);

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
        actorKey={authSession?.user?.userId && authSession.session?.organizationId && authSession.session.spaceId ? JSON.stringify([authSession.session.organizationId, authSession.session.spaceId, authSession.user.userId]) : null}
        available={Boolean(workflowSettings?.updatedBy || workflowSettings?.graph)}
        currentProjectId={currentProjectId}
        i18n={i18n}
        loading={loading}
        nodes={nodes}
        edges={lineage?.edges ?? []}
        workshopApps={workshopLanding.apps}
        workshopAppsLoading={workshopLanding.loading}
        workshopAppsFailed={workshopLanding.failed}
        onRetryWorkshopApps={workshopLanding.retry}
        notice={notice}
        title={workflowName}
        workspaceLabel={workspaceLabel}
        onNewWorkflow={() => { void startNewWorkflowFromHome(); }}
        onNoticeDismiss={() => setNotice(null)}
        onOpenGraph={() => { void openGraphFromHome(); }}
        onOpenHistory={openHistoryFromHome}
        onOpenResource={(node) => { void openResourceFromHome(node.id); }}
        onOpenWorkshop={openWorkshopFromHome}
      />
    );
  }

  return (
    <section className={`workflow-lineage-app workflow-lineage-official${loading ? " is-loading" : ""}`} aria-busy={loading} aria-label={i18n.t("workflowLineage.title")}>
      {loading ? <WorkflowLineageLoading label={`${i18n.t("common.loading")} ${i18n.t("workflowLineage.title")}`} /> : null}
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
        codeLineageActions={codeLineageSeed ? {
          flowAnimationEnabled,
          hasNodes: codeLineage.vertices.length > 0,
          savedLayoutAvailable: codeLineage.savedLayoutAvailable,
          onFit: () => fitGraphToView(),
          onFlowAnimationToggle: () => setFlowAnimationEnabled((enabled) => !enabled),
          onOpenDataset: openCodeLineageDataset,
          onOpenSavedLayout: openSavedCodeLineageView,
          onSaveLayout: saveCodeLineageView
        } : undefined}
        codeLineageMode={Boolean(codeLineageSeed)}
        artifactViewActive={artifactViewActive}
        graphReadOnly={!canSaveGraph}
        historyMode={activeTab === "history"}
        titleEditable={workflowTitleEditable}
        editingTitle={workflowNameEditing}
        graphSaving={graphSaving}
        i18n={i18n}
        loading={loading}
        nodePositions={nodePositions}
        savingTitle={workflowNameSaving}
        savedGraphAvailable={Boolean(workflowSettings?.graph)}
        selectedNode={selectedNode ?? null}
        shareCopied={graphShareCopied}
        title={workflowDisplayName}
        titleAudit={workflowAudit}
        titleDraft={workflowNameDraft}
        workspaceLabel={workspaceLabel}
        onCancelTitleEdit={cancelWorkflowNameEdit}
        onCenterSelectedNode={() => selectedNode ? centerNode(selectedNode) : undefined}
        onEditTitle={startWorkflowNameEdit}
        onFocusBranchResources={showBranchResources}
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
        onOpenReview={() => {
          setMarketplacePanelOpen(false);
          openReviewIssues();
        }}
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

      <main className={`workflow-lineage-shell${inspectorOpen ? " inspector-open" : ""}${rightCollapsed ? " right-collapsed" : ""}${codeLineageSeed ? " code-lineage-mode" : ""}${codeLineageSeed && !codeLineage.colorNodes ? " code-lineage-uncolored" : ""}${artifactViewActive ? " dataset-lineage-mode" : ""}${presentationMode ? " presentation-mode" : ""}`}>
        {codeLineageSeed && !presentationMode ? <CodeLineageToolRail graph={codeLineage} i18n={i18n} /> : null}
        {!codeLineageSeed && !presentationMode ? (
          <WorkflowLineageModeRail
            datasetTools={datasetDetail ? {
              activePanel: activeDatasetPanel,
              buildAvailable: Boolean(datasetBuild),
              relatedCount: relatedArtifacts.length,
              schedulesAvailable: datasetSchedulesAvailable,
              onToggle: toggleDatasetPanel
            } : undefined}
            branchPanelOpen={branchPanelOpen}
            branchResourceCount={branchResources.length}
            detailsAvailable={Boolean(detailsNode)}
            detailsPanelOpen={activeDatasetPanel === "properties" || selectionDetailsOpen}
            graphActive={graphActive}
            i18n={i18n}
            marketplacePanelOpen={marketplaceOpen}
            searchActive={searchActive}
            securityAvailable={Boolean(currentProjectId)}
            securityOpen={securityAnalysis.open}
            onBranchPanelToggle={() => {
              setActiveTab("graph");
              setRightCollapsed(branchPanelOpen);
              setMarketplacePanelOpen(false);
            }}
            onCollapsePanels={() => {
              closeGraphSearch();
              setLeftCollapsed(true);
              setRightCollapsed(true);
              setMarketplacePanelOpen(false);
            }}
            onDetailsPanelToggle={() => {
              if (!detailsNode) return;
              setActiveTab("graph");
              if (datasetDetail) {
                toggleDatasetPanel("properties");
                return;
              }
              if (workshopPanelOpen && detailsNode.kind === "workshop") setPreviewCollapsed(true);
              setRightCollapsed(true);
              setMarketplacePanelOpen(false);
              setLeftCollapsed(selectionDetailsOpen);
            }}
            onGraphOpen={() => setActiveTab("graph")}
            onMarketplacePanelToggle={() => {
              setActiveTab("graph");
              setMarketplacePanelOpen(!marketplaceOpen);
              setRightCollapsed(marketplaceOpen);
            }}
            onSearchToggle={toggleGraphSearch}
            onSecurityOpen={() => {
              setActiveTab("graph");
              setPendingSecurityColorMode(graphColorMode === "resourcePermission" || graphColorMode === "ontologyPermission"
                ? graphColorMode
                : artifactViewActive ? "resourcePermission" : "ontologyPermission");
              securityAnalysis.openDialog();
            }}
          />
        ) : null}
        {!codeLineageSeed && selectionDetailsOpen ? (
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
        {codeLineageSeed && codePanelsVisible && codeLineageVertexPanelOpen ? (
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
        {codeLineageSeed && codePanelsVisible && codeLineage.detailsPanelOpen && selectedCodeLineageVertex ? (
          <CodeLineageVertexDetails
            i18n={i18n}
            vertex={selectedCodeLineageVertex}
            onClose={codeLineage.closeDetailsPanel}
            onOpenDataset={openCodeLineageDataset}
            onRemove={() => removeCodeLineageDataSource(selectedCodeLineageVertex.id)}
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
              searchActive={searchActive}
              selectedTextNodeId={selectedTextNodeId}
              settings={{
                aipUsageAvailable: Boolean(aipUsageNodes.length),
                aipUsagePanelOpen,
                flowAnimationEnabled,
                previewCollapsed,
                onAipUsageToggle: () => setAipUsagePanelOpen((current) => !current),
                onFocusBranchResources: showBranchResources,
                onFlowAnimationToggle: () => setFlowAnimationEnabled((enabled) => !enabled),
                onOpenHistory: () => setActiveTab("history"),
                onOpenResources: openResourcesTab,
                onResetLayout: resetLayout,
                onTogglePreview: () => setPreviewCollapsed((current) => !current)
              }}
              onAddTextNode={addTextNode}
              onAutomationTriggersToggle={() => setAutomationTriggersVisible((current) => !current)}
              onDependencyScopeChange={setGraphDependencyScope}
              onImpactOpen={() => { setPreviewCollapsed(false); setImpactPanelRequest(value => value + 1); }}
              onFitGraph={() => fitGraphToView()}
              onInteractionModeChange={setCanvasInteractionMode}
              onLayoutModeChange={applyGraphLayout}
              onRemoveSelected={() => removeNodesFromGraph(selectedNodeIds)}
              onSearchToggle={toggleGraphSearch}
            />
            {searchActive ? (
              <Suspense fallback={null}><LazyWorkflowLineageResourceSearchPopover
                datasetSearch={datasetSearch}
                i18n={i18n}
                matchingNodes={hiddenMatchingNodes}
                query={localQuery}
                showAvailableResources={Boolean(hiddenNodeIds.length)}
                onClose={closeGraphSearch}
                onQueryChange={setLocalQuery}
                onRestoreNodes={restoreNodesToGraph}
              /></Suspense>
            ) : null}
          </div> : (
            <CodeLineageToolbar graph={codeLineage} i18n={i18n} onFit={() => fitGraphToView()} onSave={saveCodeLineageView} />
          )}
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
                {!codeLineageSeed ? (
                  <>
                  {displayNodes.length > 0 ? <WorkflowLineageOntologySelector
                    contexts={ontologyContexts}
                    i18n={i18n}
                    selectedOntologyId={effectiveOntologyId}
                    onSelect={setSelectedOntologyId}
                  /> : null}
                  <WorkflowLineageColorLegend
                    actionRuleAvailable={actionRuleAvailable}
                    aipUsageAvailable={Boolean(aipUsageNodes.length)}
                    availableMetadataColorModes={availableMetadataColorModes}
                    colorMode={graphColorMode}
                    colorModeLabel={graphColorModeLabel}
                    i18n={i18n}
                    items={activeColorLegendItems}
                    ontologyStatusAvailable={ontologyStatusAvailable}
                    startCollapsed={artifactViewActive}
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
                {codeLineageSeed && codeLineage.showLegend && codeLineage.colorNodes && codeLineage.vertices.length
                  ? <CodeLineageGraphLegend expanded={codeLineageExpanded} i18n={i18n} />
                  : null}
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
                  <WorkflowLineageBranchResourcesPanel
                    hiddenNodeIds={hiddenNodeIdSet}
                    hiddenResourceNodeIds={hiddenBranchResourceNodeIds}
                    i18n={i18n}
                    onClose={() => setRightCollapsed(true)}
                    onQueryChange={setBranchResourceQuery}
                    onRestoreNodes={restoreNodesToGraph}
                    onSelectResource={selectResource}
                    query={branchResourceQuery}
                    resources={branchPanelResources}
                  />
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
                      ? () => {
                          void bulkDelete.openDialog(selectedOntologyObjectTypeIds, selectedOntologyActionTypeIds, selectedOntologyObjectTypeBindings);
                        }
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
                        const path = edgePath(from, to);
                        return (
                          <g className={`workflow-lineage-edge ${edge.branchState ?? "live"} ${selected ? "selected" : ""}`} data-edge-id={edge.id} key={edge.id}>
                            <path d={path} />
                            {flowEdgeIds.has(edge.id) ? <path className="workflow-lineage-edge-flow" d={path} /> : null}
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
                      const datasetKindAccent = artifactViewActive && graphColorMode === "nodeType"
                        ? datasetLineageColors[node.kind]
                        : undefined;
                      const nodeAccent = aipUsageAccent
                        ?? ontologyStatusAccent
                        ?? actionRuleAccent
                        ?? metadataColorAccent
                        ?? ontologyPermissionAccent
                        ?? resourcePermissionAccent
                        ?? customColorAccent
                        ?? datasetKindAccent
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
                          <WorkflowLineageNodeCardContent
                            activeAipUsageMetric={activeAipUsageMetric}
                            aipUsageValue={aipUsage ? aipUsageValue : null}
                            branchResourceCount={branchResourceCount}
                            dependencyGroups={dependencyGroups}
                            foreignOntologyLabel={crossOntology ? foreignOntologyLabel : undefined}
                            graphColorModeLabel={graphColorModeLabel}
                            i18n={i18n}
                            node={node}
                            onToggleDependencyGroup={toggleDependencyGroup}
                            resourceCount={metrics.resources}
                          />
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
                        flowAnimationEnabled={flowAnimationEnabled}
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
                  <Button aria-label={i18n.t("workflowLineage.zoomToFit")} disabled={Boolean(codeLineageSeed && !codeLineage.vertices.length)} icon="zoom-to-fit" onClick={() => fitGraphToView()} small title={i18n.t("workflowLineage.zoomToFit")} />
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
                ) : !codeLineageSeed && !graphMemberNodes.length && !hasCanvasAnnotations ? (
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
                        setToolbarSearchOpen(true);
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                      }}
                    >
                      {i18n.t("workflowLineage.emptyGraph.addResources")}
                    </Button>
                  </div>
                ) : !visibleNodes.length && !hasCanvasAnnotations ? (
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
                impactNodes={nodes}
                impactEdges={lineage?.edges ?? []}
                impactPanelRequest={impactPanelRequest}
                onImpactSelect={(nodeIds) => {
                  recordGraphChange();
                  const revealed = new Set(nodeIds);
                  setHiddenNodeIds((current) => current.filter(id => !revealed.has(id)));
                  setGraphDependencyScope("all");
                  setFilter("all");
                  setLocalQuery("");
                  updateGraphSelection(nodeIds);
                  const target = nodeById.get(nodeIds[0]);
                  if (target) centerNode(target);
                }}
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
            <WorkflowLineageResourcesTable i18n={i18n} onSelectResource={selectResource} resources={visibleResources} />
          ) : (
            <div className="workflow-lineage-history">
              <Suspense fallback={<div aria-busy="true" className="workflow-lineage-panel-loading" role="status" />}>
                <LazyWorkflowLineageRunHistoryPanel i18n={i18n} nodes={nodes} projectId={currentProjectId} selectedNode={selectedNode} />
              </Suspense>
            </div>
          )}
        </section>
        {datasetDetail && activeDatasetPanel ? (
          <WorkflowLineageDatasetDetails
            dataset={datasetDetail}
            i18n={i18n}
            key={datasetDetail.id}
            panel={activeDatasetPanel}
            producer={datasetProducer}
            relatedArtifacts={relatedArtifacts}
            onClose={() => setLeftCollapsed(true)}
            onLocate={(node) => {
              setGraphDependencyScope("all");
              setFilter("all");
              closeGraphSearch();
              if (hiddenNodeIdSet.has(node.id)) restoreNodesToGraph([node.id]);
              else {
                setSingleNodeSelection(node.id);
                centerNode(node);
              }
            }}
          />
        ) : null}
      </main>
    </section>
  );
}

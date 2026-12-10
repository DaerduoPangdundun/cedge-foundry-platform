import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type {
  WorkflowLineageGraphState,
  WorkflowLineageNode
} from "#shared/workflow-lineage";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord, FoundryData, SectionId, Selection } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { projectIdFromWorkspaceRoute } from "../../../shared/workspace-route-state";
import { sqlStudioTableRouteTargetFromHref } from "../../sql-studio/model/sqlStudioRoute";
import {
  canvasHeight,
  canvasWidth,
  clearBrowserSelection,
  codeLineageSeedFromSelection,
  dataConnectionLineagePreviewTableForRoute,
  dataConnectionMirrorLineageGraphFromRegistry,
  defaultViewport,
  edgeLabelPosition,
  emptyStats,
  formatTime,
  layoutPositionsForNodes,
  workflowAuditLabel,
  workflowLineageHiddenNodeIdsForGraph,
  workflowLineageUniqueEdges,
  workflowLineageUniqueNodes,
  writeWorkflowLineageLayout
} from "../domain/WorkflowLineageModel";
import {
  workflowLineageNodeMatchesFocusResource
} from "../bulk-actions/WorkflowLineageBulkOperations";
import { useWorkflowLineageBulkPublish } from "../bulk-actions/useWorkflowLineageBulkPublish";
import { useWorkflowLineageBulkModelReplacement } from "../bulk-actions/useWorkflowLineageBulkModelReplacement";
import { useWorkflowLineageBulkWorkshopFunctionUpgrade } from "../bulk-actions/useWorkflowLineageBulkWorkshopFunctionUpgrade";
import { useWorkflowLineageBulkDelete } from "../bulk-actions/useWorkflowLineageBulkDelete";
import { useWorkflowLineageBulkActionCriteria } from "../bulk-actions/useWorkflowLineageBulkActionCriteria";
import { useWorkflowLineageBulkFunctionUpgrade } from "../bulk-actions/useWorkflowLineageBulkFunctionUpgrade";
import { useWorkflowLineageCanvasInteractions } from "../graph/canvas/useWorkflowLineageCanvasInteractions";
import { useWorkflowLineageCodeLineage } from "../integrations/code-lineage/useWorkflowLineageCodeLineage";
import {
  useWorkflowLineageCustomColors,
  workflowLineageSanitizeCustomColorGroups
} from "../graph/color/useWorkflowLineageCustomColors";
import {
  useWorkflowLineageHomeNavigation,
  workflowLineageWorkshopLandingGraphSelection
} from "../home/useWorkflowLineageHomeNavigation";
import { useWorkflowLineagePresentation } from "../graph/presentation/useWorkflowLineagePresentation";
import { useWorkflowLineageRuntime } from "./useWorkflowLineageRuntime";
import { useWorkflowLineageSqlPreviewWorkspace } from "../integrations/sql-studio/useWorkflowLineageSqlPreviewWorkspace";
import { useWorkflowLineageTextNodes } from "../graph/presentation/useWorkflowLineageTextNodes";
import { useWorkflowLineageTitle } from "./useWorkflowLineageTitle";
import {
  loadWorkflowLineage
} from "../client/workflowLineageClient";
import type { WorkflowLineageGraphEditSnapshot } from "../graph/history/WorkflowLineageGraphHistory";
import { useWorkflowLineageGraphViewModel } from "../graph/useWorkflowLineageGraphViewModel";
import { useWorkflowLineageGraphPersistence } from "../persistence/useWorkflowLineageGraphPersistence";
import { useWorkflowLineageKeyboardShortcuts } from "../graph/canvas/useWorkflowLineageKeyboardShortcuts";
import { useWorkflowLineageRelationships } from "./useWorkflowLineageRelationships";
import { useWorkflowLineageSelectionCapabilities } from "./useWorkflowLineageSelectionCapabilities";
import { useWorkflowLineageViewport } from "../graph/canvas/useWorkflowLineageViewport";
import { useWorkflowLineagePinnedDetails } from "../graph/useWorkflowLineagePinnedDetails";
import { useWorkflowLineageGraphHistory } from "../graph/history/useWorkflowLineageGraphHistory";
import { useWorkflowLineageNavigationActions } from "./useWorkflowLineageNavigationActions";
import { useWorkflowLineageLayoutActions } from "../graph/canvas/useWorkflowLineageLayoutActions";
import { useWorkflowLineageNodeDependencies, workflowLineageOfficialHiddenEdge } from "../graph/canvas/useWorkflowLineageNodeDependencies";
import { useWorkflowLineageGraphLegend } from "../graph/color/useWorkflowLineageGraphLegend";
import { useWorkflowLineageGraphSharing } from "../persistence/useWorkflowLineageGraphSharing";
import { useWorkflowLineageControllerLifecycle } from "./useWorkflowLineageControllerLifecycle";
import { createWorkflowLineageGraphSelectionActions } from "../graph/canvas/WorkflowLineageGraphSelectionActions";
import {
  readWorkflowLineageDraftSession,
  workflowLineageArtifactIdFromHref,
  workflowLineageGraphEntryModeFromHref,
  workflowLineageWorkshopLandingDraftIdFromHref,
  writeWorkflowLineageDraftSession
} from "../persistence/WorkflowLineageDraftSession";
import { useWorkflowLineageWorkspaceState } from "./useWorkflowLineageWorkspaceState";
import { workflowLineageResourceContext } from "../domain/WorkflowLineageImpact";

export function useWorkflowLineageController({
  data,
  projectContext,
  query,
  selection,
  onNavigate,
  onOpenOntologyProposal,
  onSelect
}: {
  data: FoundryData;
  projectContext: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onOpenOntologyProposal: (draftId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  // Deep links can render before the project picker has finished hydrating its
  // canonical record. Preserve the governed project scope from the route so
  // the first lineage read is not sent unscoped and rejected by the API.
  const routedProjectId = typeof window === "undefined"
    ? null
    : projectIdFromWorkspaceRoute(window.location.href, window.history.state);
  const currentProjectId = projectContext?.id ?? routedProjectId;
  const sqlTableRouteTarget = sqlStudioTableRouteTargetFromHref();
  const dataConnectionLineageGraph = useMemo(
    () => dataConnectionMirrorLineageGraphFromRegistry(data.dataConnection, sqlTableRouteTarget),
    [data.dataConnection, sqlTableRouteTarget]
  );
  const selectedCodeLineageSeed = useMemo(() => codeLineageSeedFromSelection(selection), [selection]);
  const selectedSqlPreviewAvailable = Boolean(
    selectedCodeLineageSeed
    && selectedCodeLineageSeed.resource.resourceId === dataConnectionLineageGraph?.seed.tableId
    && selectedCodeLineageSeed.previewTable
  );
  const sqlStudioPreviewWorkspace = useWorkflowLineageSqlPreviewWorkspace({
    currentProjectId,
    enabled: Boolean(dataConnectionLineageGraph && sqlTableRouteTarget && !selectedSqlPreviewAvailable),
    sourceKey: dataConnectionLineageGraph?.seed.tableId ?? ""
  });
  const dataConnectionLineagePreviewTable = useMemo(() => {
    return dataConnectionLineagePreviewTableForRoute({
      graph: dataConnectionLineageGraph,
      routeTarget: sqlTableRouteTarget,
      selectedSeed: selectedCodeLineageSeed,
      workspace: sqlStudioPreviewWorkspace
    });
  }, [dataConnectionLineageGraph, selectedCodeLineageSeed, sqlStudioPreviewWorkspace, sqlTableRouteTarget]);
  const codeLineageSeed = useMemo(
    () => dataConnectionLineageGraph || sqlTableRouteTarget ? null : selectedCodeLineageSeed,
    [dataConnectionLineageGraph, selectedCodeLineageSeed, sqlTableRouteTarget]
  );
  const workflowLineageFocusResourceId = typeof window === "undefined"
    ? ""
    : new URL(window.location.href).searchParams.get("workflowLineageFocusResourceId")?.trim() ?? "";
  const artifactResourceId = typeof window === "undefined" ? "" : workflowLineageArtifactIdFromHref(window.location.href);
  const {
    activeTab, setActiveTab, filter, setFilter, localQuery, setLocalQuery,
    branchResourceQuery, setBranchResourceQuery, toolbarSearchOpen, setToolbarSearchOpen,
    canvasInteractionMode, setCanvasInteractionMode, graphColorMode, setGraphColorMode,
    aipUsageOutcome, setAipUsageOutcome, aipUsagePanelOpen, setAipUsagePanelOpen,
    graphDependencyScope, setGraphDependencyScope, graphLayoutMode, setGraphLayoutMode,
    hiddenNodeIds, setHiddenNodeIds, selectedNodeId, setSelectedNodeId,
    selectedNodeIds, setSelectedNodeIds, homeVisible, setHomeVisible,
    storedLayout, setStoredLayout, nodePositions, setNodePositions, viewport, setViewport,
    leftCollapsed, setLeftCollapsed, rightCollapsed, setRightCollapsed,
    previewCollapsed, setPreviewCollapsed, canvasRef, appliedDraftSessionRef,
    skipNextDraftSessionWriteRef, appliedFocusResourceRef, skipNextLayoutWriteRef,
    layoutStorageKey, codeLineageSessionKey,
    initialRouteView
  } = useWorkflowLineageWorkspaceState({ codeLineageSeed, currentProjectId });
  const codeLineage = useWorkflowLineageCodeLineage({
    dataConnection: data.dataConnection,
    onActivate: () => {
      setHomeVisible(false);
      setActiveTab("graph");
      setFilter("all");
      setLocalQuery("");
      setToolbarSearchOpen(false);
      setLeftCollapsed(true);
      setRightCollapsed(true);
      setPreviewCollapsed(true);
      setSelectedNodeId("");
      setSelectedNodeIds([]);
      setViewport(defaultViewport);
    },
    onNavigateToDataset: (nextSelection) => {
      onSelect(nextSelection);
      onNavigate("datasetPreview");
    },
    seed: codeLineageSeed,
    sessionKey: codeLineageSessionKey
  });
  const {
    addDataSource: addCodeLineageDataSource,
    closeVertexPanel: closeCodeLineageVertexPanel,
    expanded: codeLineageExpanded,
    openDataset: openCodeLineageDataset,
    openVertexPanel: openCodeLineageVertexPanel,
    removeDataSource: removeCodeLineageDataSource,
    selectVertex: selectCodeLineageVertex,
    selectedVertex: selectedCodeLineageVertex,
    selectedVertexId: selectedCodeLineageVertexId,
    vertexPanelOpen: codeLineageVertexPanelOpen,
    vertices: codeLineageVertices
  } = codeLineage;

  const graphEntryMode = typeof window !== "undefined"
    ? workflowLineageGraphEntryModeFromHref(window.location.href)
    : "blank";
  const openSavedGraphRequested = graphEntryMode === "saved";
  const resumeDraftRequested = graphEntryMode === "draft";
  const workshopLandingDraftId = typeof window !== "undefined"
    ? workflowLineageWorkshopLandingDraftIdFromHref(window.location.href)
    : "";
  const workflowRuntime = useWorkflowLineageRuntime({
    artifactResourceId,
    currentProjectId,
    i18n,
    loadFullGraph: Boolean(
      currentProjectId
      || dataConnectionLineageGraph
      || codeLineageSeed
      || workflowLineageFocusResourceId
      || openSavedGraphRequested
      || initialRouteView !== "home"
    ),
    runtimeId: data.runtime?.id
  });
  const {
    acceptLineage,
    acceptSettings,
    initialGraphRevision,
    lineage,
    loading,
    notice,
    setLoading,
    setNotice,
    settingsScopeReady,
    workflowSettings
  } = workflowRuntime;
  const [graphRevisionOverride, setGraphRevisionOverride] = useState<string>();
  useLayoutEffect(() => {
    setGraphRevisionOverride(undefined);
  }, [currentProjectId, data.runtime?.id]);
  const graphRevision = graphRevisionOverride ?? initialGraphRevision;
  const acceptGraphSave = useCallback((revision: string | undefined, previousRevision: string | undefined) => {
    setGraphRevisionOverride((current) => (current ?? initialGraphRevision) === previousRevision ? revision : current);
  }, [initialGraphRevision]);
  const effectiveQuery = [query, localQuery].filter(Boolean).join(" ");
  const rawNodes = dataConnectionLineageGraph?.nodes ?? lineage?.nodes ?? [];
  const rawEdges = dataConnectionLineageGraph?.edges ?? lineage?.edges ?? [];
  const nodes = useMemo(() => workflowLineageUniqueNodes(rawNodes), [rawNodes]);
  const nodeIds = useMemo(() => new Set(nodes.map((node) => node.id)), [nodes]);
  const edges = useMemo(
    () => workflowLineageUniqueEdges(rawEdges).filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)),
    [nodeIds, rawEdges]
  );
  const branchResources = dataConnectionLineageGraph?.branchResources ?? lineage?.branchResources ?? [];
  const stats = dataConnectionLineageGraph?.stats ?? lineage?.stats ?? emptyStats;
  const graphHistoryActionsRef = useRef<{
    capture: () => WorkflowLineageGraphEditSnapshot;
    record: (snapshot?: WorkflowLineageGraphEditSnapshot) => void;
  } | null>(null);
  const captureGraphEditSnapshot = useCallback(
    () => graphHistoryActionsRef.current!.capture(),
    []
  );
  const recordGraphChange = useCallback(
    (snapshot?: WorkflowLineageGraphEditSnapshot) => graphHistoryActionsRef.current!.record(snapshot),
    []
  );
  const {
    addTextNode,
    colorTextNode,
    commitTextNodeResize,
    deleteTextNode,
    editingTextNodeId,
    finishTextNodeDrag,
    handleTextNodePointerDown,
    handleTextNodePointerMove,
    openTextNodeContextMenu,
    saveTextNodeEdit,
    selectedTextNodeId,
    setEditingTextNodeId,
    setSelectedTextNodeId,
    setTextNodeDraft,
    setTextNodeContextMenu,
    setTextNodes,
    startEditingTextNode,
    textNodeContextMenu,
    textNodeDraft,
    textNodes
  } = useWorkflowLineageTextNodes({
    canvasRef,
    captureGraphEditSnapshot,
    i18n,
    recordGraphChange,
    setNotice,
    setSelectedNodeId,
    setSelectedNodeIds,
    viewport
  });
  const {
    assignNodesToGroup,
    clearNodeColors,
    createColorGroup,
    customColorGroupByNodeId,
    customColorGroups,
    handleColorGroupDragStart,
    handleNodeColorDrop,
    nodeColorContextMenu,
    openNodeColorContextMenu,
    setCustomColorGroups,
    setNodeColorContextMenu
  } = useWorkflowLineageCustomColors({
    i18n,
    recordGraphChange,
    selectedNodeIds,
    setGraphColorMode,
    setNotice,
    setSelectedNodeId,
    setSelectedNodeIds,
    setTextNodes
  });
  const {
    canRedoGraphChange,
    canUndoGraphChange,
    captureGraphEditSnapshot: captureGraphEditSnapshotImpl,
    clearGraphHistory,
    recordGraphChange: recordGraphChangeImpl,
    redoGraphChange,
    undoGraphChange
  } = useWorkflowLineageGraphHistory({
    customColorGroups,
    graphColorMode,
    graphLayoutMode,
    hiddenNodeIds,
    i18n,
    nodePositions,
    nodes,
    scopeKey: currentProjectId ?? "global",
    selectedNodeIds,
    setCustomColorGroups,
    setEditingTextNodeId,
    setGraphColorMode,
    setGraphLayoutMode,
    setHiddenNodeIds,
    setNodePositions,
    setNotice,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedTextNodeId,
    setTextNodes,
    setViewport,
    textNodes,
    viewport
  });
  graphHistoryActionsRef.current = {
    capture: captureGraphEditSnapshotImpl,
    record: recordGraphChangeImpl
  };
  const closeTextNodeContextMenu = useCallback(() => setTextNodeContextMenu(null), [setTextNodeContextMenu]);

  useEffect(() => {
    if (!nodeColorContextMenu || typeof window === "undefined") return undefined;
    const closeContextMenu = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".workflow-lineage-node-color-menu")) return;
      setNodeColorContextMenu(null);
    };
    window.addEventListener("pointerdown", closeContextMenu);
    return () => window.removeEventListener("pointerdown", closeContextMenu);
  }, [nodeColorContextMenu, setNodeColorContextMenu]);

  useEffect(() => {
    const validColorableIds = new Set([
      ...nodes.map((node) => node.id),
      ...textNodes.map((node) => node.id)
    ]);
    setCustomColorGroups((current) => {
      const next = workflowLineageSanitizeCustomColorGroups(current, validColorableIds);
      return next.some((group, index) => group !== current[index]) ? next : current;
    });
  }, [nodes, setCustomColorGroups, textNodes]);

  useWorkflowLineageControllerLifecycle({
    appliedDraftSessionRef,
    appliedFocusResourceRef,
    closeTextNodeContextMenu,
    codeLineageReset: codeLineage.reset,
    currentProjectId,
    dataConnectionLineageGraph,
    layoutStorageKey,
    leftCollapsed,
    nodePositions,
    nodes,
    previewCollapsed,
    rightCollapsed,
    selectedNodeId,
    setActiveTab,
    setFilter,
    setHiddenNodeIds,
    setHomeVisible,
    setLeftCollapsed,
    setLocalQuery,
    setNodePositions,
    setPreviewCollapsed,
    setRightCollapsed,
    setSelectedNodeId,
    setSelectedNodeIds,
    setStoredLayout,
    setToolbarSearchOpen,
    setViewport,
    skipNextLayoutWriteRef,
    textNodeContextMenuOpen: Boolean(textNodeContextMenu),
    viewport
  });

  const workflowTitle = useWorkflowLineageTitle({
    acceptSettings,
    currentProjectId,
    fixedName: dataConnectionLineageGraph
      ? dataConnectionLineageGraph.seed.tableName
      : codeLineageSeed
        ? i18n.t("workflowLineage.codeLineage.title")
        : null,
    i18n,
    usePersistedName: graphEntryMode !== "blank" || initialRouteView === "home",
    setNotice,
    workflowSettings
  });
  const workflowName = workflowTitle.workflowName;
  const workflowAudit = codeLineageSeed
    ? i18n.t("workflowLineage.codeLineage.audit", { dataset: codeLineageSeed.datasetName })
    : dataConnectionLineageGraph
      ? dataConnectionLineageGraph.seed.audit
      : graphEntryMode === "blank" && initialRouteView === "graph"
        ? undefined
        : workflowAuditLabel(workflowSettings ?? undefined, i18n);
  const contextResource = workflowLineageFocusResourceId
    ? nodes.find(node => workflowLineageNodeMatchesFocusResource(node, workflowLineageFocusResourceId))
    : workshopLandingDraftId ? nodes.find(node => node.id === `workshop-${workshopLandingDraftId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`) : undefined;
  const workflowDisplayName = activeTab === "history" ? i18n.t("workflowLineage.runHistory.title") : contextResource?.label ?? workflowName;
  const canSaveGraph = settingsScopeReady && lineage?.writeAllowed === true && !artifactResourceId;
  const workflowTitleEditable = canSaveGraph && activeTab !== "history" && !contextResource;
  const workspaceLabel = projectContext?.name || lineage?.workspaceLabel || data.runtime?.id || "Runtime workspace";
  const rawBranchLabel = lineage?.branchName?.trim() ?? "";
  const branchLabel = !rawBranchLabel
    || rawBranchLabel.toLocaleLowerCase() === "global branch"
    || rawBranchLabel.toLocaleLowerCase() === "new resources on branch"
    ? i18n.t("workflowLineage.globalBranching")
    : rawBranchLabel;
  const relationshipEditingEnabled = !dataConnectionLineageGraph && canSaveGraph;
  useLayoutEffect(() => {
    if (!workflowLineageFocusResourceId) {
      appliedFocusResourceRef.current = "";
      return;
    }
    if (!nodes.length) return;
    const focusKey = `${currentProjectId ?? ""}:${workflowLineageFocusResourceId}`;
    if (appliedFocusResourceRef.current === focusKey) return;
    const focusedNode = nodes.find((node) => workflowLineageNodeMatchesFocusResource(node, workflowLineageFocusResourceId));
    if (!focusedNode) return;
    const exploreContext = Boolean(artifactResourceId)
      || (typeof window !== "undefined" && new URL(window.location.href).searchParams.get("workflowLineageEntrySource") === "workflowLineage");
    const contextualNodeIds = exploreContext ? workflowLineageResourceContext(nodes, edges, focusedNode.id) : new Set([focusedNode.id]);
    if (!exploreContext) for (const edge of edges) {
      if (edge.from === focusedNode.id) contextualNodeIds.add(edge.to);
      if (edge.to === focusedNode.id) contextualNodeIds.add(edge.from);
    }
    appliedFocusResourceRef.current = focusKey;
    setHomeVisible(false);
    setActiveTab("graph");
    setHiddenNodeIds(nodes.filter((node) => !contextualNodeIds.has(node.id)).map((node) => node.id));
    setNodePositions(layoutPositionsForNodes(nodes.filter(node => contextualNodeIds.has(node.id)), "hierarchy", true, edges.filter(edge => !workflowLineageOfficialHiddenEdge(edge))));
    setSelectedNodeId(focusedNode.id);
    setSelectedNodeIds([focusedNode.id]);
    setLeftCollapsed(false);
    setPreviewCollapsed(false);
    requestHomeGraphFit();
  }, [artifactResourceId, currentProjectId, edges, nodes, workflowLineageFocusResourceId]);
  const {
    dependencyGroupsByNodeId,
    toggleDependencyGroup,
    visibleDependencyEdgeIds
  } = useWorkflowLineageNodeDependencies({
    edges,
    nodes,
    scopeKey: `${currentProjectId ?? "global"}:${lineage?.runtimeId ?? ""}`
  });
  const graphViewModel = useWorkflowLineageGraphViewModel({
    aipUsageOutcome,
    branchResourceQuery,
    branchResources,
    codeLineageActive: Boolean(codeLineageSeed),
    edges,
    effectiveQuery,
    filter,
    graphColorMode,
    graphDependencyScope,
    graphLayoutMode,
    hiddenNodeIds,
    i18n,
    localQuery,
    nodePositions,
    nodes,
    selectedNodeId,
    selectedNodeIds,
    visibleDependencyEdgeIds
  });
  const {
    aipUsageNodes,
    displayNodes,
    graphMemberNodes,
    hiddenNodeIdSet,
    nodeById,
    selectedAipUsageNodes,
    selectedNode,
    selectedNodeIdSet,
    selectedNodes
  } = graphViewModel;
  const selectionCapabilities = useWorkflowLineageSelectionCapabilities({
    currentProjectId,
    selectedNodes
  });
  const {
    selectedActionCriteriaCandidates,
    selectedFunctionUpgradeCandidates,
    selectedModelReplacementCandidates,
    selectedNodesSupportBulkActionCriteria,
    selectedNodesSupportBulkDelete,
    selectedNodesSupportBulkFunctionUpgrade,
    selectedNodesSupportBulkModelReplacement,
    selectedNodesSupportBulkPublish,
    selectedNodesSupportBulkWorkshopFunctionUpgrade,
    selectedOntologyActionTypeIds,
    selectedOntologyObjectTypeBindings,
    selectedOntologyObjectTypeIds,
    selectedWorkshopFunctionUpgradeCandidates,
    selectedWorkshopPublishCandidates
  } = selectionCapabilities;
  const {
    detailsNode,
    detailsPinned,
    detailsRelatedEdges,
    detailsResources,
    setDetailsPinned
  } = useWorkflowLineagePinnedDetails({
    branchResources,
    edges,
    nodes,
    scopeKey: currentProjectId ?? "global",
    selectedNode
  });

  const reloadWorkflowLineage = useCallback(async () => {
    const response = artifactResourceId
      ? await loadWorkflowLineage(currentProjectId, i18n.locale, artifactResourceId)
      : await loadWorkflowLineage(currentProjectId, i18n.locale);
    const accepted = acceptLineage(response);
    if (accepted) {
      setSelectedNodeId((current) => accepted.nodes.some((node) => node.id === current) ? current : "");
    }
    return accepted;
  }, [acceptLineage, artifactResourceId, currentProjectId, i18n.locale]);
  const relationships = useWorkflowLineageRelationships({
    currentProjectId,
    editingEnabled: relationshipEditingEnabled,
    i18n,
    nodes,
    onNotice: setNotice,
    onReload: reloadWorkflowLineage,
    selectedNode: detailsNode
  });
  const relationshipDraft = relationships.draft;
  const setRelationshipDraft = relationships.setDraft;
  const relationshipSaving = relationships.saving;
  const relationshipDeletingId = relationships.deletingId;
  const saveRelationship = relationships.save;
  const deleteRelationship = relationships.remove;
  const bulkPublish = useWorkflowLineageBulkPublish({
    i18n,
    onNavigate,
    onReload: reloadWorkflowLineage,
    onSelect
  });
  const bulkModelReplacement = useWorkflowLineageBulkModelReplacement({
    i18n,
    onReload: reloadWorkflowLineage
  });
  const bulkWorkshopFunctionUpgrade = useWorkflowLineageBulkWorkshopFunctionUpgrade({
    i18n,
    onReload: reloadWorkflowLineage
  });
  const bulkDelete = useWorkflowLineageBulkDelete({
    currentProjectId,
    i18n,
    onNotice: setNotice,
    onOpenProposal: onOpenOntologyProposal,
    onReload: reloadWorkflowLineage
  });
  const bulkActionCriteria = useWorkflowLineageBulkActionCriteria({
    currentProjectId,
    i18n,
    onNavigate,
    onReload: reloadWorkflowLineage,
    onSelect
  });
  const bulkFunctionUpgrade = useWorkflowLineageBulkFunctionUpgrade({
    currentProjectId,
    i18n,
    onNavigate,
    onReload: reloadWorkflowLineage,
    onSelect
  });

  const {
    activeAipUsageMetric,
    branchPanelResources,
    connectedNodeIds,
    graphColorModeLabel,
    graphDependencyScopeLabel,
    graphEdges,
    graphLayoutModeLabel,
    graphNodes,
    hiddenBranchResourceNodeIds,
    hiddenMatchingNodes,
    maxAipUsageValue,
    relatedEdges,
    relationMetricsByNodeId,
    resourceCountByNodeId,
    selectedResources,
    visibleNodes,
    visibleResources
  } = graphViewModel;
  const selectedPreviewTable = selectedNode?.id === dataConnectionLineageGraph?.seed.datasetNodeId
    ? dataConnectionLineagePreviewTable
    : null;
  const graphSaved = Boolean(workflowSettings?.graph);
  const {
    persistGraphState,
    saveLayoutSnapshot,
    saving: graphSaving
  } = useWorkflowLineageGraphPersistence({
    acceptSettings,
    currentGraphState,
    currentProjectId,
    graphRevision,
    i18n,
    layout: {
      version: 2,
      leftCollapsed,
      nodePositions,
      previewCollapsed,
      rightCollapsed,
      viewport
    },
    layoutStorageKey,
    onGraphSaved: acceptGraphSave,
    readOnly: !canSaveGraph,
    setNotice
  });
  const {
    activePresentationFrame,
    activePresentationFrameId,
    activePresentationFrameIndex,
    applyPresentationFrame,
    createPresentationFrame,
    exitPresentationMode,
    frameNameDraft,
    navigatePresentationFrame,
    presentationFrames,
    presentationMode,
    presentationSaving,
    removePresentationFrame,
    renamingFrameId,
    savePresentationFrameName,
    setActivePresentationFrameId,
    setFrameNameDraft,
    setPresentationFrames,
    setRenamingFrameId,
    startRenamingPresentationFrame
  } = useWorkflowLineagePresentation({
    currentGraphState,
    customColorGroups,
    graphColorMode,
    graphSaved,
    i18n,
    nodePositions,
    persistGraphState,
    setEditingTextNodeId,
    setCustomColorGroups,
    setGraphColorMode,
    setNodePositions,
    setNotice,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedTextNodeId,
    setTextNodeContextMenu,
    setTextNodes,
    setViewport,
    textNodes,
    viewport
  });

  useLayoutEffect(() => {
    setTextNodes([]);
    setPresentationFrames([]);
    setActivePresentationFrameId(null);
  }, [acceptSettings, setActivePresentationFrameId, setPresentationFrames, setTextNodes]);

  useLayoutEffect(() => {
    if (initialRouteView === "home") {
      appliedDraftSessionRef.current = "";
      return;
    }
    if (
      codeLineageSeed
      || dataConnectionLineageGraph
      || workflowLineageFocusResourceId
      || !settingsScopeReady
      || !lineage
    ) return;
    const restoreKey = JSON.stringify([data.runtime?.id, currentProjectId, initialRouteView, graphEntryMode, workshopLandingDraftId]);
    if (appliedDraftSessionRef.current === restoreKey) return;
    appliedDraftSessionRef.current = restoreKey;
    skipNextDraftSessionWriteRef.current = true;
    setHomeVisible(false);
    if (initialRouteView === "history") {
      setActiveTab("history");
      return;
    }
    if (workshopLandingDraftId && lineage) {
      const selection = workflowLineageWorkshopLandingGraphSelection(lineage, workshopLandingDraftId);
      if (!selection) {
        setHiddenNodeIds(nodes.map((node) => node.id));
        setSelectedNodeId("");
        setSelectedNodeIds([]);
        setNotice(i18n.t("workflowLineage.home.workshopUnavailable"));
        return;
      }
      setFilter("all");
      setGraphDependencyScope("all");
      setHiddenNodeIds(selection.hiddenNodeIds);
      // A focused application must not inherit spacing from the full resource catalog.
      const hidden = new Set(selection.hiddenNodeIds);
      setNodePositions(layoutPositionsForNodes(nodes.filter(node => !hidden.has(node.id)), "hierarchy", true, edges.filter(edge => !workflowLineageOfficialHiddenEdge(edge))));
      setSelectedNodeId(selection.workshopNodeId);
      setSelectedNodeIds([selection.workshopNodeId]);
      clearGraphHistory();
      requestHomeGraphFit();
      setNotice(null);
      return;
    }
    if (openSavedGraphRequested && workflowSettings?.graph) {
      applyGraphState(workflowSettings.graph, nodes, workflowSettings.graphRevision);
      setNotice(i18n.t("workflowLineage.notice.graphOpened"));
      return;
    }
    const draftSession = resumeDraftRequested
      ? readWorkflowLineageDraftSession(currentProjectId)
      : null;
    if (draftSession) {
      applyGraphState(
        draftSession.graph,
        nodes,
        workflowSettings?.graphRevision === undefined
          ? undefined
          : draftSession.graphRevision ?? (workflowSettings.graph ? "unversioned-draft" : "0")
      );
      return;
    }
    setActiveTab("graph");
    setHiddenNodeIds(nodes.map((node) => node.id));
    setSelectedNodeId("");
    setSelectedNodeIds([]);
  }, [
    codeLineageSeed,
    currentProjectId,
    data.runtime?.id,
    dataConnectionLineageGraph,
    initialRouteView,
    graphEntryMode,
    lineage,
    openSavedGraphRequested,
    resumeDraftRequested,
    settingsScopeReady,
    workshopLandingDraftId,
    workflowLineageFocusResourceId
  ]);

  useEffect(() => {
    if (
      homeVisible
      || activeTab !== "graph"
      || artifactResourceId
      || codeLineageSeed
      || dataConnectionLineageGraph
      || !nodes.length
    ) return;
    if (skipNextDraftSessionWriteRef.current) {
      skipNextDraftSessionWriteRef.current = false;
      return;
    }
    writeWorkflowLineageDraftSession(currentProjectId, currentGraphState(), graphRevision);
  }, [
    activePresentationFrameId,
    activeTab,
    artifactResourceId,
    currentProjectId,
    customColorGroups,
    filter,
    graphColorMode,
    graphDependencyScope,
    graphRevision,
    hiddenNodeIds,
    homeVisible,
    leftCollapsed,
    nodePositions,
    nodes.length,
    presentationFrames,
    previewCollapsed,
    rightCollapsed,
    selectedNodeIds,
    textNodes,
    viewport
  ]);

  const graphColorLegendItems = useWorkflowLineageGraphLegend({
    aipUsageNodes,
    aipUsageOutcome,
    customColorGroups,
    graphColorMode,
    graphMemberNodes,
    i18n
  });
  const {
    applyZoom,
    canvasBounds,
    centerNode,
    fitGraphToView,
    requestHomeGraphFit,
    zoomBy
  } = useWorkflowLineageViewport({
    canvasRef,
    codeLineageActive: Boolean(codeLineageSeed),
    dataConnectionTableId: dataConnectionLineageGraph?.seed.tableId,
    graphDependencyScope,
    graphMemberNodes,
    homeVisible,
    layoutResetKey: layoutStorageKey,
    lineageRuntimeId: lineage?.runtimeId,
    nodeCount: nodes.length,
    setViewport,
    storedLayoutHasViewport: Boolean(storedLayout.viewport),
    textNodes,
    viewport,
    visibleNodes
  });

  const {
    applyGraphLayout,
    autoLayoutGraph,
    resetLayout,
    resetSelectedNodePosition
  } = useWorkflowLineageLayoutActions({
    centerNode,
    edges: edges.filter(edge => visibleDependencyEdgeIds.has(edge.id)),
    fitGraphToView,
    graphMemberNodes,
    i18n,
    nodes,
    recordGraphChange,
    selectedNode,
    setGraphLayoutMode,
    setNodePositions,
    setNotice
  });

  function currentGraphState(): WorkflowLineageGraphState {
    return {
      version: 4,
      colorMode: graphColorMode,
      customColorGroups,
      dependencyScope: graphDependencyScope,
      filter,
      leftCollapsed,
      nodePositions,
      previewCollapsed,
      rightCollapsed,
      selectedNodeIds,
      memberNodeIds: graphMemberNodes.map((node) => node.id),
      hiddenNodeIds,
      viewport,
      textNodes,
      presentationFrames,
      ...(activePresentationFrameId ? { activePresentationFrameId } : {})
    };
  }

  function applyGraphState(
    graph: WorkflowLineageGraphState,
    availableNodes: readonly WorkflowLineageNode[] = nodes,
    revision?: string
  ) {
    setGraphRevisionOverride(revision);
    const validNodeIds = new Set(availableNodes.map((node) => node.id));
    const validColorableIds = new Set([
      ...validNodeIds,
      ...(graph.textNodes ?? []).map((node) => node.id)
    ]);
    const nextHiddenNodeIds = workflowLineageHiddenNodeIdsForGraph(graph, availableNodes);
    const nextHiddenNodeIdSet = new Set(nextHiddenNodeIds);
    const nextNodePositions = Object.fromEntries(
      Object.entries(graph.nodePositions).filter(([nodeId]) => validNodeIds.has(nodeId))
    );
    const nextSelectedNodeIds = graph.selectedNodeIds.filter((nodeId) => validNodeIds.has(nodeId) && !nextHiddenNodeIdSet.has(nodeId));
    const nextLayout = {
      version: 2 as const,
      nodePositions: nextNodePositions,
      viewport: graph.viewport,
      leftCollapsed: graph.leftCollapsed,
      rightCollapsed: graph.rightCollapsed,
      previewCollapsed: graph.previewCollapsed
    };
    setStoredLayout(nextLayout);
    setNodePositions(nextNodePositions);
    setHiddenNodeIds(nextHiddenNodeIds);
    setViewport(graph.viewport);
    setLeftCollapsed(graph.leftCollapsed);
    setRightCollapsed(graph.rightCollapsed);
    setPreviewCollapsed(graph.previewCollapsed);
    setFilter(graph.filter);
    setGraphColorMode(graph.colorMode);
    setCustomColorGroups(workflowLineageSanitizeCustomColorGroups(
      graph.customColorGroups ?? [],
      validColorableIds
    ));
    setGraphDependencyScope(graph.dependencyScope);
    setSelectedNodeIds(nextSelectedNodeIds);
    setSelectedNodeId(nextSelectedNodeIds.at(-1) ?? "");
    setTextNodes(graph.textNodes ?? []);
    setPresentationFrames(graph.presentationFrames ?? []);
    setActivePresentationFrameId(graph.activePresentationFrameId ?? null);
    setActiveTab("graph");
    setHomeVisible(false);
    clearGraphHistory();
    writeWorkflowLineageLayout(nextLayout, layoutStorageKey);
  }

  const {
    copySelectedGraphNodes,
    layoutSelectedGraphNodes,
    removeNodesFromGraph,
    restoreNodesToGraph,
    selectDirectionalNodes,
    updateGraphSelection
  } = createWorkflowLineageGraphSelectionActions({
    applyGraphLayout,
    catalogEdges: edges,
    displayNodes,
    fitGraphToView,
    graphEdges,
    graphLayoutMode,
    graphNodes,
    hiddenNodeIdSet,
    i18n,
    nodeById,
    nodeCount: nodes.length,
    recordGraphChange,
    selectedNodeIds,
    selectedNodes,
    setCanvasInteractionMode,
    setHiddenNodeIds,
    setLeftCollapsed,
    setLocalQuery,
    setNodePositions,
    setNotice,
    setSelectedNodeId,
    setSelectedNodeIds,
    setToolbarSearchOpen
  });

  useWorkflowLineageKeyboardShortcuts({
    activeTab,
    applyGraphLayout,
    copySelectedGraphNodes,
    deleteTextNode,
    enabled: !codeLineageSeed,
    exitPresentationMode,
    fitGraphToView,
    graphNodes,
    homeVisible,
    i18n,
    layoutSelectedGraphNodes,
    navigatePresentationFrame,
    onNotice: setNotice,
    presentationFrameCount: presentationFrames.length,
    presentationMode,
    redoGraphChange,
    removeNodesFromGraph,
    saveGraph: () => { void saveLayoutSnapshot(); },
    selectDirectionalNodes,
    selectedNodeIds,
    selectedNodes,
    selectedTextNodeId,
    setPreviewCollapsed,
    setSelectedTextNodeId,
    setTextNodeContextMenu,
    textNodes,
    undoGraphChange,
    updateGraphSelection,
    workshopAvailable: graphNodes.some((node) => node.kind === "workshop")
  });

  function openSavedGraph() {
    const graph = workflowSettings?.graph;
    if (!graph) return;
    applyGraphState(graph, nodes, workflowSettings.graphRevision);
    setNotice(i18n.t("workflowLineage.notice.graphOpened"));
  }

  const {
    copySavedGraphLink,
    exportGraphSvg,
    graphShareCopied,
    graphShareFallbackUrl,
    setGraphShareFallbackUrl
  } = useWorkflowLineageGraphSharing({
    graphColorMode,
    graphEdges,
    graphNodes,
    graphSaved,
    i18n,
    setNotice,
    textNodes,
    workflowName
  });

  const {
    openGraphFromHome,
    openWorkshopFromHome,
    openHistoryFromHome,
    openResourceFromHome
  } = useWorkflowLineageHomeNavigation({
    acceptLineage,
    applyGraphState,
    clearGraphHistory,
    currentProjectId,
    i18n,
    requestHomeGraphFit,
    setActivePresentationFrameId,
    setActiveTab,
    setCustomColorGroups,
    setFilter,
    setHiddenNodeIds,
    setHomeVisible,
    setLoading,
    setNotice,
    setPresentationFrames,
    setSelectedNodeId,
    setSelectedNodeIds,
    setTextNodes,
    setGraphRevisionOverride,
    workflowSettings
  });

  const {
    focusBranchResources,
    openResourcesTab,
    openReviewIssues,
    openSqlStudioTable,
    searchResourcesFromHome,
    selectHomeResource,
    selectNode,
    selectResource,
    setSingleNodeSelection
  } = useWorkflowLineageNavigationActions({
    centerNode,
    hiddenNodeIds: hiddenNodeIdSet,
    i18n,
    nodeById,
    onNavigate,
    onSelect,
    requestHomeGraphFit,
    restoreNodesToGraph,
    setActiveTab,
    setFilter,
    setHomeVisible,
    setLeftCollapsed,
    setLocalQuery,
    setNotice,
    setRightCollapsed,
    setSelectedNodeId,
    setSelectedNodeIds,
    setToolbarSearchOpen,
    stats
  });

  const {
    canvasSelectionRect,
    draggingNodeId,
    finishCanvasPan,
    finishNodeDrag,
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasWheel,
    handleNodeClick,
    handleNodePointerDown,
    handleNodePointerMove,
    panning
  } = useWorkflowLineageCanvasInteractions({
    applyZoom,
    canvasInteractionMode,
    captureGraphEditSnapshot,
    recordGraphChange,
    selectNode,
    selectedNodeIds,
    selectedNodeIdSet,
    setLeftCollapsed,
    setNodePositions,
    setRightCollapsed,
    setSelectedNodeId,
    setSelectedNodeIds,
    setViewport,
    viewport
  });

  return {
    context: {
      i18n,
      currentProjectId,
      dataConnectionLineageGraph,
      codeLineageSeed
    },
    workspace: {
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
    setHiddenNodeIds,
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
    workflowNameEditing: workflowTitle.editing,
    workflowNameDraft: workflowTitle.draft,
    setWorkflowNameDraft: workflowTitle.setDraft,
    workflowNameSaving: workflowTitle.saving,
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
    codeLineageExpanded,
    selectedCodeLineageVertex,
    draggingNodeId,
    panning,
    canvasSelectionRect,
    canvasRef,
    codeLineage
    },
    graph: {
    nodes,
    branchResources,
    workflowName,
    workflowAudit,
    workflowDisplayName,
    workflowTitleEditable,
    canSaveGraph,
    artifactViewActive: Boolean(artifactResourceId),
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
    },
    bulk: {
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
    },
    graphView: {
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
    },
    commands: {
    startWorkflowNameEdit: workflowTitle.startEditing,
    cancelWorkflowNameEdit: workflowTitle.cancelEditing,
    saveWorkflowName: workflowTitle.save,
    saveRelationship,
    deleteRelationship,
    recordGraphChange,
    undoGraphChange,
    redoGraphChange,
    saveLayoutSnapshot,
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
    }
  };
}

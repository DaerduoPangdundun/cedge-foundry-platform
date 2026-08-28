import { useMemo, useRef, useState } from "react";
import type {
  WorkflowLineageAipUsageOutcome,
  WorkflowLineageGraphColorMode,
  WorkflowLineageGraphDependencyScope
} from "#shared/workflow-lineage";
import {
  codeLineageSessionStorageKey,
  defaultViewport,
  readWorkflowLineageLayout,
  workflowLineageLayoutStorageKey,
  type CanvasInteractionMode,
  type CanvasViewport,
  type CodeLineageSeed,
  type NodePosition,
  type ResourceFilter,
  type WorkflowLineageLayoutMode,
  type WorkflowTab
} from "../domain/WorkflowLineageModel";
import { workflowLineageRouteViewFromHref } from "../persistence/WorkflowLineageDraftSession";

export function useWorkflowLineageWorkspaceState({
  codeLineageSeed,
  currentProjectId
}: {
  codeLineageSeed: CodeLineageSeed | null;
  currentProjectId: string | null;
}) {
  const layoutStorageKey = useMemo(
    () => workflowLineageLayoutStorageKey(currentProjectId),
    [currentProjectId]
  );
  const codeLineageSessionKey = useMemo(() => codeLineageSeed
    ? codeLineageSessionStorageKey(
      currentProjectId ?? codeLineageSeed.resource.projectId,
      codeLineageSeed.resource.resourceId
    )
    : null, [codeLineageSeed, currentProjectId]);
  const initialRouteView = typeof window === "undefined"
    ? "home"
    : workflowLineageRouteViewFromHref(window.location.href);
  const [activeTab, setActiveTab] = useState<WorkflowTab>(initialRouteView === "history" ? "history" : "graph");
  const [filter, setFilter] = useState<ResourceFilter>("all");
  const [localQuery, setLocalQuery] = useState("");
  const [branchResourceQuery, setBranchResourceQuery] = useState("");
  const [toolbarSearchOpen, setToolbarSearchOpen] = useState(false);
  const [canvasInteractionMode, setCanvasInteractionMode] = useState<CanvasInteractionMode>("pan");
  const [graphColorMode, setGraphColorMode] = useState<WorkflowLineageGraphColorMode>("nodeType");
  const [aipUsageOutcome, setAipUsageOutcome] = useState<WorkflowLineageAipUsageOutcome>("attempted");
  const [aipUsagePanelOpen, setAipUsagePanelOpen] = useState(false);
  const [graphDependencyScope, setGraphDependencyScope] = useState<WorkflowLineageGraphDependencyScope>("all");
  const [graphLayoutMode, setGraphLayoutMode] = useState<WorkflowLineageLayoutMode>("hierarchy");
  const [hiddenNodeIds, setHiddenNodeIds] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [homeVisible, setHomeVisible] = useState(initialRouteView === "home");
  const [storedLayout, setStoredLayout] = useState(() => readWorkflowLineageLayout(layoutStorageKey));
  const [nodePositions, setNodePositions] = useState<Record<string, NodePosition>>(
    () => storedLayout.nodePositions ?? {}
  );
  const [viewport, setViewport] = useState<CanvasViewport>(() => storedLayout.viewport ?? defaultViewport);
  const [leftCollapsed, setLeftCollapsed] = useState(() => storedLayout.leftCollapsed ?? true);
  const [rightCollapsed, setRightCollapsed] = useState(() => storedLayout.rightCollapsed ?? true);
  const [previewCollapsed, setPreviewCollapsed] = useState(() => storedLayout.previewCollapsed ?? true);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const appliedDraftSessionRef = useRef("");
  const skipNextDraftSessionWriteRef = useRef(false);
  const appliedFocusResourceRef = useRef("");
  const skipNextLayoutWriteRef = useRef(false);

  return {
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
    setGraphLayoutMode,
    hiddenNodeIds,
    setHiddenNodeIds,
    selectedNodeId,
    setSelectedNodeId,
    selectedNodeIds,
    setSelectedNodeIds,
    homeVisible,
    setHomeVisible,
    storedLayout,
    setStoredLayout,
    nodePositions,
    setNodePositions,
    viewport,
    setViewport,
    leftCollapsed,
    setLeftCollapsed,
    rightCollapsed,
    setRightCollapsed,
    previewCollapsed,
    setPreviewCollapsed,
    canvasRef,
    appliedDraftSessionRef,
    skipNextDraftSessionWriteRef,
    appliedFocusResourceRef,
    skipNextLayoutWriteRef,
    layoutStorageKey,
    codeLineageSessionKey,
    initialRouteView
  };
}

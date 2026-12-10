import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { WorkflowLineageBranchResource, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import type { SectionId, Selection } from "../../../shared/types";
import { SQL_STUDIO_TABLE_ROUTE_PARAM } from "../../sql-studio/model/sqlStudioRoute";
import {
  branchResourceNodeId,
  type ResourceFilter,
  type WorkflowTab
} from "../domain/WorkflowLineageModel";

type NavigationActionsOptions = {
  centerNode: (node: WorkflowLineageNode) => void;
  hiddenNodeIds: ReadonlySet<string>;
  i18n: I18nApi;
  nodeById: ReadonlyMap<string, WorkflowLineageNode>;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
  requestHomeGraphFit: () => void;
  restoreNodesToGraph: (nodeIds: readonly string[]) => void;
  setActiveTab: Dispatch<SetStateAction<WorkflowTab>>;
  setFilter: Dispatch<SetStateAction<ResourceFilter>>;
  setHomeVisible: Dispatch<SetStateAction<boolean>>;
  setLeftCollapsed: Dispatch<SetStateAction<boolean>>;
  setLocalQuery: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setRightCollapsed: Dispatch<SetStateAction<boolean>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setToolbarSearchOpen: Dispatch<SetStateAction<boolean>>;
  stats: { blocked: number; partial: number };
};

export function useWorkflowLineageNavigationActions({
  centerNode,
  hiddenNodeIds,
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
}: NavigationActionsOptions) {
  const setSingleNodeSelection = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedNodeIds(nodeId ? [nodeId] : []);
    if (nodeId) setLeftCollapsed(false);
  }, [setLeftCollapsed, setSelectedNodeId, setSelectedNodeIds]);

  const openReviewIssues = useCallback(() => {
    setFilter("issues");
    setActiveTab("graph");
    setRightCollapsed(false);
    setNotice(i18n.t("workflowLineage.notice.proposed", {
      count: i18n.number(stats.partial + stats.blocked)
    }));
  }, [i18n, setActiveTab, setFilter, setNotice, setRightCollapsed, stats.blocked, stats.partial]);

  const openResourcesTab = useCallback(() => {
    setActiveTab("resources");
    setFilter("all");
    setLocalQuery("");
    setToolbarSearchOpen(false);
  }, [setActiveTab, setFilter, setLocalQuery, setToolbarSearchOpen]);

  const focusBranchResources = useCallback(() => {
    setFilter("all");
    setActiveTab("graph");
    setRightCollapsed(false);
  }, [setActiveTab, setFilter, setRightCollapsed]);

  const searchResourcesFromHome = useCallback((
    nextQuery = "",
    nextFilter: ResourceFilter = "all"
  ) => {
    const trimmedQuery = nextQuery.trim();
    setHomeVisible(false);
    setActiveTab("graph");
    setFilter(nextFilter);
    setLeftCollapsed(true);
    setRightCollapsed(true);
    setToolbarSearchOpen(Boolean(trimmedQuery));
    setLocalQuery(trimmedQuery);
  }, [
    setActiveTab,
    setFilter,
    setHomeVisible,
    setLeftCollapsed,
    setLocalQuery,
    setRightCollapsed,
    setToolbarSearchOpen
  ]);

  const selectHomeResource = useCallback((resource: WorkflowLineageBranchResource) => {
    const nextNodeId = nodeById.has(branchResourceNodeId(resource.id))
      ? branchResourceNodeId(resource.id)
      : resource.nodeId;
    setHomeVisible(false);
    setActiveTab("graph");
    setFilter("all");
    if (nextNodeId) {
      if (hiddenNodeIds.has(nextNodeId)) restoreNodesToGraph([nextNodeId]);
      else setSingleNodeSelection(nextNodeId);
    }
    requestHomeGraphFit();
    onSelect({ type: "workflowLineageBranchResource", id: resource.id, payload: resource.payload ?? resource });
  }, [
    hiddenNodeIds,
    nodeById,
    onSelect,
    requestHomeGraphFit,
    restoreNodesToGraph,
    setActiveTab,
    setFilter,
    setHomeVisible,
    setSingleNodeSelection
  ]);

  const selectNode = useCallback((node: WorkflowLineageNode) => {
    setSingleNodeSelection(node.id);
  }, [setSingleNodeSelection]);

  const selectResource = useCallback((resource: WorkflowLineageBranchResource) => {
    setActiveTab("graph");
    const nextNodeId = nodeById.has(branchResourceNodeId(resource.id))
      ? branchResourceNodeId(resource.id)
      : resource.nodeId;
    if (nextNodeId) {
      if (hiddenNodeIds.has(nextNodeId)) {
        setFilter("all");
        restoreNodesToGraph([nextNodeId]);
      } else {
        setSingleNodeSelection(nextNodeId);
        const node = nodeById.get(nextNodeId);
        if (node) centerNode(node);
      }
    }
    onSelect({ type: "workflowLineageBranchResource", id: resource.id, payload: resource.payload ?? resource });
  }, [centerNode, hiddenNodeIds, nodeById, onSelect, restoreNodesToGraph, setActiveTab, setFilter, setSingleNodeSelection]);

  const openSqlStudioTable = useCallback((tableId: string) => {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set(SQL_STUDIO_TABLE_ROUTE_PARAM, tableId);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    onNavigate("sqlStudio");
  }, [onNavigate]);

  return {
    focusBranchResources,
    openResourcesTab,
    openReviewIssues,
    openSqlStudioTable,
    searchResourcesFromHome,
    selectHomeResource,
    selectNode,
    selectResource,
    setSingleNodeSelection
  };
}

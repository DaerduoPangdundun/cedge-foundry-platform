import {
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction
} from "react";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphState,
  WorkflowLineageNode,
  WorkflowLineagePresentationFrame,
  WorkflowLineageResponse,
  WorkflowLineageSettings,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import {
  workflowLineageDirectionalSelectionNodeIds,
  type ResourceFilter,
  type WorkflowTab
} from "../domain/WorkflowLineageModel";
import { loadWorkflowLineage } from "../client/workflowLineageClient";
import {
  replaceWorkflowLineageRouteView,
  replaceWorkflowLineageResourceEntryRoute,
  replaceWorkflowLineageWorkshopLandingRoute,
  type WorkflowLineageGraphEntryMode,
  type WorkflowLineageRouteView
} from "../persistence/WorkflowLineageDraftSession";
import { workflowLineageLoadErrorMessage } from "../domain/workflowLineageErrors";
import { workflowLineageResourceContext } from "../domain/WorkflowLineageImpact";

export function workflowLineageWorkshopLandingGraphSelection(
  response: WorkflowLineageResponse,
  draftId: string
): { hiddenNodeIds: string[]; workshopNodeId: string } | null {
  const workshopNodeId = `workshop-${draftId.replace(/[^a-zA-Z0-9:_-]+/g, "-")}`;
  const workshopNode = response.nodes.find((node) => node.id === workshopNodeId && node.kind === "workshop");
  if (!workshopNode) return null;
  const memberNodeIds = workflowLineageDirectionalSelectionNodeIds(
    response.nodes,
    response.edges,
    [workshopNode.id],
    "upstream",
    false
  );
  return {
    hiddenNodeIds: response.nodes.filter((node) => !memberNodeIds.has(node.id)).map((node) => node.id),
    workshopNodeId
  };
}

export function useWorkflowLineageHomeNavigation({
  acceptLineage,
  applyGraphState,
  clearGraphHistory,
  currentProjectId,
  i18n,
  requestHomeGraphFit,
  setRouteView = replaceWorkflowLineageRouteView,
  setActivePresentationFrameId,
  setActiveTab,
  setFilter,
  setCustomColorGroups,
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
}: {
  acceptLineage: (lineage: WorkflowLineageResponse) => WorkflowLineageResponse | null;
  applyGraphState: (graph: WorkflowLineageGraphState, availableNodes?: WorkflowLineageNode[], revision?: string) => void;
  clearGraphHistory: () => void;
  currentProjectId: string | null;
  i18n: I18nApi;
  requestHomeGraphFit: () => void;
  setRouteView?: (view: WorkflowLineageRouteView, entryMode?: WorkflowLineageGraphEntryMode) => void;
  setActivePresentationFrameId: Dispatch<SetStateAction<string | null>>;
  setActiveTab: Dispatch<SetStateAction<WorkflowTab>>;
  setFilter: Dispatch<SetStateAction<ResourceFilter>>;
  setCustomColorGroups: Dispatch<SetStateAction<WorkflowLineageCustomColorGroup[]>>;
  setHiddenNodeIds: Dispatch<SetStateAction<string[]>>;
  setHomeVisible: Dispatch<SetStateAction<boolean>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setPresentationFrames: Dispatch<SetStateAction<WorkflowLineagePresentationFrame[]>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setTextNodes: Dispatch<SetStateAction<WorkflowLineageTextNode[]>>;
  setGraphRevisionOverride?: (revision: string | undefined) => void;
  workflowSettings: WorkflowLineageSettings | null;
}) {
  const graphLoadRequestRef = useRef(0);

  useEffect(() => {
    graphLoadRequestRef.current += 1;
    return () => { graphLoadRequestRef.current += 1; };
  }, [currentProjectId]);

  function resetToEmptyGraph() {
    setHiddenNodeIds([]);
    setSelectedNodeId("");
    setSelectedNodeIds([]);
    setCustomColorGroups([]);
    setTextNodes([]);
    setPresentationFrames([]);
    setActivePresentationFrameId(null);
    clearGraphHistory();
    requestHomeGraphFit();
  }

  async function openGraphFromHome() {
    setHomeVisible(false);
    setActiveTab("graph");
    setFilter("all");
    const savedGraph = workflowSettings?.graph;
    setRouteView("graph", savedGraph ? "saved" : "blank");
    const requestId = ++graphLoadRequestRef.current;
    if (!savedGraph) {
      resetToEmptyGraph();
      setLoading(true);
      setNotice(null);
      void loadWorkflowLineage(currentProjectId, i18n.locale)
        .then((loaded) => {
          if (graphLoadRequestRef.current !== requestId) return;
          const response = acceptLineage(loaded);
          if (!response) return;
          if (response.settings.graph) {
            setRouteView("graph", "saved");
            applyGraphState(response.settings.graph, response.nodes, response.settings.graphRevision);
            setNotice(i18n.t("workflowLineage.notice.graphOpened"));
            return;
          }
          setRouteView("graph", "blank");
          setGraphRevisionOverride?.(response.settings.graphRevision);
          setHiddenNodeIds(response.nodes.map((node) => node.id));
        })
        .catch((error: unknown) => {
          if (graphLoadRequestRef.current !== requestId) return;
          setNotice(i18n.t("workflowLineage.home.loadFailed", {
            message: workflowLineageLoadErrorMessage(error, i18n)
          }));
        })
        .finally(() => {
          if (graphLoadRequestRef.current === requestId) setLoading(false);
        });
      return true;
    }
    setLoading(true);
    setNotice(null);
    try {
      const loaded = await loadWorkflowLineage(currentProjectId, i18n.locale);
      if (graphLoadRequestRef.current !== requestId) return false;
      const response = acceptLineage(loaded);
      if (!response) return false;
      const currentSavedGraph = response.settings.graph;
      if (currentSavedGraph) {
        setRouteView("graph", "saved");
        applyGraphState(currentSavedGraph, response.nodes, response.settings.graphRevision);
        setNotice(i18n.t("workflowLineage.notice.graphOpened"));
        return true;
      }
      setRouteView("graph", "blank");
      resetToEmptyGraph();
      setGraphRevisionOverride?.(response.settings.graphRevision);
      setHiddenNodeIds(response.nodes.map((node) => node.id));
      return true;
    } catch (error) {
      if (graphLoadRequestRef.current !== requestId) return false;
      setHomeVisible(true);
      setNotice(i18n.t("workflowLineage.home.loadFailed", {
        message: workflowLineageLoadErrorMessage(error, i18n)
      }));
      return false;
    } finally {
      if (graphLoadRequestRef.current === requestId) setLoading(false);
    }
  }

  async function openWorkshopFromHome(draftId: string) {
    if (!currentProjectId) return;
    const requestId = ++graphLoadRequestRef.current;
    setLoading(true);
    setNotice(null);
    try {
      const loaded = await loadWorkflowLineage(currentProjectId, i18n.locale);
      if (requestId !== graphLoadRequestRef.current) return;
      if (!workflowLineageWorkshopLandingGraphSelection(loaded, draftId)) {
        throw new Error(i18n.t("workflowLineage.home.workshopUnavailable"));
      }
      if (!acceptLineage(loaded)) return;
      resetToEmptyGraph();
      replaceWorkflowLineageWorkshopLandingRoute(draftId);
      setActiveTab("graph");
      setFilter("all");
      setHomeVisible(false);
    } catch (error) {
      if (requestId === graphLoadRequestRef.current) setNotice(i18n.t("workflowLineage.home.loadFailed", {
        message: workflowLineageLoadErrorMessage(error, i18n)
      }));
    } finally {
      if (requestId === graphLoadRequestRef.current) setLoading(false);
    }
  }

  function openHistoryFromHome() {
    graphLoadRequestRef.current += 1;
    setRouteView("history");
    setHomeVisible(false);
    setActiveTab("history");
    setFilter("all");
  }

  async function openResourceFromHome(nodeId: string) {
    if (!currentProjectId) return;
    const requestId = ++graphLoadRequestRef.current;
    setLoading(true);
    setNotice(null);
    try {
      const response = await loadWorkflowLineage(currentProjectId, i18n.locale);
      if (requestId !== graphLoadRequestRef.current) return;
      const context = workflowLineageResourceContext(response.nodes, response.edges, nodeId);
      if (!context.size) throw new Error(i18n.t("workflowLineage.noResources"));
      if (!acceptLineage(response)) return;
      // Exploring a resource must not replace the project's saved graph.
      resetToEmptyGraph();
      setHiddenNodeIds(response.nodes.filter(node => !context.has(node.id)).map(node => node.id));
      setSelectedNodeId(nodeId);
      setSelectedNodeIds([nodeId]);
      setActiveTab("graph");
      setFilter("all");
      setHomeVisible(false);
      setRouteView("graph");
      replaceWorkflowLineageResourceEntryRoute(nodeId, "workflowLineage");
      requestHomeGraphFit();
    } catch (error) {
      if (requestId === graphLoadRequestRef.current) setNotice(i18n.t("workflowLineage.home.loadFailed", {
        message: workflowLineageLoadErrorMessage(error, i18n)
      }));
    } finally {
      if (requestId === graphLoadRequestRef.current) setLoading(false);
    }
  }

  return {
    openGraphFromHome,
    openWorkshopFromHome,
    openHistoryFromHome,
    openResourceFromHome
  };
}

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
  replaceWorkflowLineageWorkshopLandingRoute,
  type WorkflowLineageGraphEntryMode,
  type WorkflowLineageRouteView
} from "../persistence/WorkflowLineageDraftSession";
import { workflowLineageLoadErrorMessage } from "../domain/workflowLineageErrors";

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
  setLineage,
  setLoading,
  setNotice,
  setPresentationFrames,
  setSelectedNodeId,
  setSelectedNodeIds,
  setTextNodes,
  setWorkflowSettings,
  workflowSettings
}: {
  applyGraphState: (graph: WorkflowLineageGraphState, availableNodes?: WorkflowLineageNode[]) => void;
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
  setLineage: Dispatch<SetStateAction<WorkflowLineageResponse | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setPresentationFrames: Dispatch<SetStateAction<WorkflowLineagePresentationFrame[]>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setTextNodes: Dispatch<SetStateAction<WorkflowLineageTextNode[]>>;
  setWorkflowSettings: Dispatch<SetStateAction<WorkflowLineageSettings | null>>;
  workflowSettings: WorkflowLineageSettings | null;
}) {
  const graphLoadRequestRef = useRef(0);

  useEffect(() => {
    graphLoadRequestRef.current += 1;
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
        .then((response) => {
          if (graphLoadRequestRef.current !== requestId) return;
          setLineage(response);
          setWorkflowSettings(response.settings);
          if (response.settings.graph) {
            setRouteView("graph", "saved");
            applyGraphState(response.settings.graph, response.nodes);
            setNotice(i18n.t("workflowLineage.notice.graphOpened"));
            return;
          }
          setRouteView("graph", "blank");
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
      const response = await loadWorkflowLineage(currentProjectId, i18n.locale);
      if (graphLoadRequestRef.current !== requestId) return false;
      setLineage(response);
      setWorkflowSettings(response.settings);
      const currentSavedGraph = response.settings.graph;
      if (currentSavedGraph) {
        setRouteView("graph", "saved");
        applyGraphState(currentSavedGraph, response.nodes);
        setNotice(i18n.t("workflowLineage.notice.graphOpened"));
        return true;
      }
      setRouteView("graph", "blank");
      resetToEmptyGraph();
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

  function openWorkshopFromHome(draftId: string) {
    replaceWorkflowLineageWorkshopLandingRoute(draftId);
    setHomeVisible(false);
    setActiveTab("graph");
    setFilter("all");
    setLoading(true);
    setNotice(null);
  }

  function openHistoryFromHome() {
    setRouteView("history");
    setHomeVisible(false);
    setActiveTab("history");
    setFilter("all");
  }

  return {
    openGraphFromHome,
    openWorkshopFromHome,
    openHistoryFromHome
  };
}

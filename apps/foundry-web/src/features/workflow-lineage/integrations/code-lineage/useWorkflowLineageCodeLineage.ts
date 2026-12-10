import { useEffect, useRef, useState } from "react";
import type { FoundryData, Selection } from "../../../../shared/types";
import {
  codeLineageDataSourcesFromRegistry,
  codeLineageSeedFromSelection,
  readCodeLineageSessionState,
  writeCodeLineageSessionState,
  type CodeLineageDataSource,
  type CodeLineageSessionState
} from "../../domain/WorkflowLineageModel";
import { readSavedCodeLineageLayout, saveCodeLineageLayout, type SavedCodeLineageLayout } from "../../persistence/CodeLineageSessionPersistence";

type CodeLineageSeed = NonNullable<ReturnType<typeof codeLineageSeedFromSelection>>;
type CodeLineageHistory = {
  current: CodeLineageSessionState;
  past: CodeLineageSessionState[];
  future: CodeLineageSessionState[];
};

const emptyGraph: CodeLineageSessionState = { expanded: false, selectedVertexId: null, vertices: [] };
const historyLimit = 40;

function initialHistory(current = emptyGraph): CodeLineageHistory {
  return { current, past: [], future: [] };
}

export function useWorkflowLineageCodeLineage({
  dataConnection,
  onActivate,
  onNavigateToDataset,
  seed,
  sessionKey
}: {
  dataConnection: FoundryData["dataConnection"];
  onActivate: () => void;
  onNavigateToDataset: (selection: Selection) => void;
  seed: CodeLineageSeed | null;
  sessionKey: string | null;
}) {
  const [vertexPanelOpen, setVertexPanelOpen] = useState(false);
  const [detailsCollapsed, setDetailsCollapsed] = useState(false);
  const [history, setHistory] = useState(() => initialHistory());
  const [savedLayout, setSavedLayout] = useState<SavedCodeLineageLayout | null>(null);
  const addVertexButtonRef = useRef<HTMLButtonElement | null>(null);
  const vertexPanelTriggerRef = useRef<HTMLElement | null>(null);
  const skipNextSessionWriteRef = useRef(false);
  const graph = history.current;
  const { expanded, selectedVertexId, vertices } = graph;
  const selectedVertex = vertices.find((vertex) => vertex.id === selectedVertexId) ?? null;
  const detailsPanelOpen = Boolean(selectedVertex) && !detailsCollapsed && !vertexPanelOpen;

  useEffect(() => {
    if (!seed) return;
    const restored = sessionKey
      ? readCodeLineageSessionState(sessionKey)
      : emptyGraph;
    const availableSources = codeLineageDataSourcesFromRegistry(
      dataConnection,
      seed.resource,
      seed.datasetName
    );
    const availableSourceIds = new Set(availableSources.map((source) => source.id));
    const restoredVertices = availableSourceIds.size
      ? restored.vertices.filter((vertex) => availableSourceIds.has(vertex.id))
      : restored.vertices;
    const restoredSelectedVertexId = restored.selectedVertexId
      && restoredVertices.some((vertex) => vertex.id === restored.selectedVertexId)
      ? restored.selectedVertexId
      : null;
    skipNextSessionWriteRef.current = true;
    onActivate();
    setVertexPanelOpen(false);
    setDetailsCollapsed(false);
    setSavedLayout(sessionKey ? readSavedCodeLineageLayout(sessionKey) : null);
    setHistory(initialHistory({
      ...restored,
      expanded: Boolean(restored.expanded && restoredVertices.length),
      selectedVertexId: restoredSelectedVertexId,
      vertices: restoredVertices
    }));
  }, [seed?.resource.resourceId, sessionKey]);

  useEffect(() => {
    if (!sessionKey) return;
    if (skipNextSessionWriteRef.current) {
      skipNextSessionWriteRef.current = false;
      return;
    }
    writeCodeLineageSessionState(sessionKey, graph);
  }, [graph, sessionKey]);

  function editGraph(update: (current: CodeLineageSessionState) => CodeLineageSessionState) {
    setHistory(({ current, past, future }) => {
      const next = update(current);
      if (next === current) return { current, past, future };
      return { current: next, past: [...past.slice(1 - historyLimit), current], future: [] };
    });
  }

  function undo() {
    setHistory((state) => {
      const previous = state.past.at(-1);
      return previous
        ? { current: previous, past: state.past.slice(0, -1), future: [state.current, ...state.future] }
        : state;
    });
  }

  function redo() {
    setHistory((state) => {
      const next = state.future[0];
      return next
        ? { current: next, past: [...state.past, state.current], future: state.future.slice(1) }
        : state;
    });
  }

  function setSelectedVertexId(id: string | null) {
    setHistory((state) => state.current.selectedVertexId === id
      ? state
      : { ...state, current: { ...state.current, selectedVertexId: id } });
  }

  function addDataSource(source: CodeLineageDataSource) {
    setDetailsCollapsed(false);
    if (vertices.some((vertex) => vertex.id === source.id)) {
      setSelectedVertexId(source.id);
      return;
    }
    editGraph((current) => ({
      ...current,
      selectedVertexId: source.id,
      vertices: [...current.vertices, source]
    }));
  }

  function removeDataSource(sourceId: string) {
    editGraph((current) => {
      const remaining = current.vertices.filter((vertex) => vertex.id !== sourceId);
      if (remaining.length === current.vertices.length) return current;
      return {
        ...current,
        expanded: current.expanded && remaining.length > 0,
        selectedVertexId: current.selectedVertexId === sourceId ? null : current.selectedVertexId,
        vertices: remaining
      };
    });
  }

  function openDataset() {
    if (!seed) return;
    onNavigateToDataset({
      type: "projectDataset",
      id: seed.resource.resourceId,
      payload: {
        ...seed.resource,
        ...(seed.previewTable ? { previewTable: seed.previewTable } : {})
      }
    });
  }

  function openVertexPanel(trigger?: HTMLElement) {
    vertexPanelTriggerRef.current = trigger ?? addVertexButtonRef.current;
    setVertexPanelOpen(true);
  }

  function closeVertexPanel() {
    setVertexPanelOpen(false);
    const trigger = vertexPanelTriggerRef.current;
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : addVertexButtonRef.current)?.focus());
  }

  function toggleDetailsPanel() {
    setVertexPanelOpen(false);
    setDetailsCollapsed(detailsPanelOpen);
  }

  function closePanels() {
    setVertexPanelOpen(false);
    setDetailsCollapsed(true);
  }

  function selectVertex(id: string) {
    setDetailsCollapsed(false);
    if (expanded) {
      setSelectedVertexId(id);
      return;
    }
    editGraph((current) => ({ ...current, expanded: true, selectedVertexId: id }));
  }

  function saveLayout() {
    if (!sessionKey || !vertices.length) return false;
    const layout: SavedCodeLineageLayout = {
      colorNodes: graph.colorNodes !== false,
      expanded,
      selectedVertexId,
      showLegend: graph.showLegend !== false,
      sourceIds: vertices.map((vertex) => vertex.id)
    };
    if (!saveCodeLineageLayout(sessionKey, layout)) return false;
    setSavedLayout(layout);
    return true;
  }

  function openSavedLayout() {
    if (!savedLayout || !seed || !dataConnection) return false;
    const available = new Map(codeLineageDataSourcesFromRegistry(dataConnection, seed.resource, seed.datasetName)
      .map((source) => [source.id, source]));
    const restored = savedLayout.sourceIds.flatMap((id) => available.get(id) ?? []);
    if (!restored.length) return false;
    editGraph(() => ({
      colorNodes: savedLayout.colorNodes,
      expanded: savedLayout.expanded,
      selectedVertexId: restored.some((vertex) => vertex.id === savedLayout.selectedVertexId)
        ? savedLayout.selectedVertexId
        : null,
      showLegend: savedLayout.showLegend,
      vertices: restored
    }));
    setVertexPanelOpen(false);
    setDetailsCollapsed(false);
    return true;
  }

  function reset() {
    setVertexPanelOpen(false);
    setDetailsCollapsed(false);
    setHistory(initialHistory());
  }

  return {
    addDataSource,
    addVertexButtonRef,
    canRedo: history.future.length > 0,
    canUndo: history.past.length > 0,
    closeDetailsPanel: () => setDetailsCollapsed(true),
    closePanels,
    closeVertexPanel,
    colorNodes: graph.colorNodes !== false,
    detailsPanelOpen,
    expanded,
    openDataset,
    openSavedLayout,
    openVertexPanel,
    removeDataSource,
    redo,
    reset,
    savedLayoutAvailable: Boolean(dataConnection && savedLayout),
    saveLayout,
    selectVertex,
    selectedVertex,
    selectedVertexId,
    setColorNodes: (colorNodes: boolean) => editGraph((current) => ({ ...current, colorNodes })),
    setExpanded: (nextExpanded: boolean) => editGraph((current) => current.vertices.length
      ? { ...current, expanded: nextExpanded }
      : current),
    showLegend: graph.showLegend !== false,
    toggleDetailsPanel,
    toggleLegend: () => editGraph((current) => ({ ...current, showLegend: current.showLegend === false })),
    undo,
    vertexPanelOpen,
    vertices
  };
}

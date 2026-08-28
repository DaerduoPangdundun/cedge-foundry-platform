import { useEffect, useMemo, useRef, useState } from "react";
import type { FoundryData, Selection } from "../../../../shared/types";
import {
  codeLineageDataSourcesFromRegistry,
  codeLineageSeedFromSelection,
  readCodeLineageSessionState,
  writeCodeLineageSessionState,
  type CodeLineageDataSource
} from "../../domain/WorkflowLineageModel";

type CodeLineageSeed = NonNullable<ReturnType<typeof codeLineageSeedFromSelection>>;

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
  const [vertices, setVertices] = useState<CodeLineageDataSource[]>([]);
  const [selectedVertexId, setSelectedVertexId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const addVertexButtonRef = useRef<HTMLButtonElement | null>(null);
  const skipNextSessionWriteRef = useRef(false);
  const selectedVertex = useMemo(
    () => vertices.find((vertex) => vertex.id === selectedVertexId) ?? null,
    [selectedVertexId, vertices]
  );

  useEffect(() => {
    if (!seed) return;
    const restored = sessionKey
      ? readCodeLineageSessionState(sessionKey)
      : { expanded: false, selectedVertexId: null, vertices: [] };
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
    setVertices(restoredVertices);
    setSelectedVertexId(restoredSelectedVertexId);
    setExpanded(Boolean(restored.expanded && restoredVertices.length));
  }, [seed?.resource.resourceId, sessionKey]);

  useEffect(() => {
    if (!sessionKey) return;
    if (skipNextSessionWriteRef.current) {
      skipNextSessionWriteRef.current = false;
      return;
    }
    writeCodeLineageSessionState(sessionKey, {
      expanded,
      selectedVertexId,
      vertices
    });
  }, [expanded, selectedVertexId, sessionKey, vertices]);

  function addDataSource(source: CodeLineageDataSource) {
    setVertices((current) => (
      current.some((vertex) => vertex.id === source.id) ? current : [...current, source]
    ));
    setSelectedVertexId(source.id);
  }

  function removeDataSource(sourceId: string) {
    const nextVertices = vertices.filter((vertex) => vertex.id !== sourceId);
    setVertices(nextVertices);
    setSelectedVertexId(null);
    if (!nextVertices.length) setExpanded(false);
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

  function closeVertexPanel() {
    setVertexPanelOpen(false);
    requestAnimationFrame(() => addVertexButtonRef.current?.focus());
  }

  function selectVertex(id: string) {
    setSelectedVertexId(id);
    setExpanded(true);
  }

  function reset() {
    setVertexPanelOpen(false);
    setVertices([]);
    setSelectedVertexId(null);
    setExpanded(false);
  }

  return {
    addDataSource,
    addVertexButtonRef,
    closeVertexPanel,
    expanded,
    openDataset,
    openVertexPanel: () => setVertexPanelOpen(true),
    removeDataSource,
    reset,
    selectVertex,
    selectedVertex,
    selectedVertexId,
    setSelectedVertexId,
    vertexPanelOpen,
    vertices
  };
}

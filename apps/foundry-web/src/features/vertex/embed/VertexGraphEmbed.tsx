import type { PlatformObjectRecord } from "#shared/objects";
import {
  parseVertexGraphDocumentEnvelope,
  type VertexGraphState
} from "#shared/vertex";
import { Button, Callout, Intent, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ObjectType } from "../../../shared/types";
import { VertexCanvas } from "../canvas/VertexCanvas";
import {
  getVertexGraph,
  loadVertexObjectSet,
  traverseVertexLink
} from "../client/vertexClient";
import { mapVertexRuntimeQueries } from "../client/vertexRuntimeQueryScheduler";
import {
  buildVertexEdges,
  layoutVertexNodes,
  type VertexRuntimeNode
} from "../domain/vertexGraphModel";
import { VertexEventTimeline } from "../timeline/VertexEventTimeline";
import { VertexTimeSelectionBar } from "../timeline/VertexTimeSelectionBar";
import "../styles/Vertex.css";
import { useI18n } from "../../../i18n/context";

export interface VertexGraphEmbedProps {
  projectId: string;
  resourceId: string;
  refreshKey?: string;
  objectTypes: ObjectType[];
  readOnly?: boolean;
  enableTransition?: boolean;
  enablePngExport?: boolean;
  showLegend?: boolean;
  showTimeSelection?: boolean;
  enableTimeline?: boolean;
  timelineOpen?: boolean;
  showInfoPanel?: boolean;
  enableAddObject?: boolean;
  incompleteInputsMessage?: string;
  onSelectedObjectsChange?: (records: PlatformObjectRecord[]) => void;
  onVisibleObjectsChange?: (records: PlatformObjectRecord[]) => void;
}

function vertexRoute(projectId: string, resourceId: string): string {
  const params = new URLSearchParams({ section: "vertex", projectId, vertexGraphId: resourceId });
  return `/foundry/?${params.toString()}`;
}

async function downloadGraphPng(container: HTMLElement, title: string, errors: { notRendered: string; unavailable: string }): Promise<void> {
  const svg = container.querySelector("svg");
  if (!svg) throw new Error(errors.notRendered);
  const serialized = new XMLSerializer().serializeToString(svg);
  const source = URL.createObjectURL(new Blob([serialized], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 720;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(errors.unavailable);
    context.fillStyle = "#f8f9fa";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const download = document.createElement("a");
    download.download = `${title.trim().replace(/[^a-z0-9_-]+/gi, "-") || "vertex-graph"}.png`;
    download.href = canvas.toDataURL("image/png");
    download.click();
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function VertexGraphEmbed({
  projectId,
  resourceId,
  refreshKey = "",
  objectTypes,
  readOnly = true,
  enableTransition = true,
  enablePngExport = false,
  showLegend = true,
  showTimeSelection = true,
  enableTimeline = true,
  timelineOpen = true,
  showInfoPanel = true,
  enableAddObject = false,
  incompleteInputsMessage,
  onSelectedObjectsChange,
  onVisibleObjectsChange
}: VertexGraphEmbedProps) {
  const i18n = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [graph, setGraph] = useState<VertexGraphState | null>(null);
  const [recordsByLayer, setRecordsByLayer] = useState<Map<string, PlatformObjectRecord[]>>(new Map());
  const [linkedIds, setLinkedIds] = useState<Map<string, Set<string>>>(new Map());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!projectId || !resourceId) {
      setGraph(null);
      setRecordsByLayer(new Map());
      setLinkedIds(new Map());
      setError("");
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    void (async () => {
      const response = await getVertexGraph(projectId, resourceId);
      const document = parseVertexGraphDocumentEnvelope(response.resource.metadata?.content);
      if (!document) throw new Error(i18n.t("vertex.unsupportedResource"));
      const layerResults = await mapVertexRuntimeQueries(document.graph.layers, async (layer) => {
        const objectSet = await loadVertexObjectSet(projectId, resourceId, layer.savedObjectSetId);
        return [layer.id, objectSet.records] as const;
      });
      const nextRecords = new Map<string, PlatformObjectRecord[]>(layerResults);
      const relationRequests = document.graph.relationships.flatMap((relationship) => (
        (nextRecords.get(relationship.sourceLayerId) ?? []).slice(0, 30).map((record) => ({ relationship, record }))
      ));
      const relationResults = await mapVertexRuntimeQueries(relationRequests, async ({ relationship, record }) => {
        try {
          const traversal = await traverseVertexLink({
            projectId,
            resourceId,
            objectTypeId: record.objectTypeId,
            objectId: record.objectId,
            linkTypeId: relationship.linkTypeId,
            direction: relationship.direction
          });
          return [`${relationship.id}:${record.objectId}`, new Set(traversal.objectIds)] as const;
        } catch {
          return [`${relationship.id}:${record.objectId}`, new Set<string>()] as const;
        }
      });
      if (cancelled) return;
      setGraph(document.graph);
      setRecordsByLayer(nextRecords);
      setLinkedIds(new Map(relationResults));
      setSelectedNodeId(null);
    })().catch((cause: unknown) => {
      if (!cancelled) {
        setGraph(null);
        setRecordsByLayer(new Map());
        setLinkedIds(new Map());
        setError(cause instanceof Error ? cause.message : i18n.t("vertex.loadFailed"));
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [i18n, projectId, refreshKey, resourceId]);

  const nodes = useMemo(
    () => graph ? layoutVertexNodes(graph, recordsByLayer, 1200, 720) : [],
    [graph, recordsByLayer]
  );
  const edges = useMemo(
    () => graph ? buildVertexEdges(graph, nodes, linkedIds) : [],
    [graph, linkedIds, nodes]
  );
  const visibleRecords = useMemo(
    () => nodes.flatMap((node) => node.record ? [node.record] : []),
    [nodes]
  );

  useEffect(() => { onVisibleObjectsChange?.(visibleRecords); }, [onVisibleObjectsChange, visibleRecords]);

  function selectNode(node: VertexRuntimeNode) {
    setSelectedNodeId(node.id);
    onSelectedObjectsChange?.(node.record ? [node.record] : []);
  }

  if (!projectId || !resourceId) {
    return <Callout icon="graph" title={i18n.t("vertex.inputRequired")}>{incompleteInputsMessage ?? i18n.t("vertex.defaultInputMessage")}</Callout>;
  }
  if (loading) return <div className="workshop-vertex-status"><Spinner size={24} /><span>{i18n.t("vertex.loadingGraph")}</span></div>;
  if (error) return <Callout intent={Intent.DANGER} icon="error" title={i18n.t("vertex.graphUnavailable")}>{error}</Callout>;
  if (!graph) return null;

  const selected = nodes.find((node) => node.id === selectedNodeId)?.record ?? null;
  return (
    <div className="workshop-vertex-embed" ref={containerRef}>
      <header className="workshop-vertex-embed__toolbar">
        <div><strong>{graph.title}</strong><Tag minimal>{readOnly ? i18n.t("vertex.readOnly") : i18n.t("vertex.governed")}</Tag></div>
        <div>
          {enablePngExport ? <Button small minimal icon="media" loading={exporting} onClick={() => {
            if (!containerRef.current) return;
            setExporting(true);
            void downloadGraphPng(containerRef.current, graph.title, { notRendered: i18n.t("vertex.pngNotRendered"), unavailable: i18n.t("vertex.pngUnavailable") }).finally(() => setExporting(false));
          }}>{i18n.t("vertex.exportPng")}</Button> : null}
          {enableTransition ? <Button small icon="open-application" onClick={() => { window.location.href = vertexRoute(projectId, resourceId); }}>{i18n.t("vertex.openInVertex")}</Button> : null}
        </div>
      </header>
      {showTimeSelection ? (
        <VertexTimeSelectionBar graph={graph} canWrite loading={false} activeAt={null} onChange={setGraph} />
      ) : null}
      <div className={`workshop-vertex-embed__body${showInfoPanel ? " has-info" : ""}`}>
        <VertexCanvas
          graph={graph}
          nodes={nodes}
          edges={edges}
          objectTypes={objectTypes}
          selectedNodeId={selectedNodeId}
          showAddObjects={!readOnly && enableAddObject}
          showLegend={showLegend}
          onAddObjects={() => { window.location.href = vertexRoute(projectId, resourceId); }}
          onSelectNode={selectNode}
        />
        {showInfoPanel ? (
          <aside className="workshop-vertex-embed__info">
            <strong>{selected?.displayName ?? i18n.t("vertex.selection")}</strong>
            {selected ? <><small>{selected.objectTypeId}</small><dl>{Object.entries(selected.properties).slice(0, 12).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value ?? "")}</dd></div>)}</dl></> : <p>{i18n.t("vertex.inspectSelection")}</p>}
          </aside>
        ) : null}
      </div>
      {enableTimeline && timelineOpen ? <VertexEventTimeline graph={graph} recordsByLayer={recordsByLayer} objectTypes={objectTypes} onChange={setGraph} /> : null}
    </div>
  );
}

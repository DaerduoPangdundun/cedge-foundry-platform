import type { PlatformObjectRecord } from "#shared/objects";
import type {
  VertexGraphFilter,
  VertexGraphLayer,
  VertexGraphLayout,
  VertexGraphRelationship,
  VertexGraphState
} from "#shared/vertex";

export interface VertexRuntimeNode {
  id: string;
  layerId: string;
  record: PlatformObjectRecord | null;
  x: number;
  y: number;
  aggregate?: {
    hiddenCount: number;
    totalCount: number;
  };
}

export interface VertexRuntimeEdge {
  id: string;
  relationshipId: string;
  sourceNodeId: string;
  targetNodeId: string;
}

export function vertexNodeId(layerId: string, objectId: string): string {
  return `${layerId}:${objectId}`;
}

export function recordMatchesVertexFilters(
  record: PlatformObjectRecord,
  filters: readonly VertexGraphFilter[]
): boolean {
  return filters.every((filter) => {
    const raw = record.properties[filter.propertyId];
    const values = Array.isArray(raw) ? raw.map(String) : [String(raw ?? "")];
    const matches = values.some((value) => filter.values.includes(value));
    return filter.operator === "include" ? matches : !matches;
  });
}

export function vertexLayerRecords(
  layer: VertexGraphLayer,
  records: readonly PlatformObjectRecord[],
  filters: readonly VertexGraphFilter[]
): PlatformObjectRecord[] {
  const layerFilters = filters.filter((filter) => filter.layerId === layer.id);
  return records.filter((record) => record.objectTypeId === layer.objectTypeId && recordMatchesVertexFilters(record, layerFilters));
}

export function layoutVertexNodes(
  graph: VertexGraphState,
  recordsByLayer: ReadonlyMap<string, readonly PlatformObjectRecord[]>,
  width: number,
  height: number
): VertexRuntimeNode[] {
  const raw: VertexRuntimeNode[] = graph.layers.flatMap<VertexRuntimeNode>((layer) => {
    const records = vertexLayerRecords(layer, recordsByLayer.get(layer.id) ?? [], graph.filters);
    if (!records.length) return [{ id: `${layer.id}:restricted`, layerId: layer.id, record: null, x: 0, y: 0 }];
    const maximumNodes = 80;
    const visibleRecords = records.length > maximumNodes
      ? records.slice(0, maximumNodes - 1)
      : records;
    const nodes: VertexRuntimeNode[] = visibleRecords.map((record) => ({
      id: vertexNodeId(layer.id, record.objectId),
      layerId: layer.id,
      record,
      x: 0,
      y: 0
    }));
    if (records.length > maximumNodes) {
      nodes.push({
        id: `${layer.id}:aggregate:${records.length}`,
        layerId: layer.id,
        record: null,
        x: 0,
        y: 0,
        aggregate: {
          hiddenCount: records.length - visibleRecords.length,
          totalCount: records.length
        }
      });
    }
    return nodes;
  });
  return positionsForLayout(raw, graph.layout, width, height, graph.layers.map((layer) => layer.id));
}

export function vertexGraphRenderSummary(nodes: readonly VertexRuntimeNode[]): {
  renderedObjects: number;
  hiddenObjects: number;
  aggregateNodes: number;
} {
  return nodes.reduce((summary, node) => ({
    renderedObjects: summary.renderedObjects + (node.record ? 1 : 0),
    hiddenObjects: summary.hiddenObjects + (node.aggregate?.hiddenCount ?? 0),
    aggregateNodes: summary.aggregateNodes + (node.aggregate ? 1 : 0)
  }), { renderedObjects: 0, hiddenObjects: 0, aggregateNodes: 0 });
}

function positionsForLayout(
  nodes: VertexRuntimeNode[],
  layout: VertexGraphLayout,
  width: number,
  height: number,
  layerOrder: string[]
): VertexRuntimeNode[] {
  const safeWidth = Math.max(width, 640);
  const safeHeight = Math.max(height, 420);
  const centerX = safeWidth / 2;
  const centerY = safeHeight / 2;
  if (layout === "circular" || layout === "radial") {
    const radius = Math.max(120, Math.min(safeWidth, safeHeight) * (layout === "radial" ? 0.34 : 0.4));
    return nodes.map((node, index) => {
      const angle = (Math.PI * 2 * index) / Math.max(nodes.length, 1) - Math.PI / 2;
      return { ...node, x: centerX + Math.cos(angle) * radius, y: centerY + Math.sin(angle) * radius };
    });
  }
  if (layout === "hierarchy-left-right" || layout === "hierarchy-top-bottom" || layout === "cluster") {
    const groups = new Map(layerOrder.map((layerId) => [layerId, nodes.filter((node) => node.layerId === layerId)]));
    const layers = layerOrder.filter((layerId) => (groups.get(layerId)?.length ?? 0) > 0);
    return layers.flatMap((layerId, layerIndex) => {
      const group = groups.get(layerId) ?? [];
      return group.map((node, nodeIndex) => {
        const primary = ((layerIndex + 1) * (layout === "hierarchy-left-right" ? safeWidth : safeHeight)) / (layers.length + 1);
        const secondary = ((nodeIndex + 1) * (layout === "hierarchy-left-right" ? safeHeight : safeWidth)) / (group.length + 1);
        if (layout === "cluster") {
          const angle = (Math.PI * 2 * nodeIndex) / Math.max(group.length, 1);
          const clusterX = ((layerIndex + 1) * safeWidth) / (layers.length + 1);
          return { ...node, x: clusterX + Math.cos(angle) * 80, y: centerY + Math.sin(angle) * 110 };
        }
        return layout === "hierarchy-left-right"
          ? { ...node, x: primary, y: secondary }
          : { ...node, x: secondary, y: primary };
      });
    });
  }
  if (layout === "cartesian") {
    return nodes.map((node, index) => ({
      ...node,
      x: 90 + (index / Math.max(nodes.length - 1, 1)) * (safeWidth - 180),
      y: safeHeight - 80 - ((index * 47) % Math.max(safeHeight - 160, 1))
    }));
  }
  const columns = layout === "grid" ? Math.ceil(Math.sqrt(nodes.length || 1)) : Math.max(2, Math.ceil(Math.sqrt(nodes.length || 1)));
  const rows = Math.ceil(nodes.length / columns);
  return nodes.map((node, index) => ({
    ...node,
    x: ((index % columns) + 1) * safeWidth / (columns + 1),
    y: (Math.floor(index / columns) + 1) * safeHeight / (rows + 1)
  }));
}

export function buildVertexEdges(
  graph: VertexGraphState,
  nodes: readonly VertexRuntimeNode[],
  linkedIdsByRelationshipAndSource: ReadonlyMap<string, ReadonlySet<string>>
): VertexRuntimeEdge[] {
  const targetNodes = new Map<string, VertexRuntimeNode>();
  nodes.forEach((node) => {
    if (node.record) targetNodes.set(`${node.layerId}:${node.record.objectId}`, node);
  });
  return graph.relationships.flatMap((relationship: VertexGraphRelationship) => {
    const sources = nodes.filter((node) => node.layerId === relationship.sourceLayerId && node.record);
    return sources.flatMap((source) => {
      const governedTraversal = linkedIdsByRelationshipAndSource.get(`${relationship.id}:${source.record!.objectId}`);
      const indexedHistoricalLinks = relationship.direction === "outgoing"
        ? source.record!.links?.[relationship.linkTypeId]
        : undefined;
      return Array.from(governedTraversal ?? indexedHistoricalLinks ?? []).flatMap((targetId) => {
      const target = targetNodes.get(`${relationship.targetLayerId}:${targetId}`);
      return target ? [{
        id: `${relationship.id}:${source.record!.objectId}:${targetId}`,
        relationshipId: relationship.id,
        sourceNodeId: source.id,
        targetNodeId: target.id
      }] : [];
      });
    });
  });
}

export function vertexPropertyColor(value: unknown, fallback: string): string {
  if (value === undefined || value === null || value === "") return fallback;
  let hash = 0;
  for (const character of String(value)) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue} 58% 45%)`;
}

export function vertexRecordValueAtTime(
  record: PlatformObjectRecord | null | undefined,
  propertyId: string,
  selectedAt?: string
): unknown {
  if (!record) return undefined;
  const samples = record.timeSeries?.properties[propertyId];
  if (!samples?.length) return record.properties[propertyId];
  if (!selectedAt || !Number.isFinite(Date.parse(selectedAt))) return samples.at(-1)?.value;
  const selectedTime = Date.parse(selectedAt);
  let selected = samples[0];
  for (const sample of samples) {
    if (Date.parse(sample.timestamp) <= selectedTime) selected = sample;
    else break;
  }
  return selected?.value;
}

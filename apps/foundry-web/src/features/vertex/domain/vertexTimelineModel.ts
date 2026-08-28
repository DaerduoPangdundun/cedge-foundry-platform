import type { PlatformObjectRecord } from "#shared/objects";
import type { VertexGraphState } from "#shared/vertex";
import type { RegistryObjectType } from "../../../shared/types";

export interface VertexTimelineEntry {
  id: string;
  layerId: string;
  objectTypeId: string;
  objectId: string;
  label: string;
  start: string;
  end: string;
  intent?: string;
}

export interface VertexTimelineTrack {
  objectTypeId: string;
  label: string;
  entries: VertexTimelineEntry[];
}

function timestamp(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) return undefined;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export function vertexTimelineEntries(
  graph: VertexGraphState,
  recordsByLayer: ReadonlyMap<string, readonly PlatformObjectRecord[]>,
  objectTypes: readonly RegistryObjectType[]
): VertexTimelineEntry[] {
  return graph.layers.flatMap((layer) => {
    const event = objectTypes.find((type) => type.id === layer.objectTypeId)?.event;
    if (!event) return [];
    return (recordsByLayer.get(layer.id) ?? []).flatMap((record): VertexTimelineEntry[] => {
      const start = timestamp(record.properties[event.startTimePropertyId]);
      if (!start) return [];
      const end = timestamp(event.endTimePropertyId ? record.properties[event.endTimePropertyId] : undefined) ?? start;
      return [{
        id: `${layer.id}:${record.objectId}`,
        layerId: layer.id,
        objectTypeId: record.objectTypeId,
        objectId: record.objectId,
        label: record.displayName ?? record.objectId,
        start,
        end: Date.parse(end) >= Date.parse(start) ? end : start,
        ...(event.intentPropertyId && record.properties[event.intentPropertyId] !== undefined
          ? { intent: String(record.properties[event.intentPropertyId]) }
          : {})
      }];
    });
  }).sort((left, right) => left.start.localeCompare(right.start));
}

export function vertexTimelinePosition(value: string, from: string, to: string): number {
  const start = Date.parse(from);
  const end = Math.max(start + 1, Date.parse(to));
  return Math.min(100, Math.max(0, ((Date.parse(value) - start) / (end - start)) * 100));
}

export function vertexTimelineTracks(
  entries: readonly VertexTimelineEntry[],
  objectTypes: readonly RegistryObjectType[]
): VertexTimelineTrack[] {
  const labels = new Map(objectTypes.map((type) => [type.id, typeof type.label === "string" ? type.label : type.id]));
  const grouped = new Map<string, VertexTimelineEntry[]>();
  for (const entry of entries) grouped.set(entry.objectTypeId, [...(grouped.get(entry.objectTypeId) ?? []), entry]);
  return [...grouped.entries()].map(([objectTypeId, trackEntries]) => ({
    objectTypeId,
    label: labels.get(objectTypeId) ?? objectTypeId,
    entries: trackEntries
  }));
}

export function vertexRecordMatchesTimeFilter(
  record: PlatformObjectRecord,
  objectTypes: readonly RegistryObjectType[],
  filterFrom?: string,
  filterTo?: string
): boolean {
  if (!filterFrom || !filterTo) return true;
  const event = objectTypes.find((type) => type.id === record.objectTypeId)?.event;
  if (!event) return true;
  const start = timestamp(record.properties[event.startTimePropertyId]);
  if (!start) return false;
  const end = timestamp(event.endTimePropertyId ? record.properties[event.endTimePropertyId] : undefined) ?? start;
  return Date.parse(end) >= Date.parse(filterFrom) && Date.parse(start) <= Date.parse(filterTo);
}

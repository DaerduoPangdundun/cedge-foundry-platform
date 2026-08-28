import type { MapFindResult, MapObjectPoint } from "./mapData";
import type { MapMergedSearchAroundRelationship } from "./mapLinkMerge";
import type { MapLinkMergeResult } from "../../runtime/services/mapLinkMergeService";
import type { MapDrawing } from "../tools/mapTools";

export type MapLinkMergeEventMarker = {
  id: string;
  objectTypeId: string;
  objectId: string;
  start: number;
  end: number;
  source: [number, number];
  target: [number, number];
};

export function mapLinkMergeDrawings(
  relationship: MapMergedSearchAroundRelationship,
  source: MapObjectPoint,
  result: MapLinkMergeResult,
  targets: readonly MapFindResult[]
): MapDrawing[] {
  const points = targetPoints(targets);
  return result.edges.flatMap((edge, index) => {
    const target = points.get(objectKey(edge.target.objectTypeId, edge.target.objectId));
    if (!target) return [];
    return [{
      id: `link-merge-${safeId(relationship.incoming.link.id)}-${safeId(relationship.outgoing.link.id)}-${index}`,
      shape: "line" as const,
      coordinates: [[source.longitude, source.latitude], [target.longitude, target.latitude]],
      searchAroundEdge: {
        source: edge.source,
        target: edge.target,
        intermediaries: [edge.intermediary]
      }
    }];
  });
}

export function mapLinkMergeEventMarkers(
  relationship: MapMergedSearchAroundRelationship,
  source: MapObjectPoint,
  result: MapLinkMergeResult,
  targets: readonly MapFindResult[]
): MapLinkMergeEventMarker[] {
  const event = relationship.intermediaryObjectType.event;
  if (!event?.endTimePropertyId) return [];
  const records = new Map(result.intermediaryRecords.map((record) => [
    objectKey(record.objectTypeId, record.objectId), record
  ]));
  const points = targetPoints(targets);
  return result.edges.flatMap((edge, index) => {
    const record = records.get(objectKey(edge.intermediary.objectTypeId, edge.intermediary.objectId));
    const target = points.get(objectKey(edge.target.objectTypeId, edge.target.objectId));
    const start = Date.parse(String(record?.properties[event.startTimePropertyId] ?? ""));
    const end = Date.parse(String(record?.properties[event.endTimePropertyId!] ?? ""));
    if (!record || !target || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    return [{
      id: `link-merge-event-${safeId(record.objectTypeId)}-${safeId(record.objectId)}-${index}`,
      objectTypeId: record.objectTypeId,
      objectId: record.objectId,
      start,
      end,
      source: [source.longitude, source.latitude],
      target: [target.longitude, target.latitude]
    }];
  });
}

export function mapLinkMergeEventPosition(
  marker: MapLinkMergeEventMarker,
  selectedTime: number | null
): [number, number] | null {
  if (selectedTime === null || selectedTime < marker.start || selectedTime > marker.end) return null;
  const progress = (selectedTime - marker.start) / (marker.end - marker.start);
  return [
    marker.source[0] + (marker.target[0] - marker.source[0]) * progress,
    marker.source[1] + (marker.target[1] - marker.source[1]) * progress
  ];
}

function targetPoints(targets: readonly MapFindResult[]): Map<string, MapObjectPoint> {
  return new Map(targets.map((target) => [
    objectKey(target.point.objectTypeId, target.point.objectId), target.point
  ]));
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]+/g, "-");
}

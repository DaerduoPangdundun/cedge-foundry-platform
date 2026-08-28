import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineEntry
} from "../../map/model/time/mapTime";
import type {
  WorkshopMapGeoJsonPosition,
  WorkshopMapGeoshape,
  WorkshopMapPoint
} from "./mapRuntime";
import type { ObjectType } from "../../../shared/types";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";

export interface WorkshopMapTimelineData {
  bindings: MapTimeBinding[];
  entries: MapTimelineEntry[];
  extent: MapTimeExtent | null;
}

export function workshopMapTimelineData(
  points: readonly WorkshopMapPoint[],
  geoshapes: readonly WorkshopMapGeoshape[],
  objectTypeLabels: Readonly<Record<string, string>> = {},
  layers: readonly WorkshopLocalMapLayerRuntime[] = [],
  objectTypes: readonly ObjectType[] = []
): WorkshopMapTimelineData {
  const samples = timelineSamples(points, geoshapes);
  const bindingGroups = new Map<string, typeof samples>();
  for (const sample of samples) {
    const key = timelineBindingKey(sample.layerId, sample.objectTypeId, sample.trackBindingId);
    const current = bindingGroups.get(key) ?? [];
    current.push(sample);
    bindingGroups.set(key, current);
  }
  const trackBindings = [...bindingGroups.entries()].map<MapTimeBinding>(([id, group]) => {
    const first = group[0]!;
    return {
      id,
      layerId: first.layerId,
      objectTypeId: first.objectTypeId,
      objectTypeName: objectTypeLabels[first.objectTypeId] ?? first.objectTypeId,
      displayId: first.trackBindingId,
      shape: "track",
      trackBindingId: first.trackBindingId
    };
  });
  const trackEntries = samples.map<MapTimelineEntry>((sample, index) => ({
    id: `${timelineBindingKey(sample.layerId, sample.objectTypeId, sample.trackBindingId)}:${sample.objectId}:${sample.timestamp}:${index}`,
    bindingId: timelineBindingKey(sample.layerId, sample.objectTypeId, sample.trackBindingId),
    layerId: sample.layerId,
    objectTypeId: sample.objectTypeId,
    objectId: sample.objectId,
    displayName: sample.title,
    shape: "diamond",
    timestamp: sample.timestamp,
    endTimestamp: sample.timestamp,
    isoTimestamp: new Date(sample.timestamp).toISOString(),
    endIsoTimestamp: new Date(sample.timestamp).toISOString(),
    color: sample.color,
    coordinate: [sample.position[0], sample.position[1]]
  }));
  const eventData = eventTimelineData(layers, objectTypes, objectTypeLabels, points);
  const bindings = [...trackBindings, ...eventData.bindings];
  const entries = [...trackEntries, ...eventData.entries]
    .sort((left, right) => left.timestamp - right.timestamp || left.id.localeCompare(right.id));
  if (!entries.length) return { bindings, entries, extent: null };
  const start = Math.min(...entries.map((entry) => entry.timestamp));
  const end = Math.max(...entries.map((entry) => entry.endTimestamp));
  return {
    bindings,
    entries,
    extent: { start, end: end === start ? start + 1_000 : end }
  };
}

function eventTimelineData(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  objectTypes: readonly ObjectType[],
  objectTypeLabels: Readonly<Record<string, string>>,
  points: readonly WorkshopMapPoint[]
): Pick<WorkshopMapTimelineData, "bindings" | "entries"> {
  const coordinates = new Map(points.map((point) => [
    `${point.layerId ?? point.objectTypeId}:${point.objectTypeId}:${point.objectId}`,
    [point.position[0], point.position[1]] as [number, number]
  ]));
  const bindings: MapTimeBinding[] = [];
  const entries: MapTimelineEntry[] = [];
  for (const layer of layers) {
    if (!layer.visible) continue;
    const objectType = objectTypes.find((candidate) => candidate.id === layer.objectTypeId);
    const event = objectType?.event;
    const startProperty = objectType?.properties.find(
      (property) => property.id === event?.startTimePropertyId
    );
    const endProperty = event?.endTimePropertyId
      ? objectType?.properties.find((property) => property.id === event.endTimePropertyId)
      : undefined;
    if (!objectType || !event || !startProperty) continue;
    const bindingId = `${layer.id}:${objectType.id}:__ontology-event`;
    const binding: MapTimeBinding = endProperty ? {
      id: bindingId,
      layerId: layer.id,
      objectTypeId: objectType.id,
      objectTypeName: objectTypeLabels[objectType.id] ?? objectType.id,
      displayId: "__ontology-event",
      shape: "bar",
      startProperty,
      endProperty,
      color: { mode: "fixed" }
    } : {
      id: bindingId,
      layerId: layer.id,
      objectTypeId: objectType.id,
      objectTypeName: objectTypeLabels[objectType.id] ?? objectType.id,
      displayId: "__ontology-event",
      shape: "diamond",
      timeProperty: startProperty,
      color: { mode: "fixed" }
    };
    bindings.push(binding);
    for (const record of layer.records) {
      const start = Date.parse(String(record.properties[event.startTimePropertyId] ?? ""));
      const end = endProperty
        ? Date.parse(String(record.properties[endProperty.id] ?? ""))
        : start;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
      entries.push({
        id: `${bindingId}:${record.id}`,
        bindingId,
        layerId: layer.id,
        objectTypeId: objectType.id,
        objectId: record.id,
        displayName: record.title,
        shape: endProperty ? "bar" : "diamond",
        timestamp: start,
        endTimestamp: end,
        isoTimestamp: new Date(start).toISOString(),
        endIsoTimestamp: new Date(end).toISOString(),
        color: layer.color,
        ...(coordinates.get(`${layer.id}:${objectType.id}:${record.id}`)
          ? { coordinate: coordinates.get(`${layer.id}:${objectType.id}:${record.id}`)! }
          : {})
      });
    }
  }
  return { bindings, entries };
}

export function workshopMapPointsAtTime(
  points: readonly WorkshopMapPoint[],
  selectedTime: number | null
): WorkshopMapPoint[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return [...points];
  return points.filter((point) => {
    if (point.trackBreadcrumb !== true) return true;
    const timestamp = Date.parse(point.timestamp ?? "");
    return Number.isFinite(timestamp) && timestamp <= selectedTime;
  });
}

export function workshopMapGeoshapesAtTime(
  geoshapes: readonly WorkshopMapGeoshape[],
  selectedTime: number | null
): WorkshopMapGeoshape[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return [...geoshapes];
  return geoshapes.flatMap<WorkshopMapGeoshape>((geoshape) => {
    if (
      !geoshape.trackTimestamps?.length
      || geoshape.geometry.type !== "LineString"
      || geoshape.trackTimestamps.length !== geoshape.geometry.coordinates.length
    ) return [geoshape];
    const samples = geoshape.trackTimestamps.flatMap<Array<{
      timestamp: string;
      position: WorkshopMapGeoJsonPosition;
    }>[number]>((timestamp, index) => {
      const timestampMs = Date.parse(timestamp);
      const position = geoshape.geometry.type === "LineString"
        ? geoshape.geometry.coordinates[index]
        : undefined;
      return Number.isFinite(timestampMs) && timestampMs <= selectedTime && position
        ? [{ timestamp, position }]
        : [];
    });
    if (samples.length < 2) return [];
    return [{
      ...geoshape,
      geometry: {
        type: "LineString",
        coordinates: samples.map((sample) => sample.position)
      },
      trackTimestamps: samples.map((sample) => sample.timestamp)
    }];
  });
}

type WorkshopMapTimelineSample = {
  layerId: string;
  objectTypeId: string;
  objectId: string;
  title: string;
  trackBindingId: string;
  timestamp: number;
  position: WorkshopMapGeoJsonPosition;
  color: string;
};

function timelineSamples(
  points: readonly WorkshopMapPoint[],
  geoshapes: readonly WorkshopMapGeoshape[]
): WorkshopMapTimelineSample[] {
  const pointSamples = points.flatMap<WorkshopMapTimelineSample>((point) => {
    if (point.trackBreadcrumb !== true || !point.timestamp) return [];
    const timestamp = Date.parse(point.timestamp);
    if (!Number.isFinite(timestamp)) return [];
    return [{
      layerId: point.layerId ?? point.objectTypeId,
      objectTypeId: point.objectTypeId,
      objectId: point.objectId,
      title: point.title,
      trackBindingId: point.trackBindingId ?? point.displayId ?? "track",
      timestamp,
      position: mutablePosition(point.position),
      color: point.color ?? "#2d72d2"
    }];
  });
  const objectsWithPointSamples = new Set(pointSamples.map((sample) => (
    timelineObjectTrackKey(sample.layerId, sample.objectTypeId, sample.objectId, sample.trackBindingId)
  )));
  const lineSamples = geoshapes.flatMap<WorkshopMapTimelineSample>((geoshape) => {
    if (
      !geoshape.trackTimestamps?.length
      || geoshape.geometry.type !== "LineString"
      || geoshape.trackTimestamps.length !== geoshape.geometry.coordinates.length
    ) return [];
    const layerId = geoshape.layerId ?? geoshape.objectTypeId;
    const trackBindingId = geoshape.trackBindingId ?? geoshape.displayId ?? "track";
    if (objectsWithPointSamples.has(timelineObjectTrackKey(
      layerId,
      geoshape.objectTypeId,
      geoshape.objectId,
      trackBindingId
    ))) return [];
    return geoshape.trackTimestamps.flatMap<WorkshopMapTimelineSample>((value, index) => {
      const timestamp = Date.parse(value);
      const position = geoshape.geometry.type === "LineString"
        ? geoshape.geometry.coordinates[index]
        : undefined;
      if (!Number.isFinite(timestamp) || !position) return [];
      return [{
        layerId,
        objectTypeId: geoshape.objectTypeId,
        objectId: geoshape.objectId,
        title: geoshape.title,
        trackBindingId,
        timestamp,
        position,
        color: geoshape.color ?? "#2d72d2"
      }];
    });
  });
  return [...pointSamples, ...lineSamples];
}

function timelineBindingKey(
  layerId: string,
  objectTypeId: string,
  trackBindingId: string
): string {
  return `${layerId}:${objectTypeId}:${trackBindingId}`;
}

function timelineObjectTrackKey(
  layerId: string,
  objectTypeId: string,
  objectId: string,
  trackBindingId: string
): string {
  return `${timelineBindingKey(layerId, objectTypeId, trackBindingId)}:${objectId}`;
}

function mutablePosition(
  position: readonly [number, number, number?]
): WorkshopMapGeoJsonPosition {
  return position[2] === undefined
    ? [position[0], position[1]]
    : [position[0], position[1], position[2]];
}

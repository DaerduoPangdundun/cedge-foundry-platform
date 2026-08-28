import type { PlatformObjectRecord } from "#shared/objects";
import { ontologyPropertyTypeIsTemporal } from "#shared/ontology";
import type { OntologyProperty, ObjectType } from "../../../../shared/types";
import {
  isMapTrackDisplay,
  isMapTimelineEventDisplay,
  resolvedMapDisplays
} from "../displays/mapDisplays";
import { mapObjectTracks } from "../tracks/mapTracks";
import { mapTrackPointColor } from "../tracks/mapTrackStyle";
import type { MapLayerState } from "../shared/mapTypes";
import type { MapTimelineEventColorStyle } from "../shared/mapTypes";
import { mapTimelineEventColor } from "./mapTimelineEventColor";
import {
  mapTimestampFromInputValue,
  type MapTimeZone
} from "./mapTimeFormat";

type MapTimeBindingBase = {
  id: string;
  layerId: string;
  objectTypeId: string;
  objectTypeName: string;
  displayId: string;
};

export type MapTimeBinding =
  | (MapTimeBindingBase & {
      shape: "track";
      trackBindingId: string;
    })
  | (MapTimeBindingBase & {
      shape: "diamond";
      timeProperty: OntologyProperty;
      color: MapTimelineEventColorStyle;
    })
  | (MapTimeBindingBase & {
      shape: "bar";
      startProperty: OntologyProperty;
      endProperty: OntologyProperty;
      color: MapTimelineEventColorStyle;
    });

export type MapTimelineEntry = {
  id: string;
  bindingId: string;
  layerId: string;
  objectTypeId: string;
  objectId: string;
  displayName: string;
  shape: "diamond" | "bar";
  timestamp: number;
  endTimestamp: number;
  isoTimestamp: string;
  endIsoTimestamp: string;
  color: string;
  coordinate?: [number, number];
};

export type MapTimelineBucket = {
  id: string;
  bindingId: string;
  layerId: string;
  objectTypeId: string;
  start: number;
  end: number;
  count: number;
  color: string;
};

export type MapTimeExtent = {
  start: number;
  end: number;
};

export type MapViewportBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

export function mapTimelineEntryInViewport(
  entry: MapTimelineEntry,
  bounds: MapViewportBounds | null
): boolean {
  if (!entry.coordinate || !bounds) return true;
  const [longitude, latitude] = entry.coordinate;
  if (
    !Number.isFinite(longitude)
    || !Number.isFinite(latitude)
    || latitude < bounds.south
    || latitude > bounds.north
  ) return false;
  const east = bounds.east < bounds.west ? bounds.east + 360 : bounds.east;
  if (east - bounds.west >= 360) return true;
  const firstWorldCopy = Math.ceil((bounds.west - longitude) / 360);
  const lastWorldCopy = Math.floor((east - longitude) / 360);
  return firstWorldCopy <= lastWorldCopy;
}

export function mapTimeExtentFromIsoValues(
  startValue: string | undefined,
  endValue: string | undefined
): MapTimeExtent | null {
  if (!startValue || !endValue) return null;
  const start = Date.parse(startValue);
  const end = Date.parse(endValue);
  return Number.isFinite(start) && Number.isFinite(end) && start <= end
    ? { start, end }
    : null;
}

export type MapTimeBindingGroup = {
  objectTypeId: string;
  objectTypeName: string;
  bindings: MapTimeBinding[];
};

export const MAP_ONTOLOGY_EVENT_DISPLAY_ID = "__ontology-event";

export function mapTimeBindings(layers: MapLayerState[]): MapTimeBinding[] {
  const bindings = layers.flatMap((layer) => {
    const explicit = resolvedMapDisplays(layer.style).flatMap<MapTimeBinding>((display) => {
      if (
        isMapTrackDisplay(display)
        && display.type === "track-breadcrumb"
        && display.visible
      ) {
        return [{
          shape: "track",
          trackBindingId: display.trackBindingId,
          id: mapTimeBindingId(layer.id, display.id),
          layerId: layer.id,
          objectTypeId: layer.objectType.id,
          objectTypeName: mapTimelineObjectTypeName(layer),
          displayId: display.id
        }];
      }
      if (!isMapTimelineEventDisplay(display) || !display.visible) return [];
      const id = mapTimeBindingId(layer.id, display.id);
      if (display.shape === "diamond") {
        const timeProperty = mapTimeProperty(layer.objectType, display.timePropertyId);
        return timeProperty ? [{
          shape: display.shape,
          timeProperty,
          color: display.color ?? { mode: "fixed" },
          id,
          layerId: layer.id,
          objectTypeId: layer.objectType.id,
          objectTypeName: mapTimelineObjectTypeName(layer),
          displayId: display.id
        }] : [];
      }
      const startProperty = mapTimeProperty(layer.objectType, display.startPropertyId);
      const endProperty = mapTimeProperty(layer.objectType, display.endPropertyId);
      return startProperty && endProperty ? [{
        shape: display.shape,
        startProperty,
        endProperty,
        color: display.color ?? { mode: "fixed" },
        id,
        layerId: layer.id,
        objectTypeId: layer.objectType.id,
        objectTypeName: mapTimelineObjectTypeName(layer),
        displayId: display.id
      }] : [];
    });
    const ontologyEvent = mapOntologyEventTimeBinding(layer, explicit);
    return ontologyEvent ? [ontologyEvent, ...explicit] : explicit;
  });
  return [...new Map(bindings.map((binding) => [binding.id, binding])).values()];
}

export function mapTimeBindingGroups(
  bindings: MapTimeBinding[]
): MapTimeBindingGroup[] {
  const groups = new Map<string, MapTimeBindingGroup>();
  for (const binding of bindings) {
    const group = groups.get(binding.objectTypeId);
    if (group) {
      group.bindings.push(binding);
      continue;
    }
    groups.set(binding.objectTypeId, {
      objectTypeId: binding.objectTypeId,
      objectTypeName: binding.objectTypeName || binding.objectTypeId,
      bindings: [binding]
    });
  }
  return [...groups.values()];
}

export function mapTimelineEntries(
  layers: MapLayerState[],
  bindings: MapTimeBinding[]
): MapTimelineEntry[] {
  const layerById = new Map(layers.map((layer) => [layer.id, layer]));
  return bindings.flatMap((binding) => {
    const layer = layerById.get(binding.layerId);
    if (!layer) return [];
    if (binding.shape === "track") {
      const display = resolvedMapDisplays(layer.style).find((candidate) => (
        isMapTrackDisplay(candidate)
        && candidate.type === "track-breadcrumb"
        && candidate.id === binding.displayId
      ));
      if (!display || !isMapTrackDisplay(display)) return [];
      return layer.records.flatMap((record) => (
        mapObjectTracks([record], layer.objectType, binding.trackBindingId)
          .flatMap((track) => track.points.map((point) => ({
            id: `${binding.id}:${record.objectId}:${point.timestamp}`,
            bindingId: binding.id,
            layerId: binding.layerId,
            objectTypeId: binding.objectTypeId,
            objectId: record.objectId,
            displayName: record.displayName?.trim() || record.objectId,
            shape: "diamond" as const,
            timestamp: point.timestampMs,
            endTimestamp: point.timestampMs,
            isoTimestamp: point.timestamp,
            endIsoTimestamp: point.timestamp,
            color: mapTrackPointColor(point, display.color, layer.color),
            coordinate: point.coordinate
          })))
      ));
    }
    return layer.records.flatMap((record) => {
      const span = recordTimeSpan(record, binding);
      if (!span) return [];
      return [{
        id: `${binding.id}:${record.objectId}`,
        bindingId: binding.id,
        layerId: binding.layerId,
        objectTypeId: binding.objectTypeId,
        objectId: record.objectId,
        displayName: record.displayName?.trim() || record.objectId,
        shape: binding.shape,
        timestamp: span.start,
        endTimestamp: span.end,
        isoTimestamp: new Date(span.start).toISOString(),
        endIsoTimestamp: new Date(span.end).toISOString(),
        color: mapTimelineEventColor(record, binding.color, layer.color)
      }];
    });
  }).sort((left, right) => left.timestamp - right.timestamp);
}

export function mapRecordTimeSpans(
  record: PlatformObjectRecord,
  bindings: readonly MapTimeBinding[]
): MapTimeExtent[] {
  return bindings.flatMap((binding) => {
    const span = recordTimeSpan(record, binding);
    return span ? [span] : [];
  });
}

export function mapTimeExtent(entries: MapTimelineEntry[]): MapTimeExtent | null {
  if (!entries.length) return null;
  return {
    start: Math.min(...entries.map((entry) => entry.timestamp)),
    end: Math.max(...entries.map((entry) => entry.endTimestamp))
  };
}

export function mapTimeFilteredPointKeys(
  layers: MapLayerState[],
  bindings: MapTimeBinding[],
  filter: MapTimeExtent | null
): Set<string> {
  if (!filter) return new Set();
  const bindingsByLayer = new Map<string, MapTimeBinding[]>();
  for (const binding of bindings) {
    const layerBindings = bindingsByLayer.get(binding.layerId) ?? [];
    layerBindings.push(binding);
    bindingsByLayer.set(binding.layerId, layerBindings);
  }
  const filtered = new Set<string>();
  for (const layer of layers) {
    const layerBindings = bindingsByLayer.get(layer.id);
    if (!layerBindings?.length) continue;
    const filteredObjectIds = new Set(layer.records.flatMap((record) => {
      const matches = layerBindings.some((binding) => recordMatchesFilter(
        record,
        binding,
        layer.objectType,
        filter
      ));
      return matches ? [] : [record.objectId];
    }));
    for (const point of layer.points) {
      if (!filteredObjectIds.has(point.objectId)) continue;
      filtered.add(`${point.objectTypeId}:${point.objectId}:${point.bindingId}`);
    }
  }
  return filtered;
}

export function mapTimeFilteredObjectKeys(
  layers: MapLayerState[],
  bindings: MapTimeBinding[],
  filter: MapTimeExtent | null
): Set<string> {
  if (!filter) return new Set();
  const bindingsByLayer = new Map<string, MapTimeBinding[]>();
  for (const binding of bindings) {
    const layerBindings = bindingsByLayer.get(binding.layerId) ?? [];
    layerBindings.push(binding);
    bindingsByLayer.set(binding.layerId, layerBindings);
  }
  const filtered = new Set<string>();
  for (const layer of layers) {
    const layerBindings = bindingsByLayer.get(layer.id);
    if (!layerBindings?.length) continue;
    for (const record of layer.records) {
      const matches = layerBindings.some((binding) => recordMatchesFilter(
        record,
        binding,
        layer.objectType,
        filter
      ));
      if (!matches) filtered.add(`${layer.objectType.id}:${record.objectId}`);
    }
  }
  return filtered;
}

export function clampMapSelectedTime(
  selectedTime: number,
  extent: MapTimeExtent
): number {
  return Math.min(extent.end, Math.max(extent.start, selectedTime));
}

export function mapTimeSelectionForRange(
  candidate: MapTimeExtent,
  available: MapTimeExtent,
  selectedTime: number | null
): { range: MapTimeExtent; selectedTime: number } {
  const range = clampMapTimeExtent(candidate, available);
  return {
    range,
    selectedTime: selectedTime === null
      ? range.end
      : clampMapSelectedTime(selectedTime, range)
  };
}

export function reconcileMapSelectedTime(
  selectedTime: number | null,
  extent: MapTimeExtent,
  latest: boolean
): number {
  return latest || selectedTime === null
    ? extent.end
    : clampMapSelectedTime(selectedTime, extent);
}

export function reconcileMapTimeRange(
  current: MapTimeExtent | null,
  available: MapTimeExtent,
  latest: boolean
): MapTimeExtent {
  if (!current) return { ...available };
  if (!latest || available.end <= current.end) {
    return clampMapTimeExtent(current, available);
  }
  const duration = Math.max(0, current.end - current.start);
  return {
    start: Math.max(available.start, available.end - duration),
    end: available.end
  };
}

export function mapPlaybackExtent(
  visibleExtent: MapTimeExtent,
  filter: MapTimeExtent | null
): MapTimeExtent {
  return filter ?? visibleExtent;
}

export function mapTimeExtentFromInputValues(
  startValue: string,
  endValue: string,
  available: MapTimeExtent,
  timeZone: MapTimeZone = "local"
): MapTimeExtent | null {
  const start = mapTimestampFromInputValue(startValue, timeZone);
  const end = mapTimestampFromInputValue(endValue, timeZone);
  if (
    !Number.isFinite(start)
    || !Number.isFinite(end)
    || start >= end
    || start < available.start
    || end > available.end
  ) {
    return null;
  }
  return { start, end };
}

export function mapTimeAtPosition(
  position: number,
  width: number,
  extent: MapTimeExtent
): number {
  if (!Number.isFinite(position) || !Number.isFinite(width) || width <= 0) {
    return extent.start;
  }
  const ratio = Math.min(1, Math.max(0, position / width));
  return extent.start + ((extent.end - extent.start) * ratio);
}

export function mapTimeExtentFromPositions(
  startPosition: number,
  endPosition: number,
  width: number,
  extent: MapTimeExtent
): MapTimeExtent {
  const start = mapTimeAtPosition(startPosition, width, extent);
  const end = mapTimeAtPosition(endPosition, width, extent);
  return start <= end ? { start, end } : { start: end, end: start };
}

export function zoomMapTimeExtent(
  current: MapTimeExtent,
  available: MapTimeExtent,
  anchor: number,
  factor: number
): MapTimeExtent {
  const availableDuration = Math.max(0, available.end - available.start);
  if (!availableDuration || !Number.isFinite(factor) || factor <= 0) return { ...available };
  const currentDuration = Math.max(1, current.end - current.start);
  const minimumDuration = Math.min(1_000, availableDuration);
  const nextDuration = Math.min(
    availableDuration,
    Math.max(minimumDuration, currentDuration * factor)
  );
  const anchorRatio = Math.min(
    1,
    Math.max(0, (anchor - current.start) / currentDuration)
  );
  return clampMapTimeExtent(
    {
      start: anchor - (nextDuration * anchorRatio),
      end: anchor + (nextDuration * (1 - anchorRatio))
    },
    available
  );
}

export function panMapTimeExtent(
  current: MapTimeExtent,
  available: MapTimeExtent,
  delta: number
): MapTimeExtent {
  if (!Number.isFinite(delta)) return { ...current };
  return clampMapTimeExtent({
    start: current.start + delta,
    end: current.end + delta
  }, available);
}

export function clampMapTimeExtent(
  candidate: MapTimeExtent,
  available: MapTimeExtent
): MapTimeExtent {
  const ordered = candidate.start <= candidate.end
    ? candidate
    : { start: candidate.end, end: candidate.start };
  return fitMapTimeExtent(ordered, available);
}

export function nextMapPlaybackTime(
  selectedTime: number,
  elapsedMs: number,
  speed: number,
  extent: MapTimeExtent
): number {
  const duration = extent.end - extent.start;
  if (
    duration <= 0
    || !Number.isFinite(selectedTime)
    || !Number.isFinite(elapsedMs)
    || !Number.isFinite(speed)
    || elapsedMs < 0
    || speed <= 0
  ) {
    return clampMapSelectedTime(selectedTime, extent);
  }
  const playbackStart = selectedTime >= extent.start && selectedTime <= extent.end
    ? selectedTime
    : extent.start;
  const offset = playbackStart - extent.start + (elapsedMs * speed);
  return extent.start + (offset % duration);
}

export interface MapPlaybackStep {
  timestamp: number;
  autoPaused: boolean;
}

export function nextMapPlaybackStep(
  selectedTime: number,
  elapsedMs: number,
  speed: number,
  extent: MapTimeExtent,
  autoPauseAt: readonly number[] = []
): MapPlaybackStep {
  const timestamp = nextMapPlaybackTime(selectedTime, elapsedMs, speed, extent);
  const duration = extent.end - extent.start;
  const travel = elapsedMs * speed;
  if (duration <= 0 || travel <= 0 || !Number.isFinite(travel)) {
    return { timestamp, autoPaused: false };
  }
  const playbackStart = selectedTime >= extent.start && selectedTime <= extent.end
    ? selectedTime
    : extent.start;
  const pause = autoPauseAt
    .filter((candidate) => (
      Number.isFinite(candidate)
      && candidate >= extent.start
      && candidate <= extent.end
    ))
    .map((candidate) => ({
      timestamp: candidate,
      distance: candidate > playbackStart
        ? candidate - playbackStart
        : (extent.end - playbackStart) + (candidate - extent.start)
    }))
    .filter((candidate) => candidate.distance > 0 && candidate.distance <= travel)
    .sort((left, right) => left.distance - right.distance)[0];
  return pause
    ? { timestamp: pause.timestamp, autoPaused: true }
    : { timestamp, autoPaused: false };
}

export function mapTimeBindingId(layerId: string, displayId: string): string {
  return `${layerId}:${displayId}`;
}

export function mapTimeProperty(
  objectType: ObjectType,
  propertyId: string
): OntologyProperty | undefined {
  return (objectType.properties ?? []).find(
    (property) => (
      property.id === propertyId
      && ontologyPropertyTypeIsTemporal(property.type)
    )
  );
}

function mapOntologyEventTimeBinding(
  layer: MapLayerState,
  explicit: readonly MapTimeBinding[]
): MapTimeBinding | null {
  const event = layer.objectType.event;
  if (!event) return null;
  const startProperty = mapTimeProperty(
    layer.objectType,
    event.startTimePropertyId
  );
  if (!startProperty) return null;
  const endProperty = event.endTimePropertyId
    ? mapTimeProperty(layer.objectType, event.endTimePropertyId)
    : undefined;
  const overridden = explicit.some((binding) => (
    endProperty
      ? binding.shape === "bar"
        && binding.startProperty.id === startProperty.id
        && binding.endProperty.id === endProperty.id
      : binding.shape === "diamond"
        && binding.timeProperty.id === startProperty.id
  ));
  if (overridden) return null;
  const base = {
    id: mapTimeBindingId(layer.id, MAP_ONTOLOGY_EVENT_DISPLAY_ID),
    layerId: layer.id,
    objectTypeId: layer.objectType.id,
    objectTypeName: mapTimelineObjectTypeName(layer),
    displayId: MAP_ONTOLOGY_EVENT_DISPLAY_ID
  };
  return endProperty
    ? {
        ...base,
        shape: "bar",
        startProperty,
        endProperty,
        color: { mode: "fixed" }
      }
    : {
        ...base,
        shape: "diamond",
        timeProperty: startProperty,
        color: { mode: "fixed" }
      };
}

function mapTimelineObjectTypeName(layer: MapLayerState): string {
  return layer.objectType.pluralName?.trim()
    || layer.objectType.name?.trim()
    || layer.name.trim()
    || layer.objectType.id;
}

function recordMatchesFilter(
  record: PlatformObjectRecord,
  binding: MapTimeBinding,
  objectType: ObjectType,
  filter: MapTimeExtent
): boolean {
  if (binding.shape === "track") {
    return mapObjectTracks([record], objectType, binding.trackBindingId)
      .some((track) => track.points.some((point) => (
        point.timestampMs >= filter.start && point.timestampMs <= filter.end
      )));
  }
  const span = recordTimeSpan(record, binding);
  return span !== null && span.start <= filter.end && span.end >= filter.start;
}

function recordTimeSpan(
  record: PlatformObjectRecord,
  binding: MapTimeBinding
): MapTimeExtent | null {
  if (binding.shape === "track") return null;
  if (binding.shape === "diamond") {
    const timestamp = recordTimestamp(record, binding.timeProperty.id);
    return timestamp === null ? null : { start: timestamp, end: timestamp };
  }
  const start = recordTimestamp(record, binding.startProperty.id);
  const end = recordTimestamp(record, binding.endProperty.id);
  return start === null || end === null || start > end ? null : { start, end };
}

function recordTimestamp(
  record: PlatformObjectRecord,
  propertyId: string
): number | null {
  const value = record.properties[propertyId];
  if (typeof value !== "string" && typeof value !== "number") return null;
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const normalized = typeof value === "number" && Math.abs(value) < 10_000_000_000
    ? timestamp * 1000
    : timestamp;
  return Number.isFinite(normalized) ? normalized : null;
}

function fitMapTimeExtent(
  candidate: MapTimeExtent,
  available: MapTimeExtent
): MapTimeExtent {
  const availableDuration = Math.max(0, available.end - available.start);
  const candidateDuration = Math.min(
    availableDuration,
    Math.max(0, candidate.end - candidate.start)
  );
  let start = candidate.start;
  if (start < available.start) start = available.start;
  if (start + candidateDuration > available.end) start = available.end - candidateDuration;
  return {
    start,
    end: start + candidateDuration
  };
}

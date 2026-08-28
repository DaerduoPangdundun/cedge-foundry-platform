import type { PlatformObjectRecord } from "#shared/objects";
import { mapObjectPoints } from "../../model/data/mapData";
import {
  isMapTrackDisplay,
  resolvedMapDisplays
} from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  loadMapLatestObjectRecords,
  type MapProjectScope
} from "./mapObjectRecordService";
import { mapMapRuntimeQueries } from "./mapRuntimeQueryScheduler";

export type MapPollingRecordUpdates = Map<string, Map<string, PlatformObjectRecord>>;

export function isMapLatestPollingLayer(layer: MapLayerState): boolean {
  return resolvedMapDisplays(layer.style).some(
    (display) => isMapTrackDisplay(display)
  );
}

export function hasMapLatestPollingLayers(layers: MapLayerState[]): boolean {
  return layers.some(isMapLatestPollingLayer);
}

export function shouldPollMapLatest(
  layers: MapLayerState[],
  latest: boolean,
  resourceLoading: boolean
): boolean {
  return latest && !resourceLoading && hasMapLatestPollingLayers(layers);
}

export async function loadMapLatestRecordUpdates(
  layers: MapLayerState[],
  scope: MapProjectScope,
  timeSeriesBuckets: number,
  signal?: AbortSignal
): Promise<MapPollingRecordUpdates> {
  const objectIdsByType = layers
    .filter(isMapLatestPollingLayer)
    .reduce((byType, layer) => {
      const objectIds = byType.get(layer.objectType.id) ?? new Set<string>();
      for (const record of layer.records) objectIds.add(record.objectId);
      byType.set(layer.objectType.id, objectIds);
      return byType;
    }, new Map<string, Set<string>>());
  const responses = await mapMapRuntimeQueries([...objectIdsByType], async (
    [objectTypeId, objectIds]
  ) => {
    const records = await loadMapLatestObjectRecords(
      objectTypeId,
      [...objectIds],
      scope,
      timeSeriesBuckets,
      signal
    );
    return [
      objectTypeId,
      new Map(records.map((record) => [record.objectId, record]))
    ] as const;
  });
  return new Map(responses);
}

export function applyMapLatestRecordUpdates(
  layers: MapLayerState[],
  updates: MapPollingRecordUpdates
): MapLayerState[] {
  let changed = false;
  const refreshedLayers = layers.map((layer) => {
    if (!isMapLatestPollingLayer(layer)) return layer;
    const recordsById = updates.get(layer.objectType.id);
    if (!recordsById) return layer;
    let layerChanged = false;
    const records = layer.records.map((record) => {
      const incoming = recordsById.get(record.objectId);
      if (!incoming || equivalentMapPollingRecord(record, incoming)) return record;
      layerChanged = true;
      return incoming;
    });
    if (!layerChanged) return layer;
    changed = true;
    return {
      ...layer,
      records,
      points: mapObjectPoints(records, layer.objectType)
    };
  });
  return changed ? refreshedLayers : layers;
}

function equivalentMapPollingRecord(
  current: PlatformObjectRecord,
  incoming: PlatformObjectRecord
): boolean {
  if (
    current.objectTypeId !== incoming.objectTypeId
    || current.objectId !== incoming.objectId
  ) return false;
  if (current.updatedAt && incoming.updatedAt) {
    return current.updatedAt === incoming.updatedAt;
  }
  return JSON.stringify(current) === JSON.stringify(incoming);
}

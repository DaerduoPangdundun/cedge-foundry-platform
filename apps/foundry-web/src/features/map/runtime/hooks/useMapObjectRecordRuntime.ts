import { useEffect, type Dispatch, type SetStateAction } from "react";
import { mapObjectPoints } from "../../model/data/mapData";
import {
  mapLayerRequiresObjectRecords,
  mapLayerRendersObjectTiles,
  mapLayerWaitsForObjectTileDecision
} from "../../model/layers/mapLoadingMethod";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  loadAllMapObjectRecords,
  type MapProjectScope
} from "../services/mapObjectRecordService";

const MAP_OBJECT_RECORD_LOAD_CONCURRENCY = 3;
const MAP_OBJECT_PROGRESS_RENDER_INCREMENT = 500;

type MapObjectRecordLoadItem = {
  layer: MapLayerState;
  background: boolean;
};

type MapObjectRecordLoadGroup = {
  objectType: MapLayerState["objectType"];
  items: MapObjectRecordLoadItem[];
};

/**
 * Loads complete ObjectSet records only when a display actually needs
 * object-mode data. Auto/Tile layers wait for their governed tile coverage
 * decision first, so a large layer never performs an eager browser-side scan.
 */
export function useMapObjectRecordRuntime(options: {
  fallbackError: string;
  layers: MapLayerState[];
  scope: MapProjectScope;
  setLayers: Dispatch<SetStateAction<MapLayerState[]>>;
}): void {
  const dependencyKey = mapObjectRecordRuntimeDependencyKey(
    options.layers,
    options.scope
  );

  useEffect(() => {
    const controller = new AbortController();
    const pending: MapObjectRecordLoadItem[] = [];
    const deferredIds = new Set<string>();

    for (const layer of options.layers) {
      if (layer.membershipMode !== "all") continue;
      if (
        layer.objectRecordsStatus === "ready"
        || layer.objectRecordsStatus === "loading"
        || layer.objectRecordsStatus === "error"
      ) continue;
      const waitsForTileDecision = mapLayerWaitsForObjectTileDecision(layer);
      if (waitsForTileDecision) continue;
      if (mapLayerRequiresObjectRecords(layer)) {
        pending.push({ layer, background: mapLayerRendersObjectTiles(layer) });
      } else if (layer.objectRecordsStatus !== "deferred" || layer.status !== "ready") {
        deferredIds.add(layer.id);
      }
    }

    if (deferredIds.size) {
      options.setLayers((current) => current.map((layer) => (
        deferredIds.has(layer.id)
          ? {
              ...layer,
              objectRecordsStatus: "deferred",
              status: "ready",
              message: undefined
            }
          : layer
      )));
    }
    if (!pending.length) return () => controller.abort();

    const pendingById = new Map(pending.map((item) => [item.layer.id, item]));
    options.setLayers((current) => current.map((layer) => (
      pendingById.has(layer.id)
        ? {
            ...layer,
            objectRecordsStatus: "loading",
            status: pendingById.get(layer.id)!.background ? "ready" : "loading",
            message: undefined
          }
        : layer
    )));
    void loadPendingLayers(pending, options, controller.signal);
    return () => controller.abort();
  }, [dependencyKey, options.fallbackError, options.scope, options.setLayers]);
}

export function mapObjectRecordRuntimeDependencyKey(
  layers: readonly MapLayerState[],
  scope: MapProjectScope
): string {
  return JSON.stringify({
    projectId: scope.projectId,
    layers: layers
      .filter((layer) => layer.membershipMode === "all")
      .map((layer) => ({
        id: layer.id,
        objectTypeId: layer.objectType.id,
        previewMode: layer.previewMode,
        visible: layer.visible,
        style: layer.style,
        objectTileProviderStatus: layer.objectTileProviderStatus,
        objectTileProviderId: layer.objectTileProvider?.providerId,
        objectTileObjectCount: layer.objectTileProvider?.coverage.objectSetMembers,
        objectTileAutoThreshold: layer.objectTileAutoThreshold
      }))
  });
}

async function loadPendingLayers(
  pending: MapObjectRecordLoadItem[],
  options: Parameters<typeof useMapObjectRecordRuntime>[0],
  signal: AbortSignal
): Promise<void> {
  const groups = mapObjectRecordLoadGroups(pending);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(MAP_OBJECT_RECORD_LOAD_CONCURRENCY, groups.length) },
    async () => {
      while (!signal.aborted) {
        const group = groups[cursor++];
        if (!group) return;
        try {
          let lastProjectedRecordCount = 0;
          const records = await loadAllMapObjectRecords(
            group.objectType.id,
            options.scope,
            signal,
            (partialRecords) => {
              if (signal.aborted) return;
              if (
                lastProjectedRecordCount
                && partialRecords.length - lastProjectedRecordCount
                  < MAP_OBJECT_PROGRESS_RENDER_INCREMENT
              ) return;
              lastProjectedRecordCount = partialRecords.length;
              options.setLayers((current) => projectMapObjectRecordGroup(
                current,
                group,
                partialRecords,
                "loading"
              ));
            },
            group.items.some(({ layer }) => layer.previewMode === "validated_draft")
          );
          if (signal.aborted) return;
          options.setLayers((current) => projectMapObjectRecordGroup(
            current,
            group,
            records,
            "ready"
          ));
        } catch (error) {
          if (signal.aborted) return;
          const groupIds = new Set(group.items.map((item) => item.layer.id));
          options.setLayers((current) => current.map((candidate) => (
            groupIds.has(candidate.id)
              ? {
                  ...candidate,
                  records: [],
                  points: [],
                  objectRecordsStatus: "error",
                  status: group.items.find((item) => item.layer.id === candidate.id)?.background
                    ? "ready"
                    : "error",
                  message: error instanceof Error
                    ? error.message
                    : options.fallbackError
                }
              : candidate
          )));
        }
      }
    }
  );
  await Promise.all(workers);
}

function mapObjectRecordLoadGroups(
  pending: readonly MapObjectRecordLoadItem[]
): MapObjectRecordLoadGroup[] {
  const groups = new Map<string, MapObjectRecordLoadGroup>();
  for (const item of pending) {
    const objectTypeId = item.layer.objectType.id;
    const group = groups.get(objectTypeId);
    if (group) group.items.push(item);
    else {
      groups.set(objectTypeId, {
        objectType: item.layer.objectType,
        items: [item]
      });
    }
  }
  return [...groups.values()];
}

function projectMapObjectRecordGroup(
  current: MapLayerState[],
  group: MapObjectRecordLoadGroup,
  records: readonly MapLayerState["records"][number][],
  phase: "loading" | "ready"
): MapLayerState[] {
  const itemsByLayerId = new Map(group.items.map((item) => [item.layer.id, item]));
  const recordList = [...records];
  const points = mapObjectPoints(recordList, group.objectType);
  return current.map((candidate) => {
    const item = itemsByLayerId.get(candidate.id);
    if (!item) return candidate;
    const excluded = new Set(candidate.excludedObjectIds);
    const visibleRecords = excluded.size
      ? recordList.filter((record) => !excluded.has(record.objectId))
      : recordList;
    const visiblePoints = excluded.size
      ? points.filter((point) => !excluded.has(point.objectId))
      : points;
    return {
      ...candidate,
      records: visibleRecords,
      points: visiblePoints,
      objectRecordsStatus: phase,
      status: phase === "ready" || item.background ? "ready" : "loading",
      message: undefined
    };
  });
}

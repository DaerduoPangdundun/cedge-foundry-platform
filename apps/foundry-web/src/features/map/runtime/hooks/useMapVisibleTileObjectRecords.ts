import maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { PlatformObjectRecord } from "#shared/objects";
import type { MapLayerState, MapLoadState, MapSelection } from "../../model/shared/mapTypes";
import {
  mapHitSelection,
  type MapRenderedHit
} from "../../model/selection/mapHitSelection";
import {
  loadMapObjectRecordsByIds,
  type MapProjectScope
} from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapVisibleTileObjectRecords = {
  recordsByLayerId: ReadonlyMap<string, readonly PlatformObjectRecord[]>;
  loading: boolean;
  error: string | null;
};

/**
 * Discovers the identities currently rendered by Object Tile layers and
 * hydrates them through the governed Objects API.  MVT feature properties
 * are never treated as object records or published directly to outputs.
 */
export function useMapVisibleTileObjectRecords(options: {
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  mapRef: RefObject<maplibregl.Map | null>;
  scope: MapProjectScope;
  hiddenLayerIds?: ReadonlySet<string>;
}): MapVisibleTileObjectRecords {
  const [selections, setSelections] = useState<MapSelection[]>([]);
  const [state, setState] = useState<MapVisibleTileObjectRecords>({
    recordsByLayerId: new Map(),
    loading: false,
    error: null
  });
  const hiddenLayerIds = options.hiddenLayerIds;
  const collectVisibleTileSelections = useCallback(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") {
      setSelections((current) => current.length ? [] : current);
      return;
    }
    let hits: MapRenderedHit[];
    try {
      hits = map.queryRenderedFeatures() as MapRenderedHit[];
    } catch {
      setSelections((current) => current.length ? [] : current);
      return;
    }
    const next = mapVisibleTileSelections(options.layers, hits, hiddenLayerIds);
    const currentKey = selectionsKey(selections);
    if (currentKey !== selectionsKey(next)) setSelections(next);
  }, [hiddenLayerIds, options.layers, options.loadState, options.mapRef, selections]);

  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready") {
      setSelections((current) => current.length ? [] : current);
      return undefined;
    }
    collectVisibleTileSelections();
    map.on("load", collectVisibleTileSelections);
    map.on("moveend", collectVisibleTileSelections);
    map.on("zoomend", collectVisibleTileSelections);
    map.on("idle", collectVisibleTileSelections);
    map.on("sourcedata", collectVisibleTileSelections);
    return () => {
      map.off("load", collectVisibleTileSelections);
      map.off("moveend", collectVisibleTileSelections);
      map.off("zoomend", collectVisibleTileSelections);
      map.off("idle", collectVisibleTileSelections);
      map.off("sourcedata", collectVisibleTileSelections);
    };
  }, [collectVisibleTileSelections, options.loadState, options.mapRef]);

  const selectionSignature = useMemo(() => selectionsKey(selections), [selections]);
  useEffect(() => {
    const existing = recordsByLayerFromSelections(selections);
    const missingByType = new Map<string, string[]>();
    const known = new Set<string>();
    for (const selection of selections) {
      if (selection.record) continue;
      const key = objectIdentity(selection.objectTypeId, selection.objectId);
      if (known.has(key)) continue;
      known.add(key);
      const ids = missingByType.get(selection.objectTypeId) ?? [];
      ids.push(selection.objectId);
      missingByType.set(selection.objectTypeId, ids);
    }
    const missing = [...missingByType.entries()];
    setState({
      recordsByLayerId: missing.length ? new Map() : existing,
      loading: missing.length > 0,
      error: null
    });
    if (!missing.length) return undefined;

    const controller = new AbortController();
    void settleMapRuntimeQueries(missing, ([objectTypeId, objectIds]) => (
      loadMapObjectRecordsByIds(
        objectTypeId,
        objectIds,
        options.scope,
        controller.signal
      )
    )).then((results) => {
      if (controller.signal.aborted) return;
      const failures = results.flatMap((result) => (
        result.status === "rejected" ? [result.reason] : []
      ));
      if (failures.length) {
        setState({
          recordsByLayerId: new Map(),
          loading: false,
          error: failures.map(errorMessage).filter(
            (message, index, messages) => messages.indexOf(message) === index
          ).join("; ")
        });
        return;
      }
      const hydrated = results.flatMap((result) => (
        result.status === "fulfilled" ? result.value : []
      ));
      setState({
        recordsByLayerId: recordsByLayerFromSelections(selections, hydrated),
        loading: false,
        error: null
      });
    });
    return () => controller.abort();
  }, [options.scope.projectId, selectionSignature, selections]);

  return state;
}

export function mapVisibleTileSelections(
  layers: readonly MapLayerState[],
  hits: readonly MapRenderedHit[],
  hiddenLayerIds?: ReadonlySet<string>
): MapSelection[] {
  const renderLayers = layers.map((layer) => ({
    ...layer,
    locked: false,
    visible: !hiddenLayerIds?.has(layer.id) && layer.visible
  }));
  return mapHitSelection(renderLayers, [], hits).objects.filter(
    (selection) => selection.renderSource === "tile"
  );
}

function recordsByLayerFromSelections(
  selections: readonly MapSelection[],
  hydrated: readonly PlatformObjectRecord[] = []
): ReadonlyMap<string, readonly PlatformObjectRecord[]> {
  const recordsByIdentity = new Map<string, PlatformObjectRecord>();
  for (const record of hydrated) {
    recordsByIdentity.set(objectIdentity(record.objectTypeId, record.objectId), record);
  }
  const byLayer = new Map<string, Map<string, PlatformObjectRecord>>();
  for (const selection of selections) {
    const record = selection.record
      ?? recordsByIdentity.get(objectIdentity(selection.objectTypeId, selection.objectId));
    if (!record || !selection.layerId) continue;
    const layerRecords = byLayer.get(selection.layerId) ?? new Map();
    layerRecords.set(objectIdentity(record.objectTypeId, record.objectId), record);
    byLayer.set(selection.layerId, layerRecords);
  }
  return new Map([...byLayer].map(([layerId, records]) => [layerId, [...records.values()]]));
}

function selectionsKey(selections: readonly MapSelection[]): string {
  return [...new Set(selections.map((selection) => (
    `${selection.layerId ?? ""}:${selection.objectTypeId}:${selection.objectId}:${selection.bindingId}`
  )))].sort().join("|");
}

function objectIdentity(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\n${objectId}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

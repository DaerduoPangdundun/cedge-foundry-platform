import type { PlatformObjectRecord } from "#shared/objects";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type maplibregl from "maplibre-gl";
import {
  mapSelectedObjectRecords,
  mapVisibleObjectRecords
} from "../../model/embedded/mapEmbeddedOutputs";
import type { MapLayerState, MapLoadState, MapSelection } from "../../model/shared/mapTypes";
import {
  useMapVisibleTileObjectRecords
} from "./useMapVisibleTileObjectRecords";
import type { MapProjectScope } from "../services/mapObjectRecordService";

export function useMapEmbeddedOutputs({
  filteredPointKeys,
  layers,
  loadState,
  mapRef,
  onSelectedObjectsChange,
  onVisibleObjectsChange,
  selections,
  scope
}: {
  filteredPointKeys: ReadonlySet<string>;
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: RefObject<maplibregl.Map | null>;
  onSelectedObjectsChange?: (records: PlatformObjectRecord[]) => void;
  onVisibleObjectsChange?: (records: PlatformObjectRecord[]) => void;
  selections: MapSelection[];
  scope: MapProjectScope;
}) {
  const selectedCallbackRef = useRef(onSelectedObjectsChange);
  const visibleCallbackRef = useRef(onVisibleObjectsChange);
  const selectedKeyRef = useRef<string>();
  const visibleKeyRef = useRef<string>();
  selectedCallbackRef.current = onSelectedObjectsChange;
  visibleCallbackRef.current = onVisibleObjectsChange;
  const visibleTileObjects = useMapVisibleTileObjectRecords({
    layers,
    loadState,
    mapRef,
    scope
  });

  useEffect(() => {
    if (!selectedCallbackRef.current) return;
    const records = mapSelectedObjectRecords(layers, selections);
    const key = recordSetKey(records);
    if (key === selectedKeyRef.current) return;
    selectedKeyRef.current = key;
    selectedCallbackRef.current(records);
  }, [layers, selections]);

  useEffect(() => {
    if (!visibleCallbackRef.current) return undefined;
    const map = mapRef.current;
    const publishVisibleRecords = () => {
      const records = mapVisibleObjectRecords({
        bounds: map?.loaded() ? map.getBounds() : undefined,
        filteredPointKeys,
        layers,
        zoom: map?.getZoom() ?? 0
      });
      const tileRecords = visibleTileObjects.error
        ? []
        : [...visibleTileObjects.recordsByLayerId.values()].flatMap((items) => items);
      const combined = uniqueMapObjectRecords([...records, ...tileRecords]);
      const key = recordSetKey(combined);
      if (key === visibleKeyRef.current) return;
      visibleKeyRef.current = key;
      visibleCallbackRef.current?.(combined);
    };
    publishVisibleRecords();
    map?.on("load", publishVisibleRecords);
    map?.on("moveend", publishVisibleRecords);
    map?.on("idle", publishVisibleRecords);
    return () => {
      map?.off("load", publishVisibleRecords);
      map?.off("moveend", publishVisibleRecords);
      map?.off("idle", publishVisibleRecords);
    };
  }, [filteredPointKeys, layers, mapRef, visibleTileObjects.error, visibleTileObjects.recordsByLayerId]);
}

function recordSetKey(records: PlatformObjectRecord[]): string {
  return records
    .map((record) => `${record.objectTypeId}:${record.objectId}`)
    .sort()
    .join("|");
}

function uniqueMapObjectRecords(records: readonly PlatformObjectRecord[]): PlatformObjectRecord[] {
  const unique = new Map<string, PlatformObjectRecord>();
  for (const record of records) {
    unique.set(`${record.objectTypeId}:${record.objectId}`, record);
  }
  return [...unique.values()];
}

import type { PlatformObjectRecord } from "#shared/objects";
import maplibregl from "maplibre-gl";
import type {
  Dispatch,
  MutableRefObject,
  SetStateAction
} from "react";
import { useI18n } from "../../../i18n/context";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import type { ObjectType } from "../../../shared/types";
import { mapObjectPoints, type MapObjectPoint } from "../model/data/mapData";
import { defaultMapLayerStyleForObjectType } from "../model/layers/mapLayerStyle";
import {
  clearMapLayerObjectLoadErrors,
  createMapLayerId
} from "../model/layers/mapLayers";
import {
  mapLayerColors,
  type MapLayerState
} from "../model/shared/mapTypes";
import type {
  MapProjectScope
} from "../runtime/services/mapObjectRecordService";

export function useMapObjectAddition(options: {
  focusMapPoint: (
    point: MapObjectPoint,
    record?: PlatformObjectRecord,
    additive?: boolean
  ) => void;
  hasFittedInitialLayerRef: MutableRefObject<boolean>;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  projectScope: MapProjectScope;
  setAddDialogOpen: Dispatch<SetStateAction<boolean>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setLayers: Dispatch<SetStateAction<MapLayerState[]>>;
}) {
  const i18n = useI18n();

  function addSelectedObjects(
    objectType: ObjectType,
    records: PlatformObjectRecord[]
  ) {
    const points = mapObjectPoints(records, objectType);
    if (!records.length) return;
    options.setLayers((current) => {
      const existing = current.find((layer) => layer.objectType.id === objectType.id);
      if (!existing) {
        return [...current, newMapLayer(objectType, records, points, current.length, i18n)];
      }
      const mergedRecords = new Map(
        [...existing.records, ...records].map((record) => [record.objectId, record])
      );
      const restoredIds = new Set(records.map((record) => record.objectId));
      const nextRecords = [...mergedRecords.values()];
      return current.map((layer) => layer.id === existing.id
        ? {
            ...layer,
            records: nextRecords,
            points: mapObjectPoints(nextRecords, objectType),
            objectRecordsStatus: "ready",
            excludedObjectIds: layer.excludedObjectIds.filter((id) => !restoredIds.has(id)),
            status: "ready",
            visible: true,
            message: undefined,
            ...clearMapLayerObjectLoadErrors(layer, restoredIds)
          }
        : layer);
    });
    options.setDirty(true);
    options.setAddDialogOpen(false);
    if (points[0]) options.focusMapPoint(points[0], records[0]);
    fitAddedPoints(options.mapRef.current, points);
    options.hasFittedInitialLayerRef.current = true;
  }

  function addAllObjects(objectType: ObjectType) {
    const layerId = createMapLayerId(objectType.id);
    options.setLayers((current) => {
      const existing = current.find((layer) => layer.objectType.id === objectType.id);
      if (existing) {
        return current.map((layer) => layer.id === existing.id
          ? {
              ...layer,
              membershipMode: "all",
              unloadedObjectIds: undefined,
              records: [],
              points: [],
              objectRecordsStatus: "idle",
              status: "loading",
              visible: true,
              message: undefined
            }
          : layer);
      }
      return [...current, {
        ...newMapLayer(objectType, [], [], current.length, i18n),
        id: layerId,
        membershipMode: "all",
        objectRecordsStatus: "idle",
        status: "loading"
      }];
    });
    options.setDirty(true);
    options.setAddDialogOpen(false);
    options.hasFittedInitialLayerRef.current = true;
  }

  return { addAllObjects, addSelectedObjects };
}

function newMapLayer(
  objectType: ObjectType,
  records: PlatformObjectRecord[],
  points: MapObjectPoint[],
  index: number,
  i18n: ReturnType<typeof useI18n>
): MapLayerState {
  return {
    id: createMapLayerId(objectType.id),
    name: objectTypeDisplayName(objectType, i18n),
    objectType,
    records,
    points,
    excludedObjectIds: [],
    objectRecordsStatus: "ready",
    status: "ready",
    visible: true,
    locked: false,
    color: mapLayerColors[index % mapLayerColors.length]!,
    style: defaultMapLayerStyleForObjectType(objectType)
  };
}

function fitAddedPoints(
  map: maplibregl.Map | null,
  points: MapObjectPoint[]
): void {
  if (!map || points.length <= 1) return;
  const bounds = new maplibregl.LngLatBounds();
  points.forEach((point) => bounds.extend([point.longitude, point.latitude]));
  map.fitBounds(bounds, { padding: 90, maxZoom: 13, duration: 500 });
}

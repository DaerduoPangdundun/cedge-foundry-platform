import type { PlatformObjectRecord } from "#shared/objects";
import { mapObjectPoints } from "../../model/data/mapData";
import {
  defaultMapSpatialQuery,
  mapSpatialSearchFilterExpression
} from "../../model/add/mapSpatialSearch";
import {
  mapLayerScopedFilterExpression
} from "../../model/layers/mapLayers";
import {
  mapLayerRendersObjectTiles,
  mapVisibleObjectTileBindingIds
} from "../../model/layers/mapLoadingMethod";
import {
  mapSelectionKey
} from "../../model/selection/mapSelection";
import type {
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
import type { MapDrawing } from "../../model/tools/mapTools";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import {
  loadAllMapFilteredObjectRecords,
  type MapProjectScope
} from "./mapObjectRecordService";

export const MAP_SHAPE_SELECTION_CONCURRENCY = 4;

type MapShapeSelectionRecordLoader = typeof loadAllMapFilteredObjectRecords;

export async function loadMapTileShapeSelections(
  layers: readonly MapLayerState[],
  drawing: MapDrawing,
  scope: MapProjectScope,
  signal?: AbortSignal,
  loadRecords: MapShapeSelectionRecordLoader = loadAllMapFilteredObjectRecords
): Promise<MapSelection[]> {
  const selections = new Map<string, MapSelection>();
  const selectableLayers = layers.filter((layer) => (
    !layer.locked
    && layer.status === "ready"
    && mapLayerRendersObjectTiles(layer)
  ));
  const batches = await mapWithConcurrency(
    selectableLayers,
    MAP_SHAPE_SELECTION_CONCURRENCY,
    async (layer) => {
      const bindingIds = new Set(mapVisibleObjectTileBindingIds(layer));
      if (!bindingIds.size) return [];
      const spatialFilter = mapSpatialSearchFilterExpression(
        layer.objectType,
        drawing,
        defaultMapSpatialQuery,
        bindingIds
      );
      const records = await loadRecords(
        layer.objectType.id,
        scope,
        mapLayerScopedFilterExpression(layer, spatialFilter),
        signal
      );
      return mapTileSelectionsFromRecords(layer, records, bindingIds);
    }
  );
  for (const selection of batches.flat()) {
    selections.set(mapSelectionKey(selection), selection);
  }
  return [...selections.values()];
}

export function mapTileSelectionsFromRecords(
  layer: MapLayerState,
  records: readonly PlatformObjectRecord[],
  bindingIds: ReadonlySet<string>
): MapSelection[] {
  const recordByObjectId = new Map(
    records.map((record) => [record.objectId, record])
  );
  return mapObjectPoints([...records], layer.objectType)
    .filter((point) => bindingIds.has(point.bindingId))
    .map((point) => ({
      objectTypeId: point.objectTypeId,
      objectId: point.objectId,
      displayName: point.displayName,
      bindingId: point.bindingId,
      layerId: layer.id,
      point,
      record: recordByObjectId.get(point.objectId),
      renderSource: "tile" as const
    }));
}

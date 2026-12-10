import {
  mapPointIntersectsDrawing,
  type MapObjectPoint
} from "../data/mapData";
import {
  mapGeoshapeIntersectsDrawing,
  mapObjectGeoshapes
} from "../data/mapGeoshapes";
import { mapObjectTracks, mapTrackIntersectsDrawing } from "../tracks/mapTracks";
import { clearMapLayerObjectLoadErrors } from "../layers/mapLayers";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import type { MapDrawing } from "../tools/mapTools";
import {
  mapAnnotationDrawingShape,
  type MapAnnotation
} from "../annotations/mapAnnotations";

export function mapSelectionKey(selection: MapSelection): string {
  return `${selection.objectTypeId}:${selection.objectId}:${selection.bindingId}`;
}

export function mapSelectionSupportsSearchAround(
  selection: MapSelection | null | undefined
): selection is MapSelection {
  return Boolean(selection && selection.renderSource !== "tile");
}

export function mapSelectionsSupportSearchAround(
  selections: readonly MapSelection[]
): boolean {
  return selections.length > 0
    && selections.every((selection) => selection.renderSource !== "tile");
}

export function mapSelectionsSupportShapeCreation(
  selections: readonly MapSelection[]
): boolean {
  return selections.length > 0
    && selections.every((selection) => selection.renderSource !== "tile");
}

export function mapSelectionsSupportFiltering(
  selections: readonly MapSelection[]
): boolean {
  return selections.length > 0
    && selections.every((selection) => selection.renderSource !== "tile");
}

export function mapPointSelectionKey(point: MapObjectPoint): string {
  return `${point.objectTypeId}:${point.objectId}:${point.bindingId}`;
}

export function updateMapSelections(
  current: MapSelection[],
  selection: MapSelection,
  additive: boolean
): MapSelection[] {
  if (!additive) return [selection];
  const selectionKey = mapSelectionKey(selection);
  return current.some((candidate) => mapSelectionKey(candidate) === selectionKey)
    ? current.filter((candidate) => mapSelectionKey(candidate) !== selectionKey)
    : [...current, selection];
}

export function selectableMapSelections(
  layers: MapLayerState[],
  excludedKeys: ReadonlySet<string> = new Set()
): MapSelection[] {
  return mapSelectionsFromLayers(layers, false).filter(
    (selection) => !excludedKeys.has(mapSelectionKey(selection))
  );
}

function mapSelectionsFromLayers(
  layers: MapLayerState[],
  includeLocked: boolean
): MapSelection[] {
  const selections = new Map<string, MapSelection>();
  for (const layer of layers) {
    if (
      !layer.visible
      || (!includeLocked && layer.locked)
      || layer.status !== "ready"
    ) continue;
    const records = new Map(layer.records.map((record) => [record.objectId, record]));
    for (const point of layer.points) {
      const selection: MapSelection = {
        objectTypeId: point.objectTypeId,
        objectId: point.objectId,
        displayName: point.displayName,
        bindingId: point.bindingId,
        layerId: layer.id,
        point,
        ...(records.get(point.objectId) ? { record: records.get(point.objectId) } : {})
      };
      selections.set(mapSelectionKey(selection), selection);
    }
  }
  return [...selections.values()];
}

export function selectAllMapItems(
  layers: MapLayerState[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  return selectableMapSelections(layers, excludedKeys);
}

export function selectMapLayerItems(
  layers: MapLayerState[],
  layerId: string
): MapSelection[] {
  return mapSelectionsFromLayers(
    layers.filter((layer) => layer.id === layerId),
    true
  );
}

export function selectMapItemsByKeys(
  layers: MapLayerState[],
  keys: ReadonlySet<string>
): MapSelection[] {
  return selectableMapSelections(layers).filter(
    (selection) => keys.has(mapSelectionKey(selection))
  );
}

export function selectMapItemsIntersectingDrawings(
  layers: MapLayerState[],
  drawings: readonly MapDrawing[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  if (!drawings.length) return [];
  return selectableMapSelections(layers, excludedKeys).filter((selection) => (
    drawings.some((drawing) => selectionIntersectsDrawing(layers, selection, drawing))
  ));
}

function selectionIntersectsDrawing(
  layers: MapLayerState[],
  selection: MapSelection,
  drawing: MapDrawing
): boolean {
  const layer = layers.find((candidate) => (
    candidate.objectType.id === selection.objectTypeId
    && candidate.points.some((point) => mapPointSelectionKey(point) === mapSelectionKey(selection))
  ));
  const record = selection.record
    ?? layer?.records.find((candidate) => candidate.objectId === selection.objectId);
  const tracks = layer?.objectType.spatial?.trackBindings?.some(
    (binding) => binding.bindingId === selection.bindingId
  )
    ? mapObjectTracks(
        layer.records.filter((candidate) => candidate.objectId === selection.objectId),
        layer.objectType,
        selection.bindingId
      )
    : [];
  if (tracks.length) {
    return tracks.some((track) => mapTrackIntersectsDrawing(track, drawing));
  }
  const shapes = layer && record
    ? mapObjectGeoshapes([record], layer.objectType, selection.bindingId)
    : [];
  if (shapes.length) {
    return shapes.some((shape) => mapGeoshapeIntersectsDrawing(shape.geometry, drawing));
  }
  return mapPointIntersectsDrawing(
    [selection.point.longitude, selection.point.latitude],
    drawing
  );
}

export function selectMapItemsIntersectingSelections(
  layers: MapLayerState[],
  current: readonly MapSelection[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  if (!current.length) return [];
  const selectedCoordinates = current.map(({ point }) => (
    [point.longitude, point.latitude] as const
  ));
  return selectableMapSelections(layers, excludedKeys).filter(({ point }) => (
    selectedCoordinates.some(([longitude, latitude]) => (
      Math.abs(point.longitude - longitude) <= Number.EPSILON
      && Math.abs(point.latitude - latitude) <= Number.EPSILON
    ))
  ));
}

export function selectMapItemsIntersectingMixedSelection(
  layers: MapLayerState[],
  selections: readonly MapSelection[],
  annotations: readonly MapAnnotation[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  return mergeMapSelectionBatch(
    selectMapItemsIntersectingSelections(layers, selections, excludedKeys),
    selectMapItemsIntersectingDrawings(layers, annotations.map((annotation) => ({
      id: annotation.id,
      shape: mapAnnotationDrawingShape(annotation.shape),
      coordinates: annotation.coordinates
    })), excludedKeys),
    true
  );
}

export function mergeMapSelectionBatch(
  current: MapSelection[],
  batch: MapSelection[],
  additive: boolean
): MapSelection[] {
  if (!additive) return batch;
  const merged = new Map(current.map((selection) => [
    mapSelectionKey(selection),
    selection
  ]));
  for (const selection of batch) {
    merged.set(mapSelectionKey(selection), selection);
  }
  return [...merged.values()];
}

export function selectAllMapItemsOfCurrentType(
  layers: MapLayerState[],
  current: MapSelection[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  const objectTypes = new Set(current.map((selection) => selection.objectTypeId));
  if (objectTypes.size !== 1) return current;
  const [objectTypeId] = objectTypes;
  return selectableMapSelections(layers, excludedKeys).filter(
    (selection) => selection.objectTypeId === objectTypeId
  );
}

export function invertMapSelection(
  layers: MapLayerState[],
  current: MapSelection[],
  excludedKeys?: ReadonlySet<string>
): MapSelection[] {
  const selectedKeys = new Set(current.map(mapSelectionKey));
  return selectableMapSelections(layers, excludedKeys).filter(
    (selection) => !selectedKeys.has(mapSelectionKey(selection))
  );
}

export function removeSelectionsFromMapLayers(
  layers: MapLayerState[],
  selections: MapSelection[]
): MapLayerState[] {
  const selectedByType = new Map<string, Set<string>>();
  for (const selected of selections) {
    const ids = selectedByType.get(selected.objectTypeId) ?? new Set<string>();
    ids.add(selected.objectId);
    selectedByType.set(selected.objectTypeId, ids);
  }
  return layers.map((layer) => {
    const removedIds = selectedByType.get(layer.objectType.id);
    if (!removedIds?.size) return layer;
    return {
      ...layer,
      records: layer.records.filter((record) => !removedIds.has(record.objectId)),
      points: layer.points.filter((point) => !removedIds.has(point.objectId)),
      excludedObjectIds: [...new Set([...layer.excludedObjectIds, ...removedIds])],
      ...clearMapLayerObjectLoadErrors(layer, removedIds)
    };
  });
}

function selectedObjectIds(selections: MapSelection[]): Set<string> | null {
  const objectTypeId = selections[0]?.objectTypeId;
  if (!objectTypeId || selections.some((selection) => selection.objectTypeId !== objectTypeId)) {
    return null;
  }
  return new Set(selections.map((selection) => selection.objectId));
}

function selectedLayerContent(
  layers: MapLayerState[],
  selections: MapSelection[]
) {
  const ids = selectedObjectIds(selections);
  if (!ids) return null;
  const objectTypeId = selections[0]!.objectTypeId;
  const records = new Map(
    layers
      .filter((layer) => layer.objectType.id === objectTypeId)
      .flatMap((layer) => layer.records)
      .filter((record) => ids.has(record.objectId))
      .map((record) => [record.objectId, record])
  );
  for (const selection of selections) {
    if (selection.record) records.set(selection.objectId, selection.record);
  }
  const points = new Map(
    layers
      .filter((layer) => layer.objectType.id === objectTypeId)
      .flatMap((layer) => layer.points)
      .filter((point) => ids.has(point.objectId))
      .map((point) => [point.id, point])
  );
  for (const selection of selections) points.set(selection.point.id, selection.point);
  return { ids, objectTypeId, records: [...records.values()], points: [...points.values()] };
}

function removeContentFromSourceLayer(
  layer: MapLayerState,
  objectTypeId: string,
  ids: Set<string>
): MapLayerState {
  if (layer.objectType.id !== objectTypeId) return layer;
  return {
    ...layer,
    records: layer.records.filter((record) => !ids.has(record.objectId)),
    points: layer.points.filter((point) => !ids.has(point.objectId)),
    excludedObjectIds: [...new Set([...layer.excludedObjectIds, ...ids])]
  };
}

export function moveSelectionsToExistingLayer(
  layers: MapLayerState[],
  selections: MapSelection[],
  targetLayerId: string
): MapLayerState[] {
  const content = selectedLayerContent(layers, selections);
  const target = layers.find((layer) => layer.id === targetLayerId);
  if (!content || !target || target.objectType.id !== content.objectTypeId) return layers;
  return layers.map((layer) => {
    if (layer.id !== targetLayerId) {
      return removeContentFromSourceLayer(layer, content.objectTypeId, content.ids);
    }
    const records = new Map(
      [...layer.records, ...content.records].map((record) => [record.objectId, record])
    );
    const points = new Map(
      [...layer.points, ...content.points].map((point) => [point.id, point])
    );
    return {
      ...layer,
      records: [...records.values()],
      points: [...points.values()],
      excludedObjectIds: layer.excludedObjectIds.filter((id) => !content.ids.has(id))
    };
  });
}

export function moveSelectionsToNewLayer(
  layers: MapLayerState[],
  selections: MapSelection[],
  newLayer: Pick<MapLayerState, "id" | "name" | "color" | "style">
): MapLayerState[] {
  const content = selectedLayerContent(layers, selections);
  const sourceIndex = content
    ? layers.findIndex((layer) => layer.objectType.id === content.objectTypeId)
    : -1;
  if (!content || sourceIndex < 0) return layers;
  const source = layers[sourceIndex]!;
  const remaining = layers.map((layer) => (
    removeContentFromSourceLayer(layer, content.objectTypeId, content.ids)
  ));
  remaining.splice(sourceIndex, 0, {
    ...newLayer,
    objectType: source.objectType,
    records: content.records,
    points: content.points,
    excludedObjectIds: [],
    status: "ready",
    visible: true,
    locked: false
  });
  return remaining;
}

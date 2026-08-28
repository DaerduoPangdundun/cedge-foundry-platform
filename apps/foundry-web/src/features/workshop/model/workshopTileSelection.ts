import type { MapLayerState, MapSelection } from "../../map/model/shared/mapTypes";
import {
  mapHitSelection,
  type MapRenderedHit
} from "../../map/model/selection/mapHitSelection";
import { mapSelectionKey, updateMapSelections } from "../../map/model/selection/mapSelection";
import type { WorkshopRuntimeObject } from "../workshopTypes";

export function workshopTileHitSelections(
  layers: MapLayerState[],
  hits: readonly MapRenderedHit[],
  projectId?: string
): MapSelection[] {
  if (!projectId?.trim()) return [];
  const eligibleLayerIds = new Set(layers.map((layer) => layer.id));
  // Provider membership records prove IDs only; they are not hydrated object
  // details and must never be attached to a tile selection.
  const selectionLayers = layers.map((layer) => ({ ...layer, records: [] }));
  return mapHitSelection(selectionLayers, [], hits.filter((hit) => {
    const metadata = renderedMetadata(hit.layer?.metadata);
    return metadata.platformObjectTile === true
      && typeof metadata.platformMapLayerId === "string"
      && eligibleLayerIds.has(metadata.platformMapLayerId);
  })).objects.filter((selection) => {
    const layer = layers.find((candidate) => candidate.id === selection.layerId);
    const renderedBindingIds = new Set(layer?.style.displays.flatMap((display) => {
      if (display.type === "circle" || display.type === "icon") {
        return display.geometrySource?.bindingId ? [display.geometrySource.bindingId] : [];
      }
      return display.type === "geoshape" && display.shapeBindingId
        ? [display.shapeBindingId]
        : [];
    }) ?? []);
    return selection.renderSource === "tile"
      && layer?.objectType.id === selection.objectTypeId
      && renderedBindingIds.has(selection.bindingId);
  });
}

export function workshopHydratedTileOutputs(
  selections: readonly MapSelection[],
  pending: ReadonlyMap<string, boolean>
): Array<{ selection: MapSelection & { record: NonNullable<MapSelection["record"]> }; additive: boolean }> {
  return selections.flatMap((selection) => {
    const additive = pending.get(mapSelectionKey(selection));
    return selection.record && additive !== undefined
      ? [{ selection: selection as MapSelection & { record: NonNullable<MapSelection["record"]> }, additive }]
      : [];
  });
}

export function workshopHydratedTileOutputBatches(
  selections: readonly MapSelection[],
  pending: ReadonlyMap<string, boolean>
): Array<{
  layerId: string;
  outputs: Array<{
    selection: MapSelection & { record: NonNullable<MapSelection["record"]> };
    additive: boolean;
  }>;
}> {
  const byLayer = new Map<string, ReturnType<typeof workshopHydratedTileOutputs>>();
  for (const output of workshopHydratedTileOutputs(selections, pending)) {
    if (!output.selection.layerId) continue;
    const current = byLayer.get(output.selection.layerId) ?? [];
    current.push(output);
    byLayer.set(output.selection.layerId, current);
  }
  return [...byLayer].map(([layerId, outputs]) => ({ layerId, outputs }));
}

export function workshopApplyHydratedTileSelectionOutputs(
  records: readonly WorkshopRuntimeObject[],
  selectedObjectIds: ReadonlySet<string>,
  outputs: ReadonlyArray<{ record: WorkshopRuntimeObject; additive: boolean }>
): WorkshopRuntimeObject[] {
  const recordsById = new Map(records.map((record) => [record.id, record]));
  const selectedIds = new Set(selectedObjectIds);
  for (const { record, additive } of outputs) {
    recordsById.set(record.id, record);
    if (!additive) selectedIds.clear();
    if (additive && selectedIds.has(record.id)) selectedIds.delete(record.id);
    else selectedIds.add(record.id);
  }
  return [...selectedIds].flatMap((objectId) => {
    const record = recordsById.get(objectId);
    return record ? [record] : [];
  });
}

export function updateWorkshopTileSelections(
  current: MapSelection[],
  selection: MapSelection,
  additive: boolean
): MapSelection[] {
  return updateMapSelections(current, selection, additive);
}

export function validWorkshopTileSelections(
  selections: MapSelection[],
  layers: readonly MapLayerState[],
  hiddenLayerIds: ReadonlySet<string>
): MapSelection[] {
  const validLayerIds = new Set(layers.filter(
    (layer) => layer.visible && !hiddenLayerIds.has(layer.id)
  ).map((layer) => layer.id));
  return selections.filter((selection) => (
    selection.renderSource === "tile"
    && Boolean(selection.layerId)
    && validLayerIds.has(selection.layerId!)
    && layers.some((layer) => (
      layer.id === selection.layerId
      && layer.objectType.id === selection.objectTypeId
    ))
  ));
}

export function workshopTileSelectionKey(selection: MapSelection): string {
  return mapSelectionKey(selection);
}

function renderedMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

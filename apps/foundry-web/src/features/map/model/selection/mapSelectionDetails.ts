import type {
  PlatformObjectRecord,
  PlatformObjectTimeSeriesSample
} from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import { mapFunctionRecordIdentity, mapFunctionValueSourceKey } from "../functions/mapFunctionStyle";
import type {
  MapFunctionValueSource,
  MapFunctionValuesBySource,
  MapLayerState,
  MapSelectedPropertyRow,
  MapSelection
} from "../shared/mapTypes";
import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineEntry
} from "../time/mapTime";

export type MapSelectionSeries = {
  propertyId: string;
  label: string;
  samples: PlatformObjectTimeSeriesSample[];
};

export type MapSelectionComputedField = {
  id: string;
  source: MapFunctionValueSource;
  value?: string | number;
  error?: string;
};

export function mapSelectionLayer(
  selection: MapSelection,
  layers: readonly MapLayerState[]
): MapLayerState | null {
  if (selection.layerId) {
    const exact = layers.find((layer) => (
      layer.id === selection.layerId
      && layer.objectType.id === selection.objectTypeId
    ));
    if (exact) return exact;
  }
  const compatible = layers.filter(
    (layer) => layer.objectType.id === selection.objectTypeId
  );
  const containing = compatible.filter((layer) => (
    layer.records.some((record) => record.objectId === selection.objectId)
    || layer.points.some((point) => (
      point.objectId === selection.objectId
      && point.bindingId === selection.bindingId
    ))
  ));
  if (containing.length === 1) return containing[0]!;
  if (containing.length > 1) return null;
  return compatible.length === 1 ? compatible[0]! : null;
}

export function mapSelectedFunctionRuntimeLayers(
  layers: readonly MapLayerState[],
  selections: readonly MapSelection[]
): readonly MapLayerState[] {
  const recordsByLayerId = new Map<string, PlatformObjectRecord[]>();
  for (const selection of selections) {
    if (!selection.record) continue;
    const layer = mapSelectionLayer(selection, layers);
    if (!layer) continue;
    const current = recordsByLayerId.get(layer.id) ?? [];
    if (!current.some((record) => record.objectId === selection.record!.objectId)) {
      recordsByLayerId.set(layer.id, [...current, selection.record]);
    }
  }
  let changed = false;
  const projected = layers.map((layer) => {
    const selectedRecords = recordsByLayerId.get(layer.id);
    if (!selectedRecords?.length) return layer;
    const records = new Map(
      layer.records.map((record) => [record.objectId, record])
    );
    for (const record of selectedRecords) records.set(record.objectId, record);
    if (records.size === layer.records.length) return layer;
    changed = true;
    return { ...layer, records: [...records.values()] };
  });
  return changed ? projected : layers;
}

export function mapSelectionPropertyRows(
  selection: MapSelection,
  objectType: ObjectType | undefined,
  propertyLabel: (property: ObjectType["properties"][number]) => string
): MapSelectedPropertyRow[] {
  const definitions = new Map(
    (objectType?.properties ?? []).map((property) => [property.id, property])
  );
  return Object.entries(selection.record?.properties ?? {})
    .filter(([, value]) => (
      value === null
      || typeof value === "string"
      || typeof value === "number"
      || typeof value === "boolean"
    ))
    .map(([propertyId, value]) => {
      const property = definitions.get(propertyId);
      return {
        propertyId,
        label: property ? propertyLabel(property) : propertyId,
        value: value === null ? "—" : String(value)
      };
    });
}

export function mapSelectionSeries(
  selection: MapSelection,
  objectType: ObjectType | undefined,
  extent: MapTimeExtent | null,
  propertyLabel: (property: ObjectType["properties"][number]) => string
): MapSelectionSeries[] {
  const declaredPropertyIds = new Set(
    (objectType?.timeSeriesProperties ?? []).map((definition) => definition.propertyId)
  );
  if (!declaredPropertyIds.size) return [];
  const definitions = new Map(
    (objectType?.properties ?? []).map((property) => [property.id, property])
  );
  return Object.entries(selection.record?.timeSeries?.properties ?? {})
    .filter(([propertyId]) => declaredPropertyIds.has(propertyId))
    .map(([propertyId, samples]) => {
      const property = definitions.get(propertyId);
      return {
        propertyId,
        label: property ? propertyLabel(property) : propertyId,
        samples: samples
          .filter((sample) => {
            const timestamp = Date.parse(sample.timestamp);
            return Number.isFinite(timestamp)
              && (!extent || (timestamp >= extent.start && timestamp <= extent.end));
          })
          .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp))
      };
    })
    .filter((series) => series.samples.length > 0)
    .sort((left, right) => left.label.localeCompare(right.label));
}

export function mapSelectionEvents(
  selection: MapSelection,
  entries: MapTimelineEntry[],
  bindings: MapTimeBinding[],
  extent: MapTimeExtent | null
): MapTimelineEntry[] {
  const eventBindingIds = new Set(
    bindings.filter((binding) => binding.shape !== "track").map((binding) => binding.id)
  );
  return entries
    .filter((entry) => (
      eventBindingIds.has(entry.bindingId)
      && entry.objectTypeId === selection.objectTypeId
      && entry.objectId === selection.objectId
      && (!extent || (
        entry.timestamp <= extent.end
        && entry.endTimestamp >= extent.start
      ))
    ))
    .sort((left, right) => right.timestamp - left.timestamp);
}

export function mapSelectionComputedFields(
  selection: MapSelection,
  layers: readonly MapLayerState[],
  valuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>,
  errorsByLayerId: Readonly<Record<string, Readonly<Record<string, string>>>>
): MapSelectionComputedField[] {
  const rows = new Map<string, MapSelectionComputedField>();
  const targetLayer = mapSelectionLayer(selection, layers);
  if (!targetLayer) return [];
  for (const layer of layers) {
    if (layer.id !== targetLayer.id) continue;
    const record = layer.records.find(
      (candidate) => candidate.objectId === selection.objectId
    ) ?? (
      selection.record?.objectId === selection.objectId
        ? selection.record
        : undefined
    );
    if (!record) continue;
    for (const field of layer.style.computedFields ?? []) {
      const sourceKey = mapFunctionValueSourceKey(field.valueSource);
      if (rows.has(sourceKey)) continue;
      const runtimeError = errorsByLayerId[layer.id]?.[sourceKey];
      try {
        const identity = mapFunctionRecordIdentity(record, field.valueSource.identityPath);
        const value = valuesByLayerId[layer.id]?.[sourceKey]?.[identity];
        rows.set(sourceKey, {
          id: field.id,
          source: field.valueSource,
          ...(value === undefined ? {} : { value }),
          ...(runtimeError ? { error: runtimeError } : {})
        });
      } catch (error) {
        rows.set(sourceKey, {
          id: field.id,
          source: field.valueSource,
          error: error instanceof Error ? error.message : "Map Function identity is invalid"
        });
      }
    }
  }
  return [...rows.values()];
}

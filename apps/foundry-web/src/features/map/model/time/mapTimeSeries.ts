import type { PlatformObjectTimeSeriesSample } from "#shared/objects";
import { propertyDisplayName } from "../../../../shared/foundry-model";
import type { I18nApi } from "../../../../i18n/core";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import { mapSelectionLayer } from "../selection/mapSelectionDetails";
import type { MapTimeExtent } from "./mapTime";

export const MAP_PINNED_TIME_SERIES_LIMIT = 12;

export type MapPinnedTimeSeries = {
  layerId: string;
  objectTypeId: string;
  objectId: string;
  propertyId: string;
  color: string;
  visible: boolean;
};

export type MapResolvedTimeSeries = MapPinnedTimeSeries & {
  id: string;
  label: string;
  objectLabel: string;
  samples: PlatformObjectTimeSeriesSample[];
};

export function mapPinnedTimeSeriesId(
  value: Pick<MapPinnedTimeSeries, "layerId" | "objectTypeId" | "objectId" | "propertyId">
): string {
  return [value.layerId, value.objectTypeId, value.objectId, value.propertyId]
    .map((part) => encodeURIComponent(part))
    .join(":");
}

export function mapPinnedTimeSeriesForSelection(
  selection: MapSelection,
  propertyId: string,
  layers: readonly MapLayerState[]
): MapPinnedTimeSeries | null {
  const layer = mapSelectionLayer(selection, layers);
  const record = selection.record;
  if (!layer || !record || record.objectId !== selection.objectId) return null;
  if (!layer.objectType.timeSeriesProperties?.some(
    (definition) => definition.propertyId === propertyId
  )) return null;
  if (!validNumericSamples(record.timeSeries?.properties[propertyId]).length) return null;
  return {
    layerId: layer.id,
    objectTypeId: layer.objectType.id,
    objectId: record.objectId,
    propertyId,
    color: validSeriesColor(layer.color) ? layer.color : "#2d72d2",
    visible: true
  };
}

export function resolveMapPinnedTimeSeries(
  pins: readonly MapPinnedTimeSeries[],
  layers: readonly MapLayerState[],
  i18n: I18nApi
): MapResolvedTimeSeries[] {
  return pins.slice(0, MAP_PINNED_TIME_SERIES_LIMIT).flatMap((pin) => {
    const layer = layers.find((candidate) => (
      candidate.id === pin.layerId
      && candidate.objectType.id === pin.objectTypeId
    ));
    if (!layer?.objectType.timeSeriesProperties?.some(
      (definition) => definition.propertyId === pin.propertyId
    )) return [];
    const record = layer.records.find((candidate) => candidate.objectId === pin.objectId);
    if (!record) return [];
    const samples = validNumericSamples(record.timeSeries?.properties[pin.propertyId]);
    if (!samples.length) return [];
    const property = layer.objectType.properties.find(
      (candidate) => candidate.id === pin.propertyId
    );
    const displayField = layer.objectType.displayField;
    return [{
      ...pin,
      id: mapPinnedTimeSeriesId(pin),
      label: property ? propertyDisplayName(property, i18n) : pin.propertyId,
      objectLabel: String((displayField ? record.properties[displayField] : undefined) ?? record.objectId),
      samples
    }];
  });
}

export function mapTimeSeriesValueAt(
  samples: readonly PlatformObjectTimeSeriesSample[],
  selectedTime: number | null
): PlatformObjectTimeSeriesSample | null {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return null;
  let current: PlatformObjectTimeSeriesSample | null = null;
  for (const sample of validNumericSamples(samples)) {
    if (Date.parse(sample.timestamp) > selectedTime) break;
    current = sample;
  }
  return current;
}

export function mapTimeSeriesExtent(
  series: readonly Pick<MapResolvedTimeSeries, "samples">[]
): MapTimeExtent | null {
  const timestamps = series.flatMap((item) => item.samples.map(
    (sample) => Date.parse(sample.timestamp)
  )).filter(Number.isFinite);
  return timestamps.length
    ? { start: Math.min(...timestamps), end: Math.max(...timestamps) }
    : null;
}

export function combineMapTimeExtents(
  left: MapTimeExtent | null,
  right: MapTimeExtent | null
): MapTimeExtent | null {
  if (!left) return right ? { ...right } : null;
  if (!right) return { ...left };
  return {
    start: Math.min(left.start, right.start),
    end: Math.max(left.end, right.end)
  };
}

function validNumericSamples(
  samples: readonly PlatformObjectTimeSeriesSample[] | undefined
): PlatformObjectTimeSeriesSample[] {
  return (samples ?? [])
    .filter((sample) => Number.isFinite(Date.parse(sample.timestamp)) && Number.isFinite(sample.value))
    .slice()
    .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}

export function validSeriesColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

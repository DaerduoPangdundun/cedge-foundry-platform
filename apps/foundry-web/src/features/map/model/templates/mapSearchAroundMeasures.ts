import type { PlatformObjectRecord } from "#shared/objects";
import type { I18nApi } from "../../../../i18n/core";
import { propertyDisplayName } from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  mapPinnedTimeSeriesId,
  type MapResolvedTimeSeries
} from "../time/mapTimeSeries";

export type MapSearchAroundMeasureBinding = {
  measureId: string;
  objects: Array<{ objectTypeId: string; objectId: string }>;
};

const SEARCH_AROUND_SERIES_COLORS = [
  "#2d72d2", "#238551", "#c87619", "#8f398f", "#c23030", "#00998c"
] as const;

/** Resolves measures only through published Ontology time-series bindings. */
export function mapSearchAroundMeasureSeries(
  measures: readonly MapSearchAroundMeasureBinding[],
  records: readonly PlatformObjectRecord[],
  objectTypes: readonly ObjectType[],
  i18n: I18nApi
): MapResolvedTimeSeries[] {
  const recordsByKey = new Map(records.map((record) => [
    objectKey(record.objectTypeId, record.objectId), record
  ]));
  const objectTypesById = new Map(objectTypes.map((objectType) => [objectType.id, objectType]));
  const resolved = new Map<string, MapResolvedTimeSeries>();

  measures.forEach((measure, measureIndex) => {
    const measureId = measure.measureId.trim();
    if (!measureId) return;
    measure.objects.forEach((identity) => {
      const objectType = objectTypesById.get(identity.objectTypeId);
      const record = recordsByKey.get(objectKey(identity.objectTypeId, identity.objectId));
      const definition = objectType?.timeSeriesProperties?.find(
        (candidate) => candidate.propertyId === measureId
      );
      const samples = record?.timeSeries?.properties[measureId]?.filter((sample) => (
        Number.isFinite(sample.value) && Number.isFinite(Date.parse(sample.timestamp))
      )) ?? [];
      if (!objectType || !record || !definition || !samples.length) return;
      const property = objectType.properties.find((candidate) => candidate.id === measureId);
      const pin = {
        layerId: `search-around:${encodeURIComponent(objectType.id)}`,
        objectTypeId: objectType.id,
        objectId: record.objectId,
        propertyId: measureId
      };
      const id = mapPinnedTimeSeriesId(pin);
      if (resolved.has(id)) return;
      resolved.set(id, {
        ...pin,
        id,
        color: SEARCH_AROUND_SERIES_COLORS[measureIndex % SEARCH_AROUND_SERIES_COLORS.length]!,
        visible: true,
        label: property ? propertyDisplayName(property, i18n) : measureId,
        objectLabel: String(
          (objectType.displayField ? record.properties[objectType.displayField] : undefined)
          ?? record.objectId
        ),
        samples
      });
    });
  });
  return [...resolved.values()];
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

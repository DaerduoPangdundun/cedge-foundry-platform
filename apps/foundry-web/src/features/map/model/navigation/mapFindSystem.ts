import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord
} from "#shared/objects";
import { mapLayerScopedFilterExpression } from "../layers/mapLayers";
import {
  mapObjectPoints,
  type MapFindResult
} from "../data/mapData";
import type { MapLayerState } from "../shared/mapTypes";

const MAX_MAP_FIND_PROPERTIES = 40;
const MAX_MAP_FIND_QUERY_LENGTH = 200;

export function normalizedMapFindQuery(query: string): string {
  return query.replace(/\s+/gu, " ").trim().slice(0, MAX_MAP_FIND_QUERY_LENGTH);
}

export function mapFindObjectSetFilterExpression(
  layer: MapLayerState,
  query: string
): PlatformObjectFilterExpression | null {
  const normalized = normalizedMapFindQuery(query);
  if (!normalized) return null;
  const propertyClauses = [...layer.objectType.properties]
    .sort((left, right) => {
      const priority = (propertyId: string) => (
        propertyId === layer.objectType.displayField
          ? 0
          : propertyId === layer.objectType.primaryKey
            ? 1
            : 2
      );
      return priority(left.id) - priority(right.id)
        || left.id.localeCompare(right.id);
    })
    .flatMap<PlatformObjectFilterExpression>((property) => {
      const type = property.type.trim().toLowerCase();
      if (type === "string") {
        return [{
          kind: "property",
          propertyId: property.id,
          operator: "contains",
          value: normalized
        }];
      }
      if (["integer", "long", "double", "float", "decimal"].includes(type)) {
        const numeric = Number(normalized);
        return Number.isFinite(numeric)
          ? [{
              kind: "property",
              propertyId: property.id,
              operator: "equals",
              value: numeric
            }]
          : [];
      }
      if (type === "boolean" && /^(?:true|false)$/iu.test(normalized)) {
        return [{
          kind: "property",
          propertyId: property.id,
          operator: "equals",
          value: normalized.toLowerCase() === "true"
        }];
      }
      return [];
    })
    .slice(0, MAX_MAP_FIND_PROPERTIES);
  if (!propertyClauses.length) return null;
  const textFilter: PlatformObjectFilterExpression = propertyClauses.length === 1
    ? propertyClauses[0]!
    : {
        kind: "group",
        operator: "or",
        clauses: propertyClauses
      };
  return mapLayerScopedFilterExpression(layer, textFilter) ?? textFilter;
}

export function mapFindResultsFromSystemRecords(
  layer: MapLayerState,
  records: readonly PlatformObjectRecord[]
): MapFindResult[] {
  const validRecords = records.filter((record) => (
    record.objectTypeId === layer.objectType.id || !record.objectTypeId
  ));
  const pointsByObjectId = new Map<string, typeof layer.points>();
  for (const point of layer.points) {
    const current = pointsByObjectId.get(point.objectId) ?? [];
    pointsByObjectId.set(point.objectId, [...current, point]);
  }
  return validRecords.flatMap((record) => {
    const existingPoints = pointsByObjectId.get(record.objectId) ?? [];
    const points = existingPoints.length
      ? existingPoints
      : mapObjectPoints([{
          ...record,
          objectTypeId: record.objectTypeId || layer.objectType.id
        }], layer.objectType);
    return points.map((point) => ({
      objectType: layer.objectType,
      point,
      record
    }));
  });
}

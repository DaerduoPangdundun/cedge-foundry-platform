import type { PlatformObjectAggregationResponse } from "#shared/objects";
import {
  ontologyPropertyTypeIsNumeric,
  ontologyPropertyTypeIsTemporal
} from "#shared/ontology";
import type { ObjectType, OntologyProperty } from "../../../shared/types";

export type ObjectExplorerPerspective = "explore" | "results";
export type ObjectExplorerChartKind = "listogram" | "histogram";

export type ObjectExplorerChartDatum = {
  key: string;
  value: unknown;
  count: number;
};

export function objectExplorerDefaultChartPropertyIds(objectType: ObjectType): string[] {
  const properties = objectType.properties ?? [];
  const available = new Set(properties.filter(isChartProperty).map((property) => property.id));
  const preferred = [
    ...(objectType.keyProperties ?? []),
    objectType.displayField,
    ...properties.map((property) => property.id)
  ];
  return [...new Set(preferred)]
    .filter((propertyId): propertyId is string => typeof propertyId === "string")
    .filter((propertyId) => available.has(propertyId))
    .slice(0, 4);
}

export function objectExplorerChartKind(property: OntologyProperty): ObjectExplorerChartKind {
  return ontologyPropertyTypeIsNumeric(property.type) || ontologyPropertyTypeIsTemporal(property.type)
    ? "histogram"
    : "listogram";
}

export function objectExplorerChartData(response: PlatformObjectAggregationResponse): ObjectExplorerChartDatum[] {
  return response.buckets.flatMap((bucket, index) => {
    const count = Number(bucket.metricValue ?? bucket.objectCount);
    if (!Number.isFinite(count) || count < 0) return [];
    const value = bucket.key ?? null;
    return [{
      key: `${String(value)}:${index}`,
      value,
      count
    }];
  });
}

export function objectExplorerMoveChart(
  propertyIds: string[],
  propertyId: string,
  direction: -1 | 1
): string[] {
  const index = propertyIds.indexOf(propertyId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= propertyIds.length) return propertyIds;
  const next = [...propertyIds];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function isChartProperty(property: OntologyProperty): boolean {
  return property.type !== "object" && property.type !== "vector";
}

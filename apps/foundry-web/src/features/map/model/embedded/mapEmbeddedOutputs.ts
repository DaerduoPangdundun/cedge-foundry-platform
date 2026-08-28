import type { PlatformObjectRecord } from "#shared/objects";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";
import { mapPointSelectionKey } from "../selection/mapSelection";

export type MapEmbeddedObjectFilterOperator =
  | "equals"
  | "not_equals"
  | "in"
  | "not_in"
  | "contains"
  | "starts_with"
  | "greater_than"
  | "greater_than_or_equal"
  | "less_than"
  | "less_than_or_equal"
  | "is_null"
  | "is_not_null";

export type MapEmbeddedObjectFilterPredicate = {
  propertyId: string;
  operator: MapEmbeddedObjectFilterOperator;
  value?: unknown;
};

/**
 * The embedded Map contract is deliberately narrower than a backend ObjectSet
 * filter. It contains the resolved object type and only the predicates the
 * local Map renderer can evaluate against already-loaded records.
 */
export type MapEmbeddedObjectFilter = {
  objectTypeId: string;
  objectIds?: readonly string[];
  propertyPresence?: readonly string[];
  predicates?: readonly MapEmbeddedObjectFilterPredicate[];
};

export type MapViewportBounds = {
  contains(coordinate: [number, number]): boolean;
};

export function mapEmbeddedObjectFilterPointKeys(
  layers: MapLayerState[],
  filters?: readonly MapEmbeddedObjectFilter[]
): Set<string> {
  const filtered = new Set<string>();
  if (!filters?.length) return filtered;
  const filtersByType = new Map<string, MapEmbeddedObjectFilter[]>();
  for (const filter of filters) {
    filtersByType.set(filter.objectTypeId, [
      ...(filtersByType.get(filter.objectTypeId) ?? []),
      filter
    ]);
  }
  for (const layer of layers) {
    const layerFilters = filtersByType.get(layer.objectType.id);
    if (!layerFilters) continue;
    const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
    for (const point of layer.points) {
      const record = recordsById.get(point.objectId);
      const candidate = record ?? {
        objectTypeId: point.objectTypeId,
        objectId: point.objectId,
        properties: {}
      };
      if (!layerFilters.every((filter) => mapEmbeddedObjectFilterMatchesRecord(candidate, filter))) {
        filtered.add(mapPointSelectionKey(point));
      }
    }
  }
  return filtered;
}

export function mapEmbeddedObjectFilterMatchesRecord(
  record: Pick<PlatformObjectRecord, "objectTypeId" | "objectId" | "properties">,
  filter: MapEmbeddedObjectFilter
): boolean {
  if (record.objectTypeId !== filter.objectTypeId) return true;
  if (filter.objectIds && !filter.objectIds.includes(record.objectId)) return false;
  if ((filter.propertyPresence ?? []).some((propertyId) => (
    !Object.prototype.hasOwnProperty.call(record.properties, propertyId)
  ))) return false;
  return !(filter.predicates ?? []).some((predicate) => (
    !mapEmbeddedObjectPredicateMatches(record.properties[predicate.propertyId], predicate)
  ));
}

function mapEmbeddedObjectPredicateMatches(
  actual: unknown,
  predicate: MapEmbeddedObjectFilterPredicate
): boolean {
  const expected = predicate.value;
  switch (predicate.operator) {
    case "equals": return Object.is(actual, expected) || String(actual ?? "") === String(expected ?? "");
    case "not_equals": return !mapEmbeddedObjectPredicateMatches(actual, { ...predicate, operator: "equals" });
    case "in": return Array.isArray(expected) && expected.some((candidate) => (
      Object.is(actual, candidate) || String(actual ?? "") === String(candidate ?? "")
    ));
    case "not_in": return !mapEmbeddedObjectPredicateMatches(actual, { ...predicate, operator: "in" });
    case "contains": return typeof actual === "string"
      ? actual.toLocaleLowerCase().includes(String(expected ?? "").toLocaleLowerCase())
      : Array.isArray(actual) && actual.some((candidate) => String(candidate) === String(expected));
    case "starts_with": return typeof actual === "string"
      && actual.toLocaleLowerCase().startsWith(String(expected ?? "").toLocaleLowerCase());
    case "greater_than": return compareMapEmbeddedObjectValues(actual, expected) > 0;
    case "greater_than_or_equal": return compareMapEmbeddedObjectValues(actual, expected) >= 0;
    case "less_than": return compareMapEmbeddedObjectValues(actual, expected) < 0;
    case "less_than_or_equal": return compareMapEmbeddedObjectValues(actual, expected) <= 0;
    case "is_null": return actual === null || actual === undefined || actual === "";
    case "is_not_null": return actual !== null && actual !== undefined && actual !== "";
  }
}

function compareMapEmbeddedObjectValues(left: unknown, right: unknown): number {
  const leftNumber = typeof left === "number" ? left : Number(left);
  const rightNumber = typeof right === "number" ? right : Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
  return String(left ?? "").localeCompare(String(right ?? ""));
}

export function mapSelectedObjectRecords(
  layers: MapLayerState[],
  selections: MapSelection[]
): PlatformObjectRecord[] {
  const records = selections.flatMap((selection) => {
    const record = selection.record ?? layers
      .find((layer) => layer.objectType.id === selection.objectTypeId)
      ?.records.find((candidate) => candidate.objectId === selection.objectId);
    return record ? [record] : [];
  });
  return uniqueMapObjectRecords(records);
}

export function mapVisibleObjectRecords({
  bounds,
  filteredPointKeys,
  layers,
  zoom
}: {
  bounds?: MapViewportBounds;
  filteredPointKeys: ReadonlySet<string>;
  layers: MapLayerState[];
  zoom: number;
}): PlatformObjectRecord[] {
  const records: PlatformObjectRecord[] = [];
  for (const layer of layers) {
    if (
      layer.status !== "ready"
      || !layer.visible
      || layer.style.opacity <= 0
      || !layer.style.displays.some((display) => (
        display.visible
        && (
          !("zoom" in display)
          || !display.zoom
          || (zoom >= display.zoom.min && zoom <= display.zoom.max)
        )
      ))
    ) continue;
    const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
    const excludedIds = new Set(layer.excludedObjectIds);
    for (const point of layer.points) {
      if (
        excludedIds.has(point.objectId)
        || filteredPointKeys.has(mapPointSelectionKey(point))
        || (bounds && !bounds.contains([point.longitude, point.latitude]))
      ) continue;
      const record = recordsById.get(point.objectId);
      if (record) records.push(record);
    }
  }
  return uniqueMapObjectRecords(records);
}

function uniqueMapObjectRecords(records: PlatformObjectRecord[]): PlatformObjectRecord[] {
  const unique = new Map<string, PlatformObjectRecord>();
  for (const record of records) {
    unique.set(`${record.objectTypeId}:${record.objectId}`, record);
  }
  return [...unique.values()];
}

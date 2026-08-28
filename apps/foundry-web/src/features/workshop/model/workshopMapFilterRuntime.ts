import type { MapEmbeddedObjectFilter, MapEmbeddedObjectFilterPredicate } from "../../map/model/embedded/mapEmbeddedOutputs";
import type { WorkshopDraftPayload } from "#shared/workshop";
import type { SavedMapTemplateState } from "../../map/model/templates/mapTemplate";
import type { WorkshopRuntimeObjectSets } from "../workshopTypes";

export function workshopMapEmbeddedObjectFilters({
  fallbackObjectTypeIds = [],
  module,
  runtimeObjectSets,
  runtimeValues,
  template,
  variableId
}: {
  fallbackObjectTypeIds?: readonly string[];
  module: WorkshopDraftPayload;
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Readonly<Record<string, unknown>>;
  template?: SavedMapTemplateState;
  variableId?: string;
}): readonly MapEmbeddedObjectFilter[] | undefined {
  const filterVariableId = cleanText(variableId);
  if (!filterVariableId) return undefined;
  const materialized = runtimeObjectSets[filterVariableId];
  if (materialized) return [{
    objectTypeId: materialized.objectTypeId,
    objectIds: materialized.records.map((record) => record.id)
  }];
  const variable = module.variables.find((candidate) => candidate.id === filterVariableId);
  if (!variable || variable.type.kind !== "object_set_filter") return undefined;
  const objectTypeIds = variable.type.objectTypeIds.length
    ? variable.type.objectTypeIds
    : template?.layers.map((layer) => layer.objectTypeId) ?? fallbackObjectTypeIds;
  const runtimeFilter = runtimeObjectFilter(runtimeValues[filterVariableId]);
  const definitionFilters = variable.definition.kind === "object_set_filter"
    ? variable.definition.filters ?? []
    : [];
  const predicates = [
    ...definitionFilters.flatMap((filter) => {
      const value = filter.valueVariableId
        ? runtimeValues[filter.valueVariableId]
        : filter.value;
      return value === undefined && !["is_null", "is_not_null"].includes(filter.operator)
        ? []
        : [{ propertyId: filter.propertyId, operator: filter.operator, ...(value === undefined ? {} : { value }) }];
    }),
    ...runtimeFilter.predicates
  ];
  const propertyPresence = [...new Set(runtimeFilter.propertyPresence)];
  if (!objectTypeIds.length || (!propertyPresence.length && !predicates.length)) return undefined;
  return [...new Set(objectTypeIds)].map((objectTypeId) => ({
    objectTypeId,
    ...(propertyPresence.length ? { propertyPresence } : {}),
    ...(predicates.length ? { predicates } : {})
  }));
}

function runtimeObjectFilter(value: unknown): {
  propertyPresence: string[];
  predicates: MapEmbeddedObjectFilterPredicate[];
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { propertyPresence: [], predicates: [] };
  }
  const candidate = value as {
    kind?: unknown;
    propertyIds?: unknown;
    predicates?: unknown;
    filters?: unknown;
  };
  const propertyPresence = candidate.kind === "property_presence" && Array.isArray(candidate.propertyIds)
    ? candidate.propertyIds.flatMap((propertyId) => {
        const parsed = cleanText(propertyId);
        return parsed ? [parsed] : [];
      })
    : [];
  const predicateValues = Array.isArray(candidate.predicates)
    ? candidate.predicates
    : Array.isArray(candidate.filters)
      ? candidate.filters
      : [];
  const predicates = predicateValues.flatMap((entry): MapEmbeddedObjectFilterPredicate[] => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const predicate = entry as Partial<MapEmbeddedObjectFilterPredicate>;
    const propertyId = cleanText(predicate.propertyId);
    const operator = predicate.operator;
    if (!propertyId || typeof operator !== "string" || !isMapEmbeddedFilterOperator(operator)) return [];
    return [{
      propertyId,
      operator,
      ...(predicate.value === undefined ? {} : { value: predicate.value })
    }];
  });
  return { propertyPresence, predicates };
}

function isMapEmbeddedFilterOperator(value: string): value is MapEmbeddedObjectFilterPredicate["operator"] {
  return [
    "equals", "not_equals", "in", "not_in", "contains", "starts_with",
    "greater_than", "greater_than_or_equal", "less_than", "less_than_or_equal",
    "is_null", "is_not_null"
  ].includes(value);
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

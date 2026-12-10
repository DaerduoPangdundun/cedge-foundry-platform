import { isPlatformObjectFilterExpression, type PlatformObjectFilterExpression } from "#shared/objects";
import type { WorkshopOntologyObjectSetVariableDefinition } from "#shared/workshop";

/** Compile live-source predicates before paging; never filter a partial result page. */
export function workshopLiveFilter(definition: WorkshopOntologyObjectSetVariableDefinition, values: Record<string, unknown>): PlatformObjectFilterExpression | undefined {
  if (definition.baseVariableId || definition.filterVariableIds?.length || definition.searchAround?.length)
    throw new Error("Live derived ObjectSets require a governed source query.");
  const clauses = (definition.filters ?? []).map(filter => {
    const operator = ({ greater_than: "gt", greater_than_or_equal: "gte", less_than: "lt", less_than_or_equal: "lte",
      is_null: "not_has_property", is_not_null: "has_property", not_in: "in" } as Record<string, string>)[filter.operator] ?? filter.operator;
    const value = filter.valueVariableId ? values[filter.valueVariableId] : filter.value;
    const term = { kind: "property", propertyId: filter.propertyId, operator,
      ...(["has_property", "not_has_property"].includes(operator) ? {} : { value }) };
    if (!isPlatformObjectFilterExpression(term)) throw new Error(`Invalid or missing live filter value for ${filter.propertyId}.`);
    return filter.operator === "not_in" ? { kind: "not" as const, clause: term } : term;
  });
  if (!clauses.length) return undefined;
  const result: PlatformObjectFilterExpression = clauses.length === 1 ? clauses[0]! : { kind: "group", operator: "and", clauses };
  if (!isPlatformObjectFilterExpression(result)) throw new Error("Invalid live ObjectSet filter expression.");
  return result;
}

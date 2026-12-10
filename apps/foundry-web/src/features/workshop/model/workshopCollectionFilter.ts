import type { WorkshopRuntimeObject } from "../workshopTypes";

export function filterWorkshopCollection(records: WorkshopRuntimeObject[], value: unknown): WorkshopRuntimeObject[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return records;
  const filter = value as { kind?: string; propertyIds?: string[]; predicates?: Array<{ propertyId: string; operator: string; value: unknown }> };
  if (filter.kind === "property_presence" && Array.isArray(filter.propertyIds)) {
    return records.filter(record => filter.propertyIds!.every(id => record.properties[id] !== undefined && record.properties[id] !== ""));
  }
  if (!Array.isArray(filter.predicates) || !filter.predicates.length) return records;
  return records.filter(record => filter.predicates!.every(predicate => predicate.operator === "equals"
    && String(record.properties[predicate.propertyId] ?? "") === String(predicate.value ?? "")));
}

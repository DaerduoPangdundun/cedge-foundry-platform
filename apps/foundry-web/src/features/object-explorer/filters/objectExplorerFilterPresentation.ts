import type { PlatformObjectPropertyFilterOperator } from "#shared/objects";
import { ontologyPropertyTypeIsNumeric, ontologyPropertyTypeIsTemporal } from "#shared/ontology";
import type { Locale } from "../../../i18n";
import type { ObjectType, OntologyProperty } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import { objectExplorerPropertyLabel, type ObjectExplorerFilterTerm, type ObjectExplorerRelationOption } from "../domain/objectExplorerFilterModel";

export type RelationshipMode = "has" | "not_has" | "linked_property" | "linked_object";

export function propertyFilter(
  property: OntologyProperty,
  value: string | number | boolean | null,
  operator: PlatformObjectPropertyFilterOperator,
  locale: Locale
): ObjectExplorerFilterTerm | null {
  if (value === null) return null;
  return {
    id: filterId(),
    kind: "property",
    label: objectExplorerPropertyLabel(property, locale),
    propertyId: property.id,
    propertyType: property.type,
    operator,
    value
  };
}
export function relationFilter(
  relation: ObjectExplorerRelationOption,
  mode: RelationshipMode,
  property: OntologyProperty | undefined,
  value: string | number | boolean | null,
  objectIds: string[],
  objectLabels: string[],
  operator: PlatformObjectPropertyFilterOperator,
  locale: Locale
): ObjectExplorerFilterTerm | null {
  const base = {
    id: filterId(),
    label: relation.label,
    linkTypeId: relation.linkTypeId,
    direction: relation.direction,
    linkedObjectTypeId: relation.linkedObjectTypeId
  };
  if (mode === "has" || mode === "not_has") {
    return { ...base, kind: "link", operator: mode };
  }
  if (mode === "linked_object") {
    return objectIds.length ? { ...base, kind: "linked_object", objectIds, objectLabels } : null;
  }
  if (!property || value === null) return null;
  return {
    ...base,
    kind: "linked_property",
    propertyId: property.id,
    propertyLabel: objectExplorerPropertyLabel(property, locale),
    propertyType: property.type,
    operator,
    value
  };
}

export function sortedProperties(properties: OntologyProperty[], locale: Locale): OntologyProperty[] {
  return [...properties].sort((left, right) =>
    objectExplorerPropertyLabel(left, locale).localeCompare(objectExplorerPropertyLabel(right, locale))
  );
}

export function defaultPropertyValue(property: OntologyProperty): string {
  return property.type === "boolean" ? "true" : property.enumValues?.[0] ?? "";
}

export function localizedDescription(property: OntologyProperty, fallback: string): string {
  if (!property.description) return fallback;
  return typeof property.description === "string" ? property.description : property.description.default;
}

export function localizedObjectTypeLabel(objectType: ObjectType, locale: Locale): string {
  return typeof objectType.label === "string"
    ? objectType.label
    : objectType.label.translations?.[locale] ?? objectType.label.default;
}

export function filterId(): string {
  return globalThis.crypto.randomUUID();
}

export function operatorLabel(copy: ObjectExplorerCopy, operator: PlatformObjectPropertyFilterOperator): string {
  if (operator === "not_equals") return copy.isNot;
  if (operator === "contains") return copy.contains;
  if (operator === "starts_with") return copy.startsWith;
  if (operator === "in") return copy.oneOf;
  return copy.equals;
}

export function propertyIcon(type: string): "numerical" | "calendar" | "switch" | "tag" | "text-highlight" {
  if (ontologyPropertyTypeIsNumeric(type)) return "numerical";
  if (ontologyPropertyTypeIsTemporal(type)) return "calendar";
  if (type === "boolean") return "switch";
  if (type === "enum") return "tag";
  return "text-highlight";
}

export function ontologyValueTypeVersionGreaterThan(next: string, previous: string): boolean {
  const nextParts = semanticVersionParts(next);
  const previousParts = semanticVersionParts(previous);
  if (nextParts && previousParts) {
    for (let index = 0; index < Math.max(nextParts.length, previousParts.length); index += 1) {
      const nextPart = nextParts[index] ?? 0;
      const previousPart = previousParts[index] ?? 0;
      if (nextPart > previousPart) return true;
      if (nextPart < previousPart) return false;
    }
    return false;
  }
  if (!previous) return Boolean(next);
  return Boolean(next && next !== previous);
}

export function canonicalOntologyValueTypeConstraints(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
}

export function previewOntologyValueTypeConsumers(values: string[], limit = 5): string {
  const visible = values.slice(0, limit);
  const remaining = values.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")}, +${remaining} more` : visible.join(", ");
}

export function ontologyValueTypeConsumerReferences(
  definitions: OntologyValueTypeConsumerDefinitions,
  valueTypeId: string,
  previous: OntologyValueTypeDefinition,
  next: OntologyValueTypeDefinition,
): string[] {
  return [...new Set([
    ...previous.usedByProperties,
    ...next.usedByProperties,
    ...definitions.objectTypes.flatMap((objectType) => objectType.properties
      .filter((property) => property.valueTypeId === valueTypeId)
      .map((property) => `${objectType.id}.${property.id}`)),
    ...definitions.sharedProperties
      .filter((property) => property.valueTypeId === valueTypeId)
      .map((property) => property.id),
    ...definitions.interfaces.flatMap((item) => (item.propertyRequirements ?? [])
      .filter((requirement) => requirement.valueTypeId === valueTypeId)
      .map((requirement) => `${item.id}.${requirement.propertyId}`)),
  ])];
}

function semanticVersionParts(value: string): number[] | null {
  const normalized = value.trim().replace(/^v/i, "");
  if (!normalized) return null;
  const core = normalized.split(/[+-]/)[0] ?? "";
  const parts = core.split(".");
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return null;
  return parts.map((part) => Number.parseInt(part, 10));
}
import type {
  OntologyInterfaceDefinition,
  OntologyObjectTypeDefinition,
  OntologySharedPropertyDefinition,
  OntologyValueTypeDefinition,
} from "#shared/ontology";

interface OntologyValueTypeConsumerDefinitions {
  objectTypes: OntologyObjectTypeDefinition[];
  sharedProperties: OntologySharedPropertyDefinition[];
  interfaces: OntologyInterfaceDefinition[];
}

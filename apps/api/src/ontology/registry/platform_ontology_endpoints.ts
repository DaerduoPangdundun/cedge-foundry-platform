import type {
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyQueryPattern
} from "#shared/ontology";

type OntologyEndpointObjectType = OntologyObjectTypeDefinition & {
  name?: unknown;
  title?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((item) => item.trim()).map((item) => item.trim())));
}

function endpointKey(value: string | undefined): string | undefined {
  const text = stringValue(value);
  return text ? text.toLowerCase() : undefined;
}

function endpointTextValues(value: unknown): string[] {
  const text = stringValue(value);
  if (text) return [text];
  if (!isRecord(value)) return [];
  const translations = isRecord(value.translations) ? value.translations : {};
  return uniqueStrings([
    stringValue(value.default) ?? "",
    stringValue(value["en-US"]) ?? "",
    stringValue(value["zh-CN"]) ?? "",
    ...Object.values(translations).map((item) => stringValue(item) ?? "")
  ]);
}

export function ontologyObjectTypeEndpointCandidates(objectType: OntologyObjectTypeDefinition): string[] {
  const endpointObject = objectType as OntologyEndpointObjectType;
  return uniqueStrings([
    objectType.id,
    ...endpointTextValues(endpointObject.name),
    ...endpointTextValues(endpointObject.title),
    ...endpointTextValues(objectType.label)
  ]);
}

export function ontologyObjectTypeMatchesEndpoint(
  objectType: OntologyObjectTypeDefinition,
  endpoint: string | undefined
): boolean {
  const normalizedEndpoint = endpointKey(endpoint);
  if (!normalizedEndpoint) return false;
  return ontologyObjectTypeEndpointCandidates(objectType).some((candidate) => endpointKey(candidate) === normalizedEndpoint);
}

export function resolveOntologyObjectTypeEndpoint(
  objectTypes: OntologyObjectTypeDefinition[],
  endpoint: string | undefined
): OntologyObjectTypeDefinition | undefined {
  return objectTypes.find((objectType) => ontologyObjectTypeMatchesEndpoint(objectType, endpoint));
}

export function resolveOntologyObjectTypeEndpointId(
  objectTypes: OntologyObjectTypeDefinition[],
  endpoint: string | undefined
): string | undefined {
  return resolveOntologyObjectTypeEndpoint(objectTypes, endpoint)?.id ?? stringValue(endpoint);
}

export function ontologyLinkReferencesObjectType(
  objectType: OntologyObjectTypeDefinition,
  link: OntologyLinkDefinition
): boolean {
  return ontologyObjectTypeMatchesEndpoint(objectType, link.from) || ontologyObjectTypeMatchesEndpoint(objectType, link.to);
}

export function ontologyQueryPatternReferencesObjectType(
  objectType: OntologyObjectTypeDefinition,
  pattern: OntologyQueryPattern,
  relatedLinkIds: Set<string> = new Set()
): boolean {
  return pattern.startTypes.some((startType) => ontologyObjectTypeMatchesEndpoint(objectType, startType))
    || pattern.traverses.some((linkId) => relatedLinkIds.has(linkId));
}

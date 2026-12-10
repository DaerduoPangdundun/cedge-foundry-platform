import {
  ontologyDefinitionScope,
  ontologySourceMappingMatchesTargetBinding,
  resolveOntologyLinkObjectType,
  type OntologyLinkDefinition,
  type OntologyObjectTypeDefinition,
  type OntologyQueryPattern,
  type OntologySourceMappingDefinition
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

export function resolveOntologyLinkEndpoint(
  objectTypes: OntologyObjectTypeDefinition[],
  link: OntologyLinkDefinition,
  endpoint: string
): OntologyObjectTypeDefinition | undefined {
  const matchingIds = objectTypes.filter((objectType) => endpointKey(objectType.id) === endpointKey(endpoint));
  const matches = matchingIds.length ? matchingIds : objectTypes.filter((objectType) => ontologyObjectTypeMatchesEndpoint(objectType, endpoint));
  const id = matches[0]?.id;
  if (!id || matches.some((objectType) => objectType.id !== id)) return undefined;
  return resolveOntologyLinkObjectType(matches, link, id);
}

export function resolveOntologySourceMappingTarget(
  objectTypes: readonly OntologyObjectTypeDefinition[],
  mapping: OntologySourceMappingDefinition
): OntologyObjectTypeDefinition | undefined {
  if (mapping.promotion?.targetObjectTypeBinding !== undefined) {
    const targets = objectTypes.filter((objectType) => objectType.id === mapping.targetObjectTypeId
      && ontologySourceMappingMatchesTargetBinding(mapping, objectType));
    return targets.length === 1 ? targets[0] : undefined;
  }
  const reference = endpointKey(mapping.targetObjectTypeId);
  if (!reference) return undefined;
  const { projectId } = ontologyDefinitionScope(mapping);
  const inScope = objectTypes.filter((objectType) => {
    const owner = ontologyDefinitionScope(objectType).projectId;
    return !projectId || !owner || owner === projectId;
  });
  const directMatches = inScope.filter((objectType) => endpointKey(objectType.id) === reference);
  const matches = directMatches.length ? directMatches
    : inScope.filter((objectType) => ontologyObjectTypeMatchesEndpoint(objectType, reference));
  const attached = matches.filter((objectType) => objectType.dataSources.includes(mapping.dataSourceId));
  const candidates = attached.length ? attached : matches;
  const owned = projectId ? candidates.filter((objectType) => ontologyDefinitionScope(objectType).projectId === projectId) : [];
  const targets = owned.length ? owned : candidates;
  return targets.length === 1 ? targets[0] : undefined;
}

export function ontologySourceMappingTargetResolver(objectTypes: OntologyObjectTypeDefinition[]) {
  const candidates = new Map<string, OntologyObjectTypeDefinition[]>();
  for (const definition of objectTypes) {
    const references = new Set(ontologyObjectTypeEndpointCandidates(definition).map(endpointKey));
    for (const reference of references) {
      if (!reference) continue;
      const matches = candidates.get(reference);
      if (matches) matches.push(definition);
      else candidates.set(reference, [definition]);
    }
  }
  return (mapping: OntologySourceMappingDefinition): OntologyObjectTypeDefinition | undefined => {
    const reference = endpointKey(mapping.targetObjectTypeId);
    return reference ? resolveOntologySourceMappingTarget(candidates.get(reference) ?? [], mapping) : undefined;
  };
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

import { ontologyResourceBinding, ontologyScopedResourceKey, type OntologyProjectScope } from "#shared/ontology";
import { projectBindingFromUnknown } from "./project-binding-model";
import type { ObjectType, OntologyProperty } from "./types";

function definitionProjectId(definition: OntologyProjectScope): string | undefined {
  return definition.projectId?.trim() || definition.projectBinding?.projectId?.trim();
}

export function ontologyDefinitionCandidates<T extends OntologyProjectScope>(definitions: readonly T[], scope: OntologyProjectScope): T[] {
  const projectId = definitionProjectId(scope);
  const requested = ontologyResourceBinding(scope);
  const matches = definitions.filter(definition => {
    const owner = definitionProjectId(definition);
    const binding = ontologyResourceBinding(definition);
    return (!projectId || !owner || owner === projectId)
      && (!requested.resourceId || binding.resourceId === requested.resourceId)
      && (!requested.resourceType || binding.resourceType === requested.resourceType);
  });
  const unbound = requested.resourceId || requested.resourceType ? []
    : matches.filter(definition => !ontologyResourceBinding(definition).resourceId);
  const candidates = unbound.length ? unbound : matches;
  const projectDefinitions = projectId ? candidates.filter(definition => definitionProjectId(definition) === projectId) : [];
  return projectDefinitions.length ? projectDefinitions : candidates;
}

export function ontologyCatalogObjectDefinitions(objectTypes: readonly ObjectType[], projectId?: string): ObjectType[] {
  const definitions = new Map<string, ObjectType>();
  for (const objectType of objectTypes) {
    const owner = definitionProjectId(objectType);
    if (projectId && owner && owner !== projectId) continue;
    const bound = ontologyResourceBinding(objectType).resourceId;
    const key = bound ? ontologyScopedResourceKey(objectType) : `unbound:${objectType.id}`;
    const existing = definitions.get(key);
    if (!existing || (!bound && projectId && owner === projectId && definitionProjectId(existing) !== projectId)) {
      definitions.set(key, objectType);
    }
  }
  return [...definitions.values()];
}

export function ontologyPropertyLocator(objectType: ObjectType, property: OntologyProperty) {
  const projectBinding = projectBindingFromUnknown(objectType);
  return {
    id: `${objectType.id}.${property.id}`,
    payload: { objectTypeId: objectType.id, property, ...(projectBinding ? { projectBinding } : {}) }
  };
}

export function ontologyPropertyDefinitionCandidates(objectTypes: readonly ObjectType[], id: string, scope: OntologyProjectScope) {
  const definitions = objectTypes.flatMap(objectType => objectType.properties
    .filter(property => `${objectType.id}.${property.id}` === id)
    .map(property => ({ objectType, property, ...projectBindingFromUnknown(objectType) })));
  return ontologyDefinitionCandidates(definitions, scope);
}

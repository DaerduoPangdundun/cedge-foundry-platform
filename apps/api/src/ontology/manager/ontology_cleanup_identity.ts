import {
  ontologyObjectTypeMatchesResourceBinding, ontologyScopedResourceKey,
  type OntologyObjectTypeDefinition, type OntologyObjectTypeReference, type OntologyResourceBinding, type OntologySourceMappingDefinition
} from "#shared/ontology";
import { resolveOntologySourceMappingTarget } from "../registry/platform_ontology_endpoints.js";

export function cleanupObjectTypeIndex(objectTypes: readonly OntologyObjectTypeDefinition[]) {
  const byId = new Map<string, OntologyObjectTypeDefinition[]>();
  const byKey = new Map<string, OntologyObjectTypeDefinition>();
  for (const objectType of objectTypes) {
    const key = ontologyScopedResourceKey(objectType);
    if (byKey.has(key)) continue;
    byKey.set(key, objectType);
    const matches = byId.get(objectType.id);
    if (matches) matches.push(objectType);
    else byId.set(objectType.id, [objectType]);
  }
  return { byId, byKey };
}

export type CleanupObjectTypeIndex = ReturnType<typeof cleanupObjectTypeIndex>;

export function cleanupUsageTargets(
  definitions: CleanupObjectTypeIndex,
  projectId: string,
  id: string,
  binding?: OntologyResourceBinding
): readonly OntologyObjectTypeDefinition[] {
  const candidates = definitions.byId.get(id) ?? [];
  return binding ? candidates.filter(candidate => ontologyObjectTypeMatchesResourceBinding(candidate, binding, projectId)) : candidates;
}

export function cleanupMappingTarget(definitions: CleanupObjectTypeIndex, mapping: OntologySourceMappingDefinition): OntologyObjectTypeReference | undefined {
  const candidates = definitions.byId.get(mapping.targetObjectTypeId ?? "") ?? [];
  return resolveOntologySourceMappingTarget(candidates, mapping);
}

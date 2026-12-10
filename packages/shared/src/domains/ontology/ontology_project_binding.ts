import { parseOntologyProjectDatasetDataSourceId } from "./ontology_storage_contracts.js";

export interface OntologyProjectBinding {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  source?: string;
}

export interface OntologyProjectScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: OntologyProjectBinding;
}

export type OntologyResourceBinding = Pick<OntologyProjectScope, "resourceId" | "resourceType">;
export type OntologyDefinitionScope = Pick<OntologyProjectScope, "projectId" | "resourceId" | "resourceType">;

export type OntologyObjectTypeReference = OntologyDefinitionScope & { id: string };

export function ontologyObjectTypeReference(objectType: OntologyProjectScope & { id: string }): OntologyObjectTypeReference {
  return { id: objectType.id.trim(), ...ontologyDefinitionScope(objectType) };
}

export function ontologyDefinitionScope(definition: OntologyProjectScope): OntologyDefinitionScope {
  const projectId = definition.projectId?.trim() || definition.projectBinding?.projectId?.trim();
  return { ...(projectId ? { projectId } : {}), ...ontologyResourceBinding(definition) };
}

export function ontologyResourceBinding({ resourceId, resourceType, projectBinding }: OntologyProjectScope): OntologyResourceBinding {
  const id = resourceId?.trim() || projectBinding?.resourceId?.trim();
  const type = resourceType?.trim() || projectBinding?.resourceType?.trim();
  return { ...(id ? { resourceId: id } : {}), ...(type ? { resourceType: type } : {}) };
}

type BoundOntologyObjectType = OntologyProjectScope & { id: string; dataSources: readonly string[] };

export function ontologyObjectTypeMatchesResourceBinding(
  type: BoundOntologyObjectType,
  requested: OntologyResourceBinding,
  projectId: string | undefined
): boolean {
  const binding = ontologyResourceBinding(type);
  if (requested.resourceType && binding.resourceType && binding.resourceType !== requested.resourceType) return false;
  if (!requested.resourceId) return !requested.resourceType || binding.resourceType === requested.resourceType;
  if (binding.resourceId) return binding.resourceId === requested.resourceId;
  // Older definitions recorded the resource only in their Dataset identifier.
  return type.dataSources.some(source => {
    const dataset = parseOntologyProjectDatasetDataSourceId(source);
    return dataset?.projectId === projectId && dataset?.resourceId === requested.resourceId;
  });
}

export function resolveOntologyLinkObjectType<T extends BoundOntologyObjectType>(
  objectTypes: readonly T[],
  link: OntologyProjectScope,
  typeId: string | undefined,
  projectId?: string
): T | undefined {
  const matches = objectTypes.filter(type => type.id === typeId);
  if (matches.length <= 1) return matches[0];
  const linkProject = link.projectBinding?.projectId || link.projectId || projectId;
  const candidates = matches.filter(type => {
    const owner = type.projectBinding?.projectId || type.projectId;
    return !linkProject || !owner || owner === linkProject;
  });
  if (candidates.length <= 1) return candidates[0];
  const binding = ontologyResourceBinding(link);
  const scoped = binding.resourceId
    ? candidates.filter(type => ontologyObjectTypeMatchesResourceBinding(type, binding, linkProject))
    : candidates.filter(type => (type.projectBinding?.projectId || type.projectId || undefined) === linkProject);
  return scoped.length === 1 ? scoped[0] : undefined;
}

export function ontologyLinkTypeCandidates<T extends OntologyProjectScope & { id: string }>(
  links: readonly T[], linkTypeId: string, scope: OntologyProjectScope
): T[] {
  const projectId = scope.projectId || scope.projectBinding?.projectId;
  const binding = ontologyResourceBinding(scope);
  const matches = links.filter(link => {
    if (link.id !== linkTypeId) return false;
    const owner = link.projectId || link.projectBinding?.projectId;
    if (projectId && owner && owner !== projectId) return false;
    const linkBinding = ontologyResourceBinding(link);
    return (!binding.resourceId || linkBinding.resourceId === binding.resourceId)
      && (!binding.resourceType || linkBinding.resourceType === binding.resourceType);
  });
  const unbound = binding.resourceId || binding.resourceType ? [] : matches.filter(link => !ontologyResourceBinding(link).resourceId);
  const candidates = unbound.length ? unbound : matches;
  const owned = projectId ? candidates.filter(link => (link.projectId || link.projectBinding?.projectId) === projectId) : [];
  return owned.length ? owned : candidates;
}

export function ontologyScopedResourceKey(resource: OntologyProjectScope & { kind?: string; id?: string }): string {
  const { projectId, resourceId, resourceType } = ontologyDefinitionScope(resource);
  return JSON.stringify([resource.kind, resource.id, projectId, resourceId, resourceType]);
}

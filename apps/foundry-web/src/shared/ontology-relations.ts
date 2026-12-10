import { ontologyScopedResourceKey, resolveOntologyLinkObjectType } from "#shared/ontology";
import { localizedText } from "./localized-text";
import { actionName, actionRequiredContext } from "./action-type-model";
import type { ActionType, DataSource, LinkType, ObjectType, ProjectResourceBinding } from "./types";
import { matchesQuery } from "./utils";

export function objectSampleCount(objectType: ObjectType): number {
  return objectType.sampleCount ?? objectType.sampleIds?.length ?? 0;
}

export function objectRecordCount(objectType: ObjectType): number | undefined {
  if (objectType.objectCountStatus !== "ready") return undefined;
  return Number.isFinite(objectType.objectCount) ? Math.max(0, Math.floor(objectType.objectCount as number)) : undefined;
}

export function objectRecordCountStatus(objectType: ObjectType): "ready" | "indexing" | "stale" | "unavailable" {
  return objectType.objectCountStatus ?? "unavailable";
}

export function actionOntologyObjectTypes(action: ActionType): string[] {
  const values = [
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? []),
    ...(action.effects ?? []).map((effect) => effect.target)
  ];
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())))];
}

export function objectTypeMatchesEndpoint(objectType: ObjectType, value: string | undefined): boolean {
  return collectionHasExact([value].filter((item): item is string => Boolean(item)), objectType.id, objectTypeName(objectType));
}

export function isRelatedLink(objectType: ObjectType, link: LinkType, projectId?: string | null): boolean {
  if (projectId) {
    const objectProject = projectResourceScope(objectType).projectId;
    const linkProject = projectResourceScope(link).projectId;
    if ((objectProject && objectProject !== projectId) || (linkProject && linkProject !== projectId)) return false;
  } else if (!resourceVisibleForObjectScope(objectType, link)) {
    return false;
  }
  return objectTypeMatchesEndpoint(objectType, link.from) || objectTypeMatchesEndpoint(objectType, link.to);
}

export function relatedOntologyLinks(
  objectType: ObjectType,
  objectTypes: readonly ObjectType[],
  links: readonly LinkType[],
  projectId?: string | null
): LinkType[] {
  const currentTypeKey = ontologyScopedResourceKey(objectType);
  const endpointDefinitions = objectTypes.filter((type) => type.id === objectType.id);
  if (!endpointDefinitions.some((type) => ontologyScopedResourceKey(type) === currentTypeKey)) endpointDefinitions.push(objectType);
  return links.filter((link) => {
    if (!isRelatedLink(objectType, link, projectId)) return false;
    if (endpointDefinitions.length < 2 || (link.from !== objectType.id && link.to !== objectType.id)) return true;
    const endpoint = resolveOntologyLinkObjectType(endpointDefinitions, link, objectType.id, projectId ?? undefined);
    return endpoint && ontologyScopedResourceKey(endpoint) === currentTypeKey;
  });
}

export function isRelatedAction(objectType: ObjectType, action: ActionType): boolean {
  if (!projectVisibleForObjectScope(objectType, action)) return false;
  const ontologyObjectTypes = actionOntologyObjectTypes(action);
  if (ontologyObjectTypes.length) {
    return collectionHasExact(ontologyObjectTypes, objectType.id, objectTypeName(objectType));
  }
  const requiredContext = actionRequiredContext(action);
  return collectionIncludes(requiredContext, objectType.id, objectTypeName(objectType))
    || matchesQuery(objectType.id, action.id, actionName(action), action.description, requiredContext)
    || matchesQuery(objectTypeName(objectType), action.id, actionName(action), action.description, requiredContext);
}

export function isRelatedSource(objectType: ObjectType, source: DataSource): boolean {
  if (!resourceVisibleForObjectScope(objectType, source)) return false;
  return collectionIncludes(source.coverage ?? source.evidence ?? [], objectType.id, objectTypeName(objectType))
    || collectionIncludes(objectType.dataSources, source.id, sourceName(source));
}

export function resourceVisibleForObjectScope(objectType: ObjectType, resource: ScopedProjectResource): boolean {
  const objectScope = projectResourceScope(objectType);
  const resourceScope = projectResourceScope(resource);
  if (!hasProjectResourceScope(objectScope)) return !hasProjectResourceScope(resourceScope);
  if (!hasProjectResourceScope(resourceScope)) return true;
  if (objectScope.projectId && resourceScope.projectId !== objectScope.projectId) return false;
  if (objectScope.resourceId && resourceScope.resourceId && resourceScope.resourceId !== objectScope.resourceId) return false;
  if (objectScope.resourceType && resourceScope.resourceType && resourceScope.resourceType !== objectScope.resourceType) return false;
  return true;
}

export function projectVisibleForObjectScope(objectType: ObjectType, resource: ScopedProjectResource): boolean {
  const objectScope = projectResourceScope(objectType);
  const resourceScope = projectResourceScope(resource);
  if (!hasProjectResourceScope(objectScope)) return !hasProjectResourceScope(resourceScope);
  if (!hasProjectResourceScope(resourceScope)) return true;
  if (objectScope.projectId || resourceScope.projectId) {
    return Boolean(objectScope.projectId && resourceScope.projectId && objectScope.projectId === resourceScope.projectId);
  }
  if (objectScope.resourceId && resourceScope.resourceId && resourceScope.resourceId !== objectScope.resourceId) return false;
  if (objectScope.resourceType && resourceScope.resourceType && resourceScope.resourceType !== objectScope.resourceType) return false;
  return true;
}

type ScopedProjectResource = {
  projectBinding?: ProjectResourceBinding;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
};

function projectResourceScope(resource: ScopedProjectResource): Partial<ProjectResourceBinding> {
  const binding = resource.projectBinding;
  return {
    projectId: resource.projectId ?? binding?.projectId,
    resourceId: resource.resourceId ?? binding?.resourceId,
    resourceType: resource.resourceType ?? binding?.resourceType
  };
}

function hasProjectResourceScope(scope: Partial<ProjectResourceBinding>): boolean {
  return Boolean(scope.projectId || scope.resourceId || scope.resourceType);
}

function objectTypeName(objectType: ObjectType): string {
  return objectType.name ?? localizedText(objectType.label, "en-US") ?? objectType.id;
}

function sourceName(source: DataSource): string {
  return source.name ?? localizedText(source.label, "en-US") ?? source.id;
}

function collectionIncludes(values: string[] | undefined, ...needles: Array<string | undefined>): boolean {
  const normalizedNeedles = needles
    .filter((needle): needle is string => Boolean(needle))
    .map((needle) => needle.toLowerCase());
  return (values ?? []).some((value) => {
    const normalizedValue = value.toLowerCase();
    return normalizedNeedles.some((needle) => normalizedValue.includes(needle) || needle.includes(normalizedValue));
  });
}

function collectionHasExact(values: string[] | undefined, ...needles: Array<string | undefined>): boolean {
  const normalizedNeedles = new Set(needles
    .filter((needle): needle is string => Boolean(needle))
    .map((needle) => needle.toLowerCase()));
  return (values ?? []).some((value) => normalizedNeedles.has(value.toLowerCase()));
}

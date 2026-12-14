import type {
  OntologyConfigurationRouteResponse,
  OntologyCodeRepositoriesRouteResponse,
  OntologyDataSourceDefinition,
  OntologyGroupDefinition,
  OntologyGroupsRouteResponse,
  OntologyInterfaceDefinition,
  OntologyInterfacesRouteResponse,
  OntologyLinksRouteResponse,
  OntologyObjectIndexState,
  OntologyObjectTypeDefinition,
  OntologyObjectTypeRouteResponse,
  OntologyObjectTypesRouteResponse,
  OntologyProjectScope,
  OntologyRegistryResponse,
  OntologySharedPropertyDefinition,
  OntologySharedPropertiesRouteResponse,
  OntologyStorageKernelMetadata,
  OntologyValueTypeDefinition,
  OntologyValueTypesRouteResponse,
  OntologyValidationRouteResponse
} from "#shared/ontology";
import {
  platformDatasetKernelReadModelFromOntologyProjectionResources,
  platformDatasetKernelOntologyStorageMetadata as ontologyStorageMetadata,
  platformDatasetKernelOntologyWithActiveView
} from "#shared/platform-dataset-kernel";
import { parseOntologyProjectDatasetDataSourceId } from "./platform_ontology_dataset_sources.js";
import { visibleOntologyEndpointResolver } from "./platform_ontology_endpoints.js";
import { withDerivedOntologyResources } from "./ontology_resource_derivation.js";

interface OntologyRegistryProjectScope {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  spaceId?: string;
}

interface OntologyRouteModelKernelOptions {
  activeView?: OntologyStorageKernelMetadata["activeView"];
}

export function withOntologyRegistryObjectIndexState(
  ontology: OntologyRegistryResponse,
  objectIndex: OntologyObjectIndexState,
  objectTypeCounts?: Readonly<Record<string, number>>
): OntologyRegistryResponse {
  return {
    ...ontology,
    objectIndex,
    objectTypes: ontology.objectTypes.map((objectType) => {
      if (objectIndex.status === "ready" && objectTypeCounts && Object.hasOwn(objectTypeCounts, objectType.id)) {
        return {
          ...objectType,
          objectCount: objectTypeCounts[objectType.id],
          objectCountStatus: "ready" as const
        };
      }
      const { objectCount: _objectCount, ...definition } = objectType;
      return { ...definition, objectCountStatus: objectIndex.status === "ready" ? "unavailable" as const : objectIndex.status };
    })
  };
}

export function buildOntologyConfigurationRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyConfigurationRouteResponse {
  return {
    ok: ontology.configuration.validation.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    configuration: ontology.configuration,
    governance: ontology.governance,
    gaps: ontology.gaps,
    nextActions: ontology.nextActions
  };
}

export function buildOntologyValidationRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyValidationRouteResponse {
  return {
    ok: ontology.configuration.validation.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    validation: ontology.configuration.validation,
    configured: ontology.configuration.configured,
    mode: ontology.configuration.mode,
    files: ontology.configuration.files
  };
}

export function ontologyValidationStatus(
  ontology: OntologyRegistryResponse
): 200 | 409 {
  return ontology.configuration.validation.ok ? 200 : 409;
}

export function buildOntologyObjectTypesRouteResponse(
  ontology: OntologyRegistryResponse,
  options: OntologyRouteModelKernelOptions = {}
): OntologyObjectTypesRouteResponse {
  const kernel = ontologyProjectionKernelForResources(ontology, ontology.objectTypes);
  const response: OntologyObjectTypesRouteResponse = {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    objectTypes: ontology.objectTypes,
    ...(kernel ? { kernel } : {}),
    storage: ontologyStorageMetadata({
      source: "ontology_object_types_projection",
      generatedAt: ontology.generatedAt
    })
  };
  return platformDatasetKernelOntologyWithActiveView(response, options.activeView);
}

export function scopeOntologyRegistryForProject(
  ontology: OntologyRegistryResponse,
  projectId?: string | null,
  filters: { resourceId?: string | null; resourceType?: string | null; spaceId?: string } = {},
  options: OntologyRouteModelKernelOptions = {}
): OntologyRegistryResponse {
  const normalizedProjectId = typeof projectId === "string" ? projectId.trim() : "";
  if (!normalizedProjectId) return ontology;
  const scope: OntologyRegistryProjectScope = {
    projectId: normalizedProjectId,
    ...(filters.spaceId ? { spaceId: filters.spaceId } : {}),
    ...(stringValue(filters.resourceId ?? undefined) ? { resourceId: stringValue(filters.resourceId ?? undefined) } : {}),
    ...(stringValue(filters.resourceType ?? undefined) ? { resourceType: stringValue(filters.resourceType ?? undefined) } : {})
  };
  const objectTypes = ontology.objectTypes.filter((objectType) =>
    ontologyDefinitionVisibleInProject(objectType, objectType.dataSources, scope)
  );
  const objectTypeIds = new Set(objectTypes.map((objectType) => objectType.id));
  const resolveEndpoint = visibleOntologyEndpointResolver(ontology.objectTypes, objectTypes);
  const links = ontology.links.filter((link) =>
    ontologyDefinitionVisibleInProject(link, link.dataSources, scope) &&
    resolveEndpoint(link, link.from) &&
    resolveEndpoint(link, link.to)
  );
  const linkIds = new Set(links.map((link) => link.id));
  const queryPatterns = ontology.queryPatterns.filter((pattern) =>
    ontologyDefinitionScopeVisibleInProject(pattern, scope) &&
    pattern.startTypes.every((endpoint) => resolveEndpoint(pattern, endpoint)) &&
    pattern.traverses.every((linkId) => linkIds.has(linkId))
  );
  const sourceMappings = (ontology.sourceMappings ?? []).filter((mapping) =>
    ontologyDefinitionScopeVisibleInProject(mapping, scope)
  );
  const referencedDataSourceIds = new Set([
    ...objectTypes.flatMap((objectType) => objectType.dataSources),
    ...links.flatMap((link) => link.dataSources),
    ...sourceMappings.map((mapping) => mapping.dataSourceId)
  ]);
  const dataSources = canonicalOntologyDataSources(
    ontology.dataSources.filter((source) =>
      referencedDataSourceIds.has(source.id) &&
      ontologyDataSourceVisibleInProject(source, scope)
    )
  );
  const auxiliaryResources = scopeAuxiliaryResourcesForProject(ontology, scope, objectTypeIds);
  return withOntologyRegistryKernel(withDerivedOntologyResources({
    ...ontology,
    summary: {
      ...ontology.summary,
      nodeTypes: objectTypes.length,
      linkTypes: links.length,
      dataSources: dataSources.length,
      queryPatterns: queryPatterns.length,
      implementedLinks: links.filter((link) => link.implemented).length,
      sampleNodes: objectTypes.reduce((sum, objectType) => sum + (objectType.sampleCount ?? 0), 0)
    },
    objectTypes,
    links,
    dataSources,
    sourceMappings,
    queryPatterns,
    ...auxiliaryResources
  }), options);
}

export function scopeOntologyRegistryForGlobalDefinitions(
  ontology: OntologyRegistryResponse,
  options: OntologyRouteModelKernelOptions = {},
  spaceId?: string
): OntologyRegistryResponse {
  const objectTypes = ontology.objectTypes.filter((objectType) =>
    ontologyDefinitionVisibleGlobally(objectType, objectType.dataSources)
  );
  const objectTypeIds = new Set(objectTypes.map((objectType) => objectType.id));
  const resolveEndpoint = visibleOntologyEndpointResolver(ontology.objectTypes, objectTypes);
  const links = ontology.links.filter((link) =>
    ontologyDefinitionVisibleGlobally(link, link.dataSources) &&
    resolveEndpoint(link, link.from) &&
    resolveEndpoint(link, link.to)
  );
  const linkIds = new Set(links.map((link) => link.id));
  const queryPatterns = ontology.queryPatterns.filter((pattern) =>
    !projectIdFromDefinition(pattern) &&
    pattern.startTypes.every((endpoint) => resolveEndpoint(pattern, endpoint)) &&
    pattern.traverses.every((linkId) => linkIds.has(linkId))
  );
  const sourceMappings = (ontology.sourceMappings ?? []).filter(ontologyDefinitionScopeVisibleGlobally);
  const referencedDataSourceIds = new Set([
    ...objectTypes.flatMap((objectType) => objectType.dataSources),
    ...links.flatMap((link) => link.dataSources),
    ...sourceMappings.map((mapping) => mapping.dataSourceId)
  ]);
  const dataSources = canonicalOntologyDataSources(
    ontology.dataSources.filter((source) =>
      referencedDataSourceIds.has(source.id) &&
      ontologyDataSourceVisibleGlobally(source)
    )
  );
  const auxiliaryResources = scopeAuxiliaryResourcesForGlobalDefinitions(ontology, objectTypeIds, spaceId);
  return withOntologyRegistryKernel(withDerivedOntologyResources({
    ...ontology,
    summary: {
      ...ontology.summary,
      nodeTypes: objectTypes.length,
      linkTypes: links.length,
      dataSources: dataSources.length,
      queryPatterns: queryPatterns.length,
      implementedLinks: links.filter((link) => link.implemented).length,
      sampleNodes: objectTypes.reduce((sum, objectType) => sum + (objectType.sampleCount ?? 0), 0)
    },
    objectTypes,
    links,
    dataSources,
    sourceMappings,
    queryPatterns,
    ...auxiliaryResources
  }), options);
}

export function withOntologyRegistryKernel(
  ontology: OntologyRegistryResponse,
  options: OntologyRouteModelKernelOptions = {}
): OntologyRegistryResponse {
  const kernel = platformDatasetKernelReadModelFromOntologyProjectionResources([
    ...ontology.dataSources,
    ...ontology.objectTypes,
    ...ontology.links,
    ...ontology.queryPatterns
  ], {
    generatedAt: ontology.generatedAt
  });
  const response: OntologyRegistryResponse = {
    ...ontology,
    ...(kernel ? { kernel } : {}),
    storage: ontologyStorageMetadata({
      source: "ontology_registry_projection",
      generatedAt: ontology.generatedAt
    })
  };
  return platformDatasetKernelOntologyWithActiveView(response, options.activeView);
}

function scopeAuxiliaryResourcesForProject(
  ontology: OntologyRegistryResponse,
  scope: OntologyRegistryProjectScope,
  objectTypeIds: Set<string>
): Pick<OntologyRegistryResponse, "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCodeRepositories"> {
  return {
    sharedProperties: (ontology.sharedProperties ?? [])
      .filter((resource) => ontologyDefinitionScopeVisibleInProject(resource, scope))
      .flatMap((resource) => scopeSharedPropertyToObjectTypes(resource, objectTypeIds)),
    groups: (ontology.groups ?? [])
      .filter((resource) => ontologyDefinitionScopeVisibleInProject(resource, scope))
      .flatMap((resource) => scopeGroupToObjectTypes(resource, objectTypeIds)),
    interfaces: (ontology.interfaces ?? [])
      .filter((resource) => ontologyDefinitionScopeVisibleInProject(resource, scope))
      .flatMap((resource) => scopeInterfaceToObjectTypes(resource, objectTypeIds)),
    valueTypes: (ontology.valueTypes ?? [])
      .filter((resource) => ontologyValueTypeVisibleInScope(resource, scope))
      .flatMap((resource) => scopeOntologyValueTypeUsage(resource, objectTypeIds, scope.spaceId)),
    ontologyCodeRepositories: (ontology.ontologyCodeRepositories ?? [])
      .filter((resource) => ontologyDefinitionScopeVisibleInProject(resource, scope))
  };
}

function scopeAuxiliaryResourcesForGlobalDefinitions(
  ontology: OntologyRegistryResponse,
  objectTypeIds: Set<string>,
  spaceId?: string
): Pick<OntologyRegistryResponse, "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCodeRepositories"> {
  return {
    sharedProperties: (ontology.sharedProperties ?? [])
      .filter(ontologyDefinitionScopeVisibleGlobally)
      .flatMap((resource) => scopeSharedPropertyToObjectTypes(resource, objectTypeIds)),
    groups: (ontology.groups ?? [])
      .filter(ontologyDefinitionScopeVisibleGlobally)
      .flatMap((resource) => scopeGroupToObjectTypes(resource, objectTypeIds)),
    interfaces: (ontology.interfaces ?? [])
      .filter(ontologyDefinitionScopeVisibleGlobally)
      .flatMap((resource) => scopeInterfaceToObjectTypes(resource, objectTypeIds)),
    valueTypes: (ontology.valueTypes ?? [])
      .filter((resource) => ontologyValueTypeVisibleInScope(resource, { spaceId }))
      .flatMap((resource) => scopeOntologyValueTypeUsage(resource, objectTypeIds, spaceId)),
    ontologyCodeRepositories: (ontology.ontologyCodeRepositories ?? []).filter(ontologyDefinitionScopeVisibleGlobally)
  };
}

function scopeSharedPropertyToObjectTypes(
  resource: OntologySharedPropertyDefinition,
  objectTypeIds: Set<string>
): OntologySharedPropertyDefinition[] {
  const objectIds = resource.objectTypeIds.filter((objectTypeId) => objectTypeIds.has(objectTypeId));
  if (resource.objectTypeIds.length && !objectIds.length) return [];
  const propertyIds = resource.propertyIds.filter((propertyId) => objectTypeIds.has(propertyId.split(".")[0] ?? ""));
  return [{
    ...resource,
    objectTypeIds: objectIds.length ? objectIds : resource.objectTypeIds,
    propertyIds: propertyIds.length ? propertyIds : resource.propertyIds
  }];
}

function scopeGroupToObjectTypes(
  resource: OntologyGroupDefinition,
  objectTypeIds: Set<string>
): OntologyGroupDefinition[] {
  const objectIds = resource.objectTypeIds.filter((objectTypeId) => objectTypeIds.has(objectTypeId));
  if (resource.objectTypeIds.length && !objectIds.length) return [];
  return [{ ...resource, objectTypeIds: objectIds.length ? objectIds : resource.objectTypeIds }];
}

function scopeInterfaceToObjectTypes(
  resource: OntologyInterfaceDefinition,
  objectTypeIds: Set<string>
): OntologyInterfaceDefinition[] {
  const implementedBy = resource.implementedBy.filter((objectTypeId) => objectTypeIds.has(objectTypeId));
  if (resource.implementedBy.length && !implementedBy.length) return [];
  return [{ ...resource, implementedBy: implementedBy.length ? implementedBy : resource.implementedBy }];
}

export function ontologyValueTypeVisibleInScope(
  resource: OntologyValueTypeDefinition,
  scope: Partial<OntologyRegistryProjectScope>
): boolean {
  if (resource.spaceId && scope.spaceId) return resource.spaceId === scope.spaceId;
  return scope.projectId
    ? ontologyDefinitionScopeVisibleInProject(resource, { ...scope, projectId: scope.projectId })
    : ontologyDefinitionScopeVisibleGlobally(resource);
}

export function scopeOntologyValueTypeUsage(
  resource: OntologyValueTypeDefinition,
  objectTypeIds: ReadonlySet<string>,
  spaceId?: string
): OntologyValueTypeDefinition[] {
  const usedByProperties = resource.usedByProperties.filter((propertyId) =>
    objectTypeIds.has(propertyId.slice(0, propertyId.lastIndexOf(".")))
  );
  if (resource.usedByProperties.length && !usedByProperties.length && (!spaceId || resource.spaceId !== spaceId)) return [];
  return [{ ...resource, usedByProperties }];
}

function ontologyDefinitionScopeVisibleGlobally(definition: OntologyProjectScope): boolean {
  return !projectIdFromDefinition(definition);
}

export function ontologyDefinitionVisibleInProject(
  definition: OntologyProjectScope,
  dataSourceIds: string[],
  scope: OntologyRegistryProjectScope
): boolean {
  const definitionScope = projectScopeFromDefinition(definition);
  if (definitionScope.projectId) return projectScopeVisibleInProject(definitionScope, scope);
  return dataSourceIdsVisibleInProject(dataSourceIds, scope);
}

function ontologyDefinitionScopeVisibleInProject(
  definition: OntologyProjectScope,
  scope: OntologyRegistryProjectScope
): boolean {
  const definitionScope = projectScopeFromDefinition(definition);
  return !definitionScope.projectId || projectScopeVisibleInProject(definitionScope, scope);
}

function dataSourceIdsVisibleInProject(dataSourceIds: string[], scope: OntologyRegistryProjectScope): boolean {
  const projectSources = dataSourceIds.flatMap((sourceId) => {
    const binding = parseOntologyProjectDatasetDataSourceId(sourceId);
    return binding ? [binding] : [];
  });
  if (projectSources.length) return projectSources.some((binding) =>
    binding.projectId === scope.projectId &&
    (!scope.resourceId || binding.resourceId === scope.resourceId)
  );
  return !dataSourceIds.some((sourceId) => sourceId.trim().startsWith("generated:"));
}

export function ontologyDefinitionVisibleGlobally(
  definition: OntologyProjectScope,
  dataSourceIds: string[]
): boolean {
  if (projectScopeFromDefinition(definition).projectId) return false;
  return dataSourceIds.every((sourceId) =>
    !parseOntologyProjectDatasetDataSourceId(sourceId) &&
    !sourceId.trim().startsWith("generated:")
  );
}

export function ontologyDataSourceVisibleInProject(
  source: OntologyRegistryResponse["dataSources"][number],
  scope: OntologyRegistryProjectScope
): boolean {
  const sourceScope = projectScopeFromDefinition(source);
  if (sourceScope.projectId) return projectScopeVisibleInProject(sourceScope, scope);
  const binding = parseOntologyProjectDatasetDataSourceId(source.id);
  return !binding || (
    binding.projectId === scope.projectId &&
    (!scope.resourceId || binding.resourceId === scope.resourceId)
  );
}

function canonicalOntologyDataSources(
  sources: OntologyDataSourceDefinition[]
): OntologyDataSourceDefinition[] {
  const byId = new Map<string, OntologyDataSourceDefinition[]>();
  for (const source of sources) {
    const id = source.id.trim();
    if (!id) continue;
    const definitions = byId.get(id) ?? [];
    definitions.push(source);
    byId.set(id, definitions);
  }
  return [...byId.values()].map((definitions) => mergeOntologyDataSourceDefinitions(definitions));
}

function mergeOntologyDataSourceDefinitions(
  definitions: OntologyDataSourceDefinition[]
): OntologyDataSourceDefinition {
  const ranked = definitions
    .map((definition, index) => ({ definition, index, rank: ontologyDataSourceDefinitionRank(definition) }))
    .sort((left, right) => right.rank - left.rank || left.index - right.index);
  const preferred = ranked[0]!.definition;
  const mirrorDefinition = ranked.find(({ definition }) => definition.mirrorGovernance)?.definition;
  const kernelDefinition = ranked.find(({ definition }) => definition.kernel)?.definition;
  const status = definitions.reduce<OntologyDataSourceDefinition["status"]>((current, definition) =>
    ontologyDataSourceStatusRank(definition.status) > ontologyDataSourceStatusRank(current)
      ? definition.status
      : current,
  "ready");
  return {
    ...preferred,
    status,
    evidence: [...new Set(definitions.flatMap((definition) => definition.evidence))],
    ...(mirrorDefinition?.mirrorGovernance ? { mirrorGovernance: mirrorDefinition.mirrorGovernance } : {}),
    ...(kernelDefinition?.kernel ? { kernel: kernelDefinition.kernel } : {})
  };
}

function ontologyDataSourceDefinitionRank(source: OntologyDataSourceDefinition): number {
  const sourceScope = projectScopeFromDefinition(source);
  const datasetScope = parseOntologyProjectDatasetDataSourceId(source.id);
  if (datasetScope) {
    const sameProject = sourceScope.projectId === datasetScope.projectId;
    if (sameProject && sourceScope.resourceId === datasetScope.resourceId) {
      return 400 + (sourceScope.resourceType === "data-pipeline" ? 10 : 0);
    }
    if (sameProject && !sourceScope.resourceId) return 300;
    if (!sourceScope.projectId) return 200;
    return 100;
  }
  if (sourceScope.resourceId) return 300;
  if (sourceScope.projectId) return 200;
  return 100;
}

function ontologyDataSourceStatusRank(status: OntologyDataSourceDefinition["status"]): number {
  if (status === "blocked") return 2;
  if (status === "partial") return 1;
  return 0;
}

export function ontologyDataSourceVisibleGlobally(
  source: OntologyRegistryResponse["dataSources"][number]
): boolean {
  if (projectScopeFromDefinition(source).projectId) return false;
  if (parseOntologyProjectDatasetDataSourceId(source.id)) return false;
  return !source.id.trim().startsWith("generated:");
}

function projectScopeFromDefinition(definition: OntologyProjectScope): Partial<OntologyRegistryProjectScope> {
  const projectId = stringValue(definition.projectId) || stringValue(definition.projectBinding?.projectId);
  if (!projectId) return {};
  const resourceId = stringValue(definition.resourceId) || stringValue(definition.projectBinding?.resourceId);
  const resourceType = stringValue(definition.resourceType) || stringValue(definition.projectBinding?.resourceType);
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function projectScopeVisibleInProject(
  definitionScope: Partial<OntologyRegistryProjectScope>,
  requestScope: OntologyRegistryProjectScope
): boolean {
  if (definitionScope.projectId !== requestScope.projectId) return false;
  if (requestScope.resourceId && definitionScope.resourceId && definitionScope.resourceId !== requestScope.resourceId) return false;
  if (requestScope.resourceType && definitionScope.resourceType && definitionScope.resourceType !== requestScope.resourceType) return false;
  return true;
}

function projectIdFromDefinition(definition: OntologyProjectScope): string {
  return projectScopeFromDefinition(definition).projectId ?? "";
}

function stringValue(value: string | undefined): string {
  return value?.trim() ?? "";
}

export function findOntologyObjectType(
  ontology: OntologyRegistryResponse,
  objectTypeId: string,
  scope: Partial<OntologyRegistryProjectScope> = {}
): OntologyObjectTypeDefinition | undefined {
  const matches = ontology.objectTypes.filter((item) => item.id === objectTypeId);
  let best: { objectType: OntologyObjectTypeDefinition; rank: number } | undefined;
  for (const objectType of matches) {
    const rank = ontologyDefinitionScopeSpecificity(objectType, scope);
    if (!best || rank > best.rank) best = { objectType, rank };
  }
  return best?.objectType;
}

function ontologyDefinitionScopeSpecificity(
  definition: OntologyProjectScope,
  requestScope: Partial<OntologyRegistryProjectScope>
): number {
  const definitionScope = projectScopeFromDefinition(definition);
  if (!requestScope.projectId) return definitionScope.projectId ? 0 : 10;
  if (!definitionScope.projectId) return 10;
  if (definitionScope.projectId !== requestScope.projectId) return 0;
  const hasDefinitionResource = Boolean(definitionScope.resourceId || definitionScope.resourceType);
  const hasRequestedResource = Boolean(requestScope.resourceId || requestScope.resourceType);
  const resourceIdMatches = !requestScope.resourceId || definitionScope.resourceId === requestScope.resourceId;
  const resourceTypeMatches = !requestScope.resourceType || definitionScope.resourceType === requestScope.resourceType;
  if (hasRequestedResource && hasDefinitionResource && resourceIdMatches && resourceTypeMatches) return 40;
  if (!hasRequestedResource && !hasDefinitionResource) return 40;
  if (!hasDefinitionResource) return 30;
  if (!hasRequestedResource) return 20;
  return 10;
}

export function buildOntologyObjectTypeRouteResponse(
  ontology: OntologyRegistryResponse,
  objectType: OntologyObjectTypeDefinition,
  options: OntologyRouteModelKernelOptions = {}
): OntologyObjectTypeRouteResponse {
  const kernel = ontologyProjectionKernelForResources(ontology, [objectType]);
  const response: OntologyObjectTypeRouteResponse = {
    ok: true,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    objectType,
    ...(kernel ? { kernel } : {}),
    storage: ontologyStorageMetadata({
      source: "ontology_object_type_projection",
      generatedAt: ontology.generatedAt
    })
  };
  return platformDatasetKernelOntologyWithActiveView(response, options.activeView);
}

export function buildOntologyLinksRouteResponse(
  ontology: OntologyRegistryResponse,
  options: OntologyRouteModelKernelOptions = {}
): OntologyLinksRouteResponse {
  const kernel = ontologyProjectionKernelForResources(ontology, ontology.links);
  const response: OntologyLinksRouteResponse = {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    links: ontology.links,
    ...(kernel ? { kernel } : {}),
    storage: ontologyStorageMetadata({
      source: "ontology_links_projection",
      generatedAt: ontology.generatedAt
    })
  };
  return platformDatasetKernelOntologyWithActiveView(response, options.activeView);
}

function ontologyProjectionKernelForResources(
  ontology: Pick<OntologyRegistryResponse, "generatedAt">,
  resources: Array<{ kernel?: OntologyObjectTypeDefinition["kernel"] }>
): OntologyRegistryResponse["kernel"] | undefined {
  return platformDatasetKernelReadModelFromOntologyProjectionResources(resources, {
    generatedAt: ontology.generatedAt
  });
}

export function buildOntologySharedPropertiesRouteResponse(
  ontology: OntologyRegistryResponse
): OntologySharedPropertiesRouteResponse {
  return {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    sharedProperties: ontology.sharedProperties ?? []
  };
}

export function buildOntologyGroupsRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyGroupsRouteResponse {
  return {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    groups: ontology.groups ?? []
  };
}

export function buildOntologyInterfacesRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyInterfacesRouteResponse {
  return {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    interfaces: ontology.interfaces ?? []
  };
}

export function buildOntologyValueTypesRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyValueTypesRouteResponse {
  return {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    valueTypes: ontology.valueTypes ?? []
  };
}

export function buildOntologyCodeRepositoriesRouteResponse(
  ontology: OntologyRegistryResponse
): OntologyCodeRepositoriesRouteResponse {
  return {
    ok: ontology.ok,
    generatedAt: ontology.generatedAt,
    version: ontology.version,
    repositories: ontology.ontologyCodeRepositories ?? []
  };
}

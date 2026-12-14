import type {OntologyObjectTypeDefinition, OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformObjectProviderRegistryScope} from "../../core/runtime/platform_runtime_services.js";
import {ontologyDefinitionVisibleInProject} from "./registry_route_model.js";
import {canonicalOntologyLinks, visibleOntologyEndpointResolver} from "./platform_ontology_endpoints.js";
import {parseOntologyProjectDatasetDataSourceId} from "./platform_ontology_dataset_sources.js";
import {ontologySourceDigest} from "../sources/ontology_source_errors.js";

export type OntologyNativeContractCheck = (type: Readonly<OntologyObjectTypeDefinition>) => boolean | undefined;
const ambiguous = (id: string): never => {throw Object.assign(new Error(`Object type '${id}' has different source contracts; select an exact authorized resource.`), {status: 409, publicMessage: "Object type has ambiguous source contracts; select an exact authorized resource."});};

/** Select a contract, never create authority. The selected source still requires
 * its native owner or Dataset ACL/EOF receipt. Authoring inventories stay intact. */
export function effectiveOntologyObjectReadRegistry(registry: OntologyRegistryResponse, scope?: PlatformObjectProviderRegistryScope,
  nativeContract?: OntologyNativeContractCheck, options: {inventory?: boolean; objectTypeIds?: readonly string[]} = {}): OntologyRegistryResponse {
  if (!scope?.projectId) {
    if (options.objectTypeIds === undefined) return registry;
    // A target-bound read must not merge unrelated projects' same-named
    // contracts into its PostgreSQL security plan. Keep every definition of
    // the requested types: conflicting target contracts still fail closed in
    // the native security-plan validator and require an exact selector.
    const ids = new Set(options.objectTypeIds);
    return {...registry, objectTypes: registry.objectTypes.filter(type => ids.has(type.id)),
      links: registry.links.filter(link => ids.has(link.from) && ids.has(link.to))};
  }
  const visibleForRead = (definition: Parameters<typeof ontologyDefinitionVisibleInProject>[0] & {dataSources: string[]}) => {
    const sources = definition.dataSources.map(parseOntologyProjectDatasetDataSourceId);
    // Publication ownership (for example, a Pipeline resource) is not the
    // physical Dataset selector. Preserve the complete original definition.
    if (scope.resourceId && (!scope.resourceType || scope.resourceType === "dataset") && sources.length && sources.every(Boolean)) {
      return ontologyDefinitionVisibleInProject(definition, definition.dataSources, {projectId: scope.projectId!})
        && sources.some(source => source !== null && source !== undefined && source.projectId === scope.projectId && source.resourceId === scope.resourceId);
    }
    return ontologyDefinitionVisibleInProject(definition, definition.dataSources, {...scope, projectId: scope.projectId!});
  };
  const visible = registry.objectTypes.filter(visibleForRead);
  const scoped = {...registry, objectTypes: visible, links: registry.links.filter(visibleForRead)};
  const groups = new Map<string, OntologyObjectTypeDefinition[]>();
  for (const type of scoped.objectTypes) {
    const datasetSources = type.dataSources.map(parseOntologyProjectDatasetDataSourceId);
    if (scope.resourceId && datasetSources.length && datasetSources.every(Boolean)
      && !datasetSources.some(source => source !== undefined && source !== null && source.projectId === scope.projectId && source.resourceId === scope.resourceId)) continue;
    groups.set(type.id, [...(groups.get(type.id) ?? []), type]);
  }
  const objectTypes: OntologyObjectTypeDefinition[] = [];
  const requested = options.objectTypeIds === undefined ? undefined : new Set(options.objectTypeIds);
  for (const [id, group] of groups) {
    if (requested && !requested.has(id)) continue;
    let candidates = [...new Map(group.map(type => [ontologySourceDigest(type), type])).values()];
    if (candidates.length > 1) {
      // Only a server-known non-native, unbound placeholder can be superseded.
      // A real native owner without Dataset sources is a genuine contract.
      const sourced = candidates.filter(type => type.dataSources.length > 0 || nativeContract?.(type) === true);
      if (sourced.length) candidates = candidates.filter(type => sourced.includes(type)
        || type.resourceId || type.projectBinding?.resourceId || type.security?.sourceEvidence || nativeContract?.(type) !== false);
    }
    if (candidates.length !== 1) {
      if (options.inventory) {objectTypes.push(...candidates); continue;}
      return ambiguous(id);
    }
    objectTypes.push(candidates[0]!);
  }
  const resolveEndpoint = visibleOntologyEndpointResolver(registry.objectTypes, objectTypes);
  // Native reads use canonical IDs, while authoring must preserve the original label references.
  const links = canonicalOntologyLinks(scoped.links, resolveEndpoint);
  const linkIds = new Set(links.map(link => link.id));
  const queryPatterns = (registry.queryPatterns ?? []).flatMap(pattern => {
    if (!ontologyDefinitionVisibleInProject(pattern, [], {...scope, projectId: scope.projectId!})
      || !pattern.traverses.every(id => linkIds.has(id))) return [];
    const startTypes = pattern.startTypes.map(endpoint => resolveEndpoint(pattern, endpoint));
    if (!startTypes.every((id): id is string => Boolean(id))) return [];
    return [{...pattern, startTypes}];
  });
  return {...scoped, objectTypes, links, queryPatterns};
}

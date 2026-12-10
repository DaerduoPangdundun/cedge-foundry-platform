import {parseOntologyProjectDatasetDataSourceId} from "../registry/platform_ontology_dataset_sources.js";
import type {OntologyObjectTypeDefinition, OntologyRegistryResponse, LocalizedText} from "#shared/ontology";
import type {PlatformObjectSetAccessRequest, PlatformObjectRecord} from "#shared/objects";
import type {PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import {principalSatisfiesObjectSecurityPolicyRequirements} from "../../platform/objects/access/platform_object_security.js";
import {OntologySourceAuthorityError} from "./ontology_source_errors.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {authorizeOntologyObjectTypeSources} from "./ontology_object_source_authority.js";
import {effectiveOntologyObjectReadRegistry} from "../registry/ontology_effective_object_contract.js";
import {hasOntologyNativeObjectSourceProvider} from "./ontology_native_object_source_provider.js";

const text = (value: LocalizedText | undefined) => typeof value === "string" ? value : value?.default ?? "";
/** Metadata uses the same currently published provider/record policy boundary; source mappings and policy clauses remain private. */
export async function resolveOntologyReadMetadata(objects: PlatformObjectService, ontology: PlatformOntologyService, access: PlatformObjectSetAccessRequest,
  sources: {projects: PlatformProjectService; projectAccess: PlatformProjectAccessOptions;objectTypeIds?:readonly string[];includeLinks?:boolean}) {
  if (!objects.providers) throw new OntologySourceAuthorityError("ontology_providers_unavailable", "Object provider authority is unavailable.", 503);
  // Hosts select the actual fixed dependency closure before async source reads.
  // An explicit empty selection must never widen back to the whole project.
  const selected=sources.objectTypeIds===undefined?undefined:new Set(sources.objectTypeIds),includeLinks=sources.includeLinks!==false;
  const scope = {...access, scope: "project" as const};
  const published = effectiveOntologyObjectReadRegistry(ontology.readRegistry ? await ontology.readRegistry(scope) : ontology.registry(scope), scope,
    type => hasOntologyNativeObjectSourceProvider(objects, type.id), {inventory: selected === undefined, ...(selected ? {objectTypeIds: [...selected]} : {})});
  const ambiguousIds = new Set(published.objectTypes.filter((type, index, all) => all.some((other, position) => position !== index && other.id === type.id)).map(type => type.id));
  const registry=includeLinks?published:{...published,links:[]};
  const providers = await objects.providers(scope, access), ids = new Set(providers.providers.map(provider => provider.objectTypeId));
  const candidates = registry.objectTypes.filter(type => !ambiguousIds.has(type.id)&&(selected===undefined||selected.has(type.id))&&ids.has(type.id) && (!type.projectId || type.projectId === access.projectId)
    && ontologyReadTypeVisible(type, access));
  const types: typeof candidates = [];
  const sourceRevisions = new Map<string, string>();
  for (const type of candidates) {
    try {
      const revision = await authorizeOntologyObjectTypeSources(sources.projects, type, access, sources.projectAccess, objects);
      if (revision) sourceRevisions.set(type.id, revision);
      types.push(type);
    }
    catch (error) {const status = (error as {status?: number})?.status; if (![403, 404, 422].includes(status ?? 0)) throw error;}
  }
  if (!types.length && ambiguousIds.size) throw new OntologySourceAuthorityError("object_type_ambiguous", "Object types have ambiguous source contracts; select an exact authorized resource from the scoped Ontology inventory.", 409);
  const allowed = new Map(types.map(type => [type.id, type]));
  const linkCandidates = registry.links.filter(link => link.implemented && allowed.has(link.from) && allowed.has(link.to)
    && (!link.projectId || link.projectId === access.projectId));
  const links: typeof linkCandidates = [];
  for (const link of linkCandidates) {
    if (link.backingObject && !allowed.has(link.backingObject.objectTypeId)) continue;
    const datasetSources = link.dataSources.filter(source => parseOntologyProjectDatasetDataSourceId(source));
    const nativeSources = link.dataSources.filter(source => !parseOntologyProjectDatasetDataSourceId(source));
    const nativeCovered = new Set([link.from, link.to, ...(link.backingObject ? [link.backingObject.objectTypeId] : [])].flatMap(id =>
      sourceRevisions.has(id) && hasOntologyNativeObjectSourceProvider(objects, id) ? allowed.get(id)!.dataSources : []));
    if (nativeSources.some(source => !nativeCovered.has(source))) continue;
    if (datasetSources.length) {
      try {await authorizeOntologyObjectTypeSources(sources.projects, {...allowed.get(link.from)!, dataSources: datasetSources}, access, sources.projectAccess);}
      catch (error) {const status = (error as {status?: number})?.status; if (![403, 404, 422].includes(status ?? 0)) throw error; continue;}
    }
    if (link.datasetJoin) {
      try {await authorizeOntologyObjectTypeSources(sources.projects, {...types[0]!, dataSources: [link.datasetJoin.dataSourceId]}, access, sources.projectAccess);}
      catch (error) {const status = (error as {status?: number})?.status; if (![403, 404, 422].includes(status ?? 0)) throw error; continue;}
    }
    links.push(link);
  }
  return {registry, types: allowed, links, sourceRevisions, ambiguousIds};
}
export function ontologyReadTypeVisible(type: OntologyObjectTypeDefinition, access: PlatformObjectSetAccessRequest) {
  if (!type.security || type.security.inheritance === "datasource") return true;
  if (type.security.inheritance !== "override") return false;
  const policies = type.security.objectPolicies.filter(policy => policy.status === "ready");
  return policies.length > 0 && policies.every(policy => principalSatisfiesObjectSecurityPolicyRequirements(policy, access.principal));
}
export function ontologyPublicType(type: OntologyObjectTypeDefinition, access: PlatformObjectSetAccessRequest) {
  const properties = type.properties.filter(property => !type.security?.propertyPolicies.some(policy => policy.status === "ready"
    && policy.propertyIds?.includes(property.id) && (policy.condition || !principalSatisfiesObjectSecurityPolicyRequirements(policy, access.principal))))
    .map(property => ({propertyId: property.id, name: text(property.label), type: property.type, required: property.required === true,
      ...(property.description ? {description: text(property.description)} : {})}));
  const ids = new Set(properties.map(property => property.propertyId));
  return {objectTypeId: type.id, name: text(type.label), description: text(type.description), properties,
    ...(ids.has(type.primaryKey) ? {primaryKey: type.primaryKey} : {}), ...(ids.has(type.displayField) ? {displayField: type.displayField} : {})};
}
export function ontologyPublicLink(link: OntologyRegistryResponse["links"][number]) {
  return {linkTypeId: link.id, name: text(link.label), description: text(link.description), fromObjectTypeId: link.from, toObjectTypeId: link.to,
    cardinality: link.cardinality};
}
/** Record security already ran in the native service. Raw source pointers, links to hidden objects and policy evidence are not business data. */
export function ontologyPublicRecord(record: PlatformObjectRecord) {
  const redacted = new Set(record.security?.redactedPropertyIds ?? []);
  return {objectTypeId: record.objectTypeId, objectId: record.objectId, properties: structuredClone(Object.fromEntries(Object.entries(record.properties).filter(([id]) => !redacted.has(id)))),
    ...(record.displayName ? {displayName: record.displayName} : {}), ...(record.updatedAt ? {updatedAt: record.updatedAt} : {}),
    ...(record.timeSeries ? {timeSeries: structuredClone(record.timeSeries)} : {})};
}
export function requireOntologyType(metadata: Awaited<ReturnType<typeof resolveOntologyReadMetadata>>, id: string) {
  if (metadata.ambiguousIds.has(id)) throw new OntologySourceAuthorityError("object_type_ambiguous", "Object type has ambiguous source contracts; select an exact authorized resource.", 409);
  const type = metadata.types.get(id);
  if (!type) throw new OntologySourceAuthorityError("object_type_unavailable", "Object type is unavailable in the current scope.", 404);
  return type;
}

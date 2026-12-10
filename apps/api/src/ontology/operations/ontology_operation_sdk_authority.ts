import type {PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget, PlatformOperationDefinition} from "#shared/platform-operations";
import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {ontologyOperationMetadata, ontologyPublicType, ontologyPublicLink, requireOntologyType} from "./ontology_operation_metadata.js";
import type {OntologyOperationAction} from "./ontology_operation_contract.js";
import type {OntologyOperationServices} from "./ontology_operations.js";

const directories = new Set<OntologyOperationAction>(["types", "links", "sets"]);
const relationships = new Set<OntologyOperationAction>(["traverse", "linkAggregate"]);
const fail = (): never => {throw new PlatformOperationError("ontology_sdk_target_unavailable", "The selected Ontology target or its current authority is unavailable.", 403);};
export function ontologyOperationSdkPolicy(action: OntologyOperationAction): NonNullable<PlatformOperationDefinition["sdk"]> {
  return directories.has(action) ? {target: "project" as const, authority: {provider: "platform.ontology.project.v1"}, requestPins: {}}
    : relationships.has(action) ? {target: "ontology_resource" as const, authority: {provider: "platform.ontology.link-type.v1"},
      requestPins: {objectTypeId: "objectTypeId", linkTypeId: "linkTypeId", direction: "direction", ...(action === "linkAggregate" ? {linkedObjectTypeId: "linkedObjectTypeId"} : {})}}
    : {target: "ontology_resource" as const, authority: {provider: "platform.ontology.object-type.v1"}, requestPins: {objectTypeId: "objectTypeId"}};
}
export async function resolveOntologyOperationSdkGrant(services: OntologyOperationServices, action: OntologyOperationAction,
  target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext): Promise<PlatformOperationSdkAuthoritySnapshot> {
  const authority = await resolvePlatformOperationProjectAuthority(services, context, {requireActiveResource: true});
  const objects = services.objects(), ontology = services.ontology(), projects = services.projects();
  if (!objects || !ontology || !projects) return fail();
  const access = {...authority.access, scope: "project" as const};
  const metadata = await ontologyOperationMetadata(objects, ontology, access, {projects, projectAccess: authority.projectAccess});
  const contract = (id: string) => {
    const type = requireOntologyType(metadata, id), {evaluatedAt: _observed, ...security} = type.security ?? {};
    return {type: ontologyPublicType(type, access), dataSources: type.dataSources, primaryKey: type.primaryKey, displayField: type.displayField,
      properties: type.properties, security, projectId: type.projectId, resourceId: type.resourceId,
      ...(metadata.sourceRevisions.has(id) ? {nativeSourceRevision: metadata.sourceRevisions.get(id)} : {})};
  };
  const policy = ontologyOperationSdkPolicy(action);
  let snapshot: PlatformOperationSdkAuthoritySnapshot;
  if (directories.has(action)) {
    if (target.kind !== "project") return fail();
    snapshot = {provider: policy.authority!.provider, revision: hash({projectId: access.projectId, types: [...metadata.types.keys()].sort().map(contract),
      links: metadata.links.map(ontologyPublicLink)}), values: {projectId: access.projectId!}};
  } else if (relationships.has(action)) {
    if (target.kind !== "ontology_resource" || target.resourceKind !== "link_type") return fail();
    const link = metadata.links.find(link => link.id === target.resourceId); if (!link) return fail();
    const selected = requested?.values.direction;
    if (selected !== undefined && selected !== "incoming" && selected !== "outgoing") return fail();
    const direction = selected === "incoming" ? "incoming" : "outgoing";
    snapshot = {provider: policy.authority!.provider, revision: hash({link, from: contract(link.from), to: contract(link.to)}),
      values: {linkTypeId: link.id, direction, objectTypeId: direction === "outgoing" ? link.from : link.to,
        linkedObjectTypeId: direction === "outgoing" ? link.to : link.from}};
  } else {
    if (target.kind !== "ontology_resource" || target.resourceKind !== "object_type") return fail();
    snapshot = {provider: policy.authority!.provider, revision: hash(contract(target.resourceId)), values: {objectTypeId: target.resourceId}};
  }
  if (requested && hash(requested) !== hash(snapshot)) return fail();
  return snapshot;
}

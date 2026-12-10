import { normalizedOntologyPhysicalType, ontologyResourceBinding, parseOntologyProjectDatasetDataSourceId, resolveOntologyLinkObjectType } from "#shared/ontology";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type {
  ObjectType,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";

export type OntologyLinkEditorOption = {
  label: string;
  value: string;
};

export type OntologyLinkResourceScope = Pick<ProjectResourceBinding, "resourceId" | "resourceType" | "resourceName">;

export async function loadOntologyLinkProjectDatasources(projectId: string, signal: AbortSignal): Promise<OntologyLinkEditorOption[]> {
  const inventories = await Promise.all(["dataset", "upload-files"].map((resourceType) =>
    loadAllProjectResources({
      context: "Link Type join datasets", projectId, signal,
      filters: { resourceType, status: "active" }
    })
  ));
  return inventories.flat()
    .filter((resource) => resource.projectId === projectId && resource.status === "active"
      && resource.kind === "file" && !resource.metadata?.generatedJoinTable)
    .map((resource) => ({
      label: resource.name,
      value: `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resource.resourceId)}`
    }));
}

export function ontologyLinkObjectTypeOptions(
  registry: OntologyRegistryResponse,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  return [...ontologyLinkObjectTypesById(registry, projectBinding)].flatMap(([id, candidates]) => {
    const type = resolveOntologyLinkObjectType(candidates, projectBinding ?? {}, id);
    return type ? [{ label: ontologyLinkEditorLabel(type.label, type.name, id), value: id }] : [];
  });
}

function ontologyLinkObjectTypesById(registry: OntologyRegistryResponse, projectBinding?: ProjectResourceBinding) {
  const byId = new Map<string, ObjectType[]>();
  for (const type of registry.objectTypes) {
    if (!ontologyLinkEndpointCandidateMatchesProject(type, projectBinding)) continue;
    const candidates = byId.get(type.id);
    if (candidates) candidates.push(type);
    else byId.set(type.id, [type]);
  }
  return byId;
}

export function ontologyLinkEditorObjectType(
  registry: OntologyRegistryResponse,
  objectTypeId: string,
  projectBinding?: ProjectResourceBinding
): ObjectType | undefined {
  const candidates = registry.objectTypes.filter(type => type.id === objectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(type, projectBinding));
  return resolveOntologyLinkObjectType(candidates, projectBinding ?? {}, objectTypeId);
}

export function ontologyLinkResourceScopeOptions(
  registry: OntologyRegistryResponse,
  projectBinding: ProjectResourceBinding
): Array<OntologyLinkEditorOption & { binding: OntologyLinkResourceScope }> {
  const scopes = new Map<string, OntologyLinkEditorOption & { binding: OntologyLinkResourceScope }>();
  for (const candidates of ontologyLinkObjectTypesById(registry, projectBinding).values()) {
    if (candidates.length < 2) continue;
    for (const type of candidates) {
      const binding = ontologyResourceBinding(type);
      const resources = binding.resourceId ? [binding.resourceId] : type.dataSources.flatMap((source) => {
        const dataset = parseOntologyProjectDatasetDataSourceId(source);
        return dataset?.projectId === projectBinding.projectId ? [dataset.resourceId] : [];
      });
      for (const resourceId of resources) {
        const resourceName = type.resourceName || type.projectBinding?.resourceName || resourceId;
        scopes.set(resourceId, { value: resourceId, label: resourceName, binding: { ...binding, resourceId, resourceName } });
      }
    }
  }
  return [...scopes.values()];
}

export function ontologyLinkPropertyOptions(
  registry: OntologyRegistryResponse,
  objectTypeId: string,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const properties = ontologyLinkEditorObjectType(registry, objectTypeId, projectBinding)?.properties ?? [];
  return [{ label: "—", value: "" }, ...properties.map(property => ({
    label: ontologyLinkEditorLabel(property.label, property.name, property.id), value: property.id
  }))];
}

export function ontologyLinkForeignKeyPropertyOptions(
  registry: OntologyRegistryResponse,
  sourceObjectTypeId: string,
  targetObjectTypeId: string,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const sourceObjectType = ontologyLinkEditorObjectType(registry, sourceObjectTypeId, projectBinding);
  const targetObjectType = ontologyLinkEditorObjectType(registry, targetObjectTypeId, projectBinding);
  const targetPrimaryKey = targetObjectType?.properties.find(
    (property) => property.id === targetObjectType.primaryKey
  );
  if (!sourceObjectType || !targetPrimaryKey) return [{ label: "—", value: "" }];
  return [
    { label: "—", value: "" },
    ...sourceObjectType.properties
      .filter((property) =>
        normalizedOntologyPhysicalType(property.type) === normalizedOntologyPhysicalType(targetPrimaryKey.type)
      )
      .map((property) => ({
        label: ontologyLinkEditorLabel(property.label, property.name, property.id),
        value: property.id
      }))
  ];
}

export function ontologyLinkBackingPropertyOptions(
  registry: OntologyRegistryResponse,
  backingObjectTypeId: string,
  endpointObjectTypeId: string,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const backingObjectType = ontologyLinkEditorObjectType(registry, backingObjectTypeId, projectBinding);
  const endpointObjectType = ontologyLinkEditorObjectType(registry, endpointObjectTypeId, projectBinding);
  const endpointPrimaryKey = endpointObjectType?.properties.find(
    (property) => property.id === endpointObjectType.primaryKey
  );
  if (!backingObjectType || !endpointPrimaryKey) return [{ label: "—", value: "" }];
  return [
    { label: "—", value: "" },
    ...backingObjectType.properties
      .filter((property) =>
        normalizedOntologyPhysicalType(property.type) === normalizedOntologyPhysicalType(endpointPrimaryKey.type)
      )
      .map((property) => ({
        label: ontologyLinkEditorLabel(property.label, property.name, property.id),
        value: property.id
      }))
  ];
}

export function ontologyLinkEndpointCandidateMatchesProject(
  objectType: ObjectType,
  projectBinding?: ProjectResourceBinding
): boolean {
  const candidateProjectId = objectType.projectBinding?.projectId || objectType.projectId;
  return !projectBinding?.projectId
    || !candidateProjectId
    || candidateProjectId === projectBinding.projectId;
}

export function ontologyLinkEditorLabel(
  label: ObjectType["label"] | ObjectType["properties"][number]["label"] | undefined,
  name: string | undefined,
  fallback: string
): string {
  return typeof label === "string" ? label : label?.default ?? name ?? fallback;
}

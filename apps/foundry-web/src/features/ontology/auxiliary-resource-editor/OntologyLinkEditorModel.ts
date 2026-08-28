import { normalizedOntologyPhysicalType } from "#shared/ontology";
import type {
  ObjectType,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";

export type OntologyLinkEditorOption = {
  label: string;
  value: string;
};

export function ontologyLinkObjectTypeOptions(
  registry: OntologyRegistryResponse,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const options = new Map<string, OntologyLinkEditorOption>();
  for (const objectType of registry.objectTypes.filter((candidate) =>
    ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  )) {
    options.set(objectType.id, {
      label: ontologyLinkEditorLabel(objectType.label, objectType.name, objectType.id),
      value: objectType.id
    });
  }
  return Array.from(options.values());
}

export function ontologyLinkPropertyOptions(
  registry: OntologyRegistryResponse,
  objectTypeId: string,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const options = new Map<string, OntologyLinkEditorOption>();
  for (const objectType of registry.objectTypes.filter((candidate) =>
    candidate.id === objectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  )) {
    for (const property of objectType.properties ?? []) {
      options.set(property.id, {
        label: ontologyLinkEditorLabel(property.label, property.name, property.id),
        value: property.id
      });
    }
  }
  return [{ label: "—", value: "" }, ...options.values()];
}

export function ontologyLinkForeignKeyPropertyOptions(
  registry: OntologyRegistryResponse,
  sourceObjectTypeId: string,
  targetObjectTypeId: string,
  projectBinding?: ProjectResourceBinding
): OntologyLinkEditorOption[] {
  const sourceObjectType = registry.objectTypes.find((candidate) =>
    candidate.id === sourceObjectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  );
  const targetObjectType = registry.objectTypes.find((candidate) =>
    candidate.id === targetObjectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  );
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
  const backingObjectType = registry.objectTypes.find((candidate) =>
    candidate.id === backingObjectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  );
  const endpointObjectType = registry.objectTypes.find((candidate) =>
    candidate.id === endpointObjectTypeId
    && ontologyLinkEndpointCandidateMatchesProject(candidate, projectBinding)
  );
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
  const candidateProjectId = objectType.projectBinding?.projectId;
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

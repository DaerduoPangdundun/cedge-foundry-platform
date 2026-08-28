import type {
  ActionType,
  LinkType,
  ObjectType,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceImplementationDefinition,
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement
} from "#shared/ontology";
import {
  canonicalOntologySharedPropertyId,
  normalizedOntologyPhysicalType,
  ontologySharedPropertyIdsEqual
} from "#shared/ontology";

export type InterfaceContract = {
  propertyRequirements: OntologyInterfacePropertyRequirement[];
  linkTypeConstraints: OntologyInterfaceLinkTypeConstraint[];
  actionTypeConstraints: OntologyInterfaceActionTypeConstraint[];
};

export type InterfaceDraftInput = {
  id: string;
  apiName: string;
  icon: string;
  label: string;
  description: string;
  propertyRequirements: OntologyInterfacePropertyRequirement[];
  linkTypeConstraints: OntologyInterfaceLinkTypeConstraint[];
  actionTypeConstraints: OntologyInterfaceActionTypeConstraint[];
  extendsInterfaceIds: string[];
  visibility: "public" | "project" | "private";
  developmentStatus?: "promoted" | "active" | "experimental" | "deprecated" | "example" | "unknown";
  searchable?: boolean;
};

export const SEARCHABLE_INTERFACE_IMPLEMENTATION_LIMIT = 50;
export const NON_SEARCHABLE_INTERFACE_IMPLEMENTATION_LIMIT = 1_000;

export function interfaceApiNameAlreadyExists(
  apiNameValue: string,
  interfaces: OntologyInterface[],
  existingId?: string | null
): boolean {
  const normalized = apiNameValue.trim();
  if (!normalized) return false;
  return interfaces.some((ontologyInterface) =>
    ontologyInterface.id !== existingId
    && (
      ontologyInterface.id.trim() === normalized
      || (ontologyInterface.apiName || ontologyInterface.id).trim() === normalized
    )
  );
}

export function interfacePropertyIdentifiersConflict(
  propertyIdValue: string,
  apiNameValue: string | undefined,
  properties: OntologyInterfacePropertyRequirement[]
): boolean {
  const propertyId = propertyIdValue.trim();
  const apiName = (apiNameValue || propertyIdValue).trim();
  return properties.some((property) => {
    const existingPropertyIds = [property.propertyId, property.sharedPropertyId].filter(
      (value): value is string => Boolean(value?.trim())
    );
    const propertyIdConflict = Boolean(propertyId) && existingPropertyIds.some((existingId) =>
      existingId === propertyId || ontologySharedPropertyIdsEqual(existingId, propertyId)
    );
    const existingApiName = (property.apiName || property.propertyId).trim();
    return propertyIdConflict || Boolean(apiName && existingApiName === apiName);
  });
}

export function interfaceImplementationLimit(searchable: boolean): number {
  return searchable
    ? SEARCHABLE_INTERFACE_IMPLEMENTATION_LIMIT
    : NON_SEARCHABLE_INTERFACE_IMPLEMENTATION_LIMIT;
}

export function emptyInterfacePropertyRequirement(): OntologyInterfacePropertyRequirement {
  return {
    propertyId: "",
    apiName: "",
    label: "",
    type: "string",
    required: true,
    primaryKeyConstraint: "allowed",
    visibility: "normal"
  };
}

export function interfaceImplementationIds(
  ontologyInterface: OntologyInterface,
  registry?: OntologyRegistryResponse
): string[] {
  return unique([
    ...ontologyInterface.implementedBy,
    ...(ontologyInterface.implementations ?? []).map((implementation) => implementation.objectTypeId),
    ...(registry?.objectTypes ?? [])
      .filter((objectType) => objectType.interfaces?.includes(ontologyInterface.id))
      .map((objectType) => objectType.id)
  ]);
}

export function interfaceImplementationCount(
  ontologyInterface: OntologyInterface,
  registry?: OntologyRegistryResponse
): number {
  return interfaceImplementationIds(ontologyInterface, registry).length;
}

export function interfaceContract(
  ontologyInterface: OntologyInterface,
  interfaces: OntologyInterface[]
): InterfaceContract {
  const properties = new Map<string, OntologyInterfacePropertyRequirement>();
  const links = new Map<string, OntologyInterfaceLinkTypeConstraint>();
  const actions = new Map<string, OntologyInterfaceActionTypeConstraint>();
  const visited = new Set<string>();
  const visit = (item: OntologyInterface) => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    for (const property of item.propertyRequirements ?? []) {
      if (!properties.has(property.propertyId)) properties.set(property.propertyId, property);
    }
    for (const constraint of item.linkTypeConstraints ?? []) {
      if (!links.has(constraint.id)) links.set(constraint.id, constraint);
    }
    for (const constraint of item.actionTypeConstraints ?? []) {
      if (!actions.has(constraint.id)) actions.set(constraint.id, constraint);
    }
    for (const baseId of item.extendsInterfaceIds ?? []) {
      const base = interfaces.find((candidate) => candidate.id === baseId);
      if (base) visit(base);
    }
  };
  visit(ontologyInterface);
  return {
    propertyRequirements: Array.from(properties.values()),
    linkTypeConstraints: Array.from(links.values()),
    actionTypeConstraints: Array.from(actions.values())
  };
}

export function interfaceDraft(
  input: InterfaceDraftInput,
  projectBinding?: ProjectResourceBinding,
  existing?: OntologyInterface | null
): OntologyAuxiliaryResourceDraft {
  const propertyIds = input.propertyRequirements.map((property) => property.propertyId);
  const implementations = existing?.implementations ?? [];
  const implementedBy = unique([
    ...(existing?.implementedBy ?? []),
    ...implementations.map((implementation) => implementation.objectTypeId)
  ]);
  return {
    kind: "interface",
    id: input.id,
    title: input.label,
    payload: {
      ...(projectBinding ? { projectBinding, projectId: projectBinding.projectId } : {}),
      interfaces: [{
        ...existing,
        id: input.id,
        apiName: input.apiName,
        icon: input.icon,
        label: input.label,
        description: input.description,
        propertyIds,
        propertyRequirements: input.propertyRequirements,
        linkTypeConstraints: input.linkTypeConstraints,
        actionTypeConstraints: input.actionTypeConstraints,
        extendsInterfaceIds: input.extendsInterfaceIds,
        actionTypeIds: unique([
          ...(existing?.actionTypeIds ?? []),
          ...input.actionTypeConstraints.flatMap((constraint) => constraint.fulfilledByActionTypeIds)
        ]),
        implementations,
        implementedBy,
        visibility: input.visibility,
        developmentStatus: input.developmentStatus ?? existing?.developmentStatus ?? "experimental",
        searchable: input.searchable ?? existing?.searchable ?? true,
        status: existing?.status ?? "ready",
        ...(projectBinding ? { projectBinding, projectId: projectBinding.projectId } : {})
      }]
    }
  };
}

export function interfaceImplementationDraft({
  implementation,
  ontologyInterface,
  objectType,
  projectBinding
}: {
  implementation: OntologyInterfaceImplementationDefinition;
  ontologyInterface: OntologyInterface;
  objectType: ObjectType;
  projectBinding?: ProjectResourceBinding;
}): OntologyAuxiliaryResourceDraft {
  const implementations = [
    ...(ontologyInterface.implementations ?? []).filter((item) => item.objectTypeId !== implementation.objectTypeId),
    implementation
  ];
  return {
    kind: "interface",
    id: `${ontologyInterface.id}:${objectType.id}:implementation`,
    title: `${ontologyInterface.id} → ${objectType.id}`,
    payload: {
      interfaces: [{
        ...ontologyInterface,
        implementations,
        implementedBy: unique([
          ...ontologyInterface.implementedBy,
          implementation.objectTypeId
        ]),
        ...(projectBinding ? { projectBinding, projectId: projectBinding.projectId } : {})
      }],
      objectTypes: [{
        ...objectType,
        interfaces: unique([...(objectType.interfaces ?? []), ontologyInterface.id])
      }]
    }
  };
}

export function removeInterfaceImplementationDraft({
  ontologyInterface,
  objectType,
  projectBinding
}: {
  ontologyInterface: OntologyInterface;
  objectType: ObjectType;
  projectBinding?: ProjectResourceBinding;
}): OntologyAuxiliaryResourceDraft {
  return {
    kind: "interface",
    id: `${ontologyInterface.id}:${objectType.id}:remove`,
    title: `${ontologyInterface.id} × ${objectType.id}`,
    payload: {
      interfaces: [{
        ...ontologyInterface,
        implementations: (ontologyInterface.implementations ?? []).filter((item) => item.objectTypeId !== objectType.id),
        implementedBy: ontologyInterface.implementedBy.filter((id) => id !== objectType.id),
        ...(projectBinding ? { projectBinding, projectId: projectBinding.projectId } : {})
      }],
      objectTypes: [{
        ...objectType,
        interfaces: (objectType.interfaces ?? []).filter((id) => id !== ontologyInterface.id)
      }]
    }
  };
}

export function interfaceImplementationFor(
  ontologyInterface: OntologyInterface,
  objectTypeId: string
): OntologyInterfaceImplementationDefinition {
  return ontologyInterface.implementations?.find((item) => item.objectTypeId === objectTypeId) ?? {
    objectTypeId,
    propertyMappings: [],
    linkTypeMappings: [],
    actionTypeMappings: []
  };
}

export function compatibleObjectProperties(
  objectType: ObjectType,
  requirement: OntologyInterfacePropertyRequirement,
  registry?: Pick<OntologyRegistryResponse, "sharedProperties" | "valueTypes">
) {
  const requirementValueTypeKnown = Boolean(requirement.valueTypeId
    && registry?.valueTypes?.some((valueType) => valueType.id === requirement.valueTypeId));
  const requirementSharedPropertyKnown = Boolean(requirement.sharedPropertyId
    && registry?.sharedProperties?.some((sharedProperty) => ontologySharedPropertyIdsEqual(sharedProperty.id, requirement.sharedPropertyId!)));
  return objectType.properties.filter((property) =>
    (!requirement.type || normalizedType(property.type) === normalizedType(requirement.type))
    && (!requirementValueTypeKnown || property.valueTypeId === requirement.valueTypeId
      || Boolean(property.sharedPropertyId && registry?.sharedProperties?.some((sharedProperty) =>
        ontologySharedPropertyIdsEqual(sharedProperty.id, property.sharedPropertyId!)
        && sharedProperty.valueTypeId === requirement.valueTypeId)))
    && (!requirementSharedPropertyKnown || Boolean(property.sharedPropertyId
      && canonicalOntologySharedPropertyId(property.sharedPropertyId) === canonicalOntologySharedPropertyId(requirement.sharedPropertyId!)))
  );
}

export function compatibleActionParameters(
  actionType: Pick<ActionType, "parameters">,
  constraint: OntologyInterfaceActionTypeConstraint["parameterConstraints"][number]
) {
  return (actionType.parameters ?? []).filter((parameter) =>
    Boolean(parameter.id.trim())
    && (!constraint.type || interfaceActionParameterTypesCompatible(parameter.type, constraint.type))
  );
}

function interfaceActionParameterTypesCompatible(actionType: unknown, constraintType: unknown): boolean {
  const action = normalizedType(actionType);
  const constraint = normalizedType(constraintType);
  if (action === constraint) return true;
  return action === "number" && [
    "number",
    "integer",
    "short",
    "long",
    "float",
    "double",
    "decimal"
  ].includes(constraint);
}

export function compatibleInterfaceLinks(
  objectType: ObjectType,
  constraint: OntologyInterfaceLinkTypeConstraint,
  registry: OntologyRegistryResponse
): LinkType[] {
  const targetIds = constraint.targetKind === "objectType"
    ? new Set([constraint.targetId])
    : new Set((registry.objectTypes ?? [])
      .filter((candidate) => candidate.interfaces?.includes(constraint.targetId)
        || registry.interfaces?.find((item) => item.id === constraint.targetId)?.implementedBy.includes(candidate.id))
      .map((candidate) => candidate.id));
  return (registry.links ?? []).filter((link) => {
    if (link.from === objectType.id && targetIds.has(link.to)) {
      return link.cardinality === constraint.cardinality;
    }
    if (link.to === objectType.id && targetIds.has(link.from)) {
      return reverseCardinality(link.cardinality) === constraint.cardinality;
    }
    return false;
  });
}

function reverseCardinality(cardinality: LinkType["cardinality"]): LinkType["cardinality"] {
  if (cardinality === "one_to_many") return "many_to_one";
  if (cardinality === "many_to_one") return "one_to_many";
  return cardinality;
}

export function interfaceImplementationComplete(
  contract: InterfaceContract,
  implementation: OntologyInterfaceImplementationDefinition
): boolean {
  if (!interfaceImplementationSelectionComplete(contract, implementation)) return false;
  const actions = new Map(
    implementation.actionTypeMappings
      .filter((mapping) => mapping.actionTypeId.trim())
      .map((mapping) => [mapping.constraintId, mapping])
  );
  return contract.actionTypeConstraints.every((item) => {
    const mapping = actions.get(item.id);
    if (!mapping) return !item.required;
    const parameters = new Set(
      mapping.parameterMappings
        .filter((parameter) => parameter.actionParameterId.trim())
        .map((parameter) => parameter.constraintParameterId)
    );
    return item.parameterConstraints.every((parameter) => !parameter.required || parameters.has(parameter.id));
  });
}

export function interfaceImplementationSelectionComplete(
  contract: InterfaceContract,
  implementation: OntologyInterfaceImplementationDefinition
): boolean {
  const properties = new Set(
    implementation.propertyMappings
      .filter((mapping) => mapping.objectPropertyId.trim())
      .map((mapping) => mapping.interfacePropertyId)
  );
  const links = new Set(
    implementation.linkTypeMappings
      .filter((mapping) => mapping.linkTypeId.trim())
      .map((mapping) => mapping.constraintId)
  );
  const actions = new Set(
    implementation.actionTypeMappings
      .filter((mapping) => mapping.actionTypeId.trim())
      .map((mapping) => mapping.constraintId)
  );
  return contract.propertyRequirements.every((item) => !item.required || properties.has(item.propertyId))
    && contract.linkTypeConstraints.every((item) => !item.required || links.has(item.id))
    && contract.actionTypeConstraints.every((item) => !item.required || actions.has(item.id));
}

export function interfaceCanExtend(
  candidateId: string,
  ontologyInterface: OntologyInterface,
  interfaces: OntologyInterface[]
): boolean {
  if (candidateId === ontologyInterface.id) return false;
  const visited = new Set<string>();
  const reachesCurrent = (interfaceId: string): boolean => {
    if (interfaceId === ontologyInterface.id) return true;
    if (visited.has(interfaceId)) return false;
    visited.add(interfaceId);
    const item = interfaces.find((candidate) => candidate.id === interfaceId);
    return (item?.extendsInterfaceIds ?? []).some(reachesCurrent);
  };
  return !reachesCurrent(candidateId);
}

export function interfaceObjectTypes(
  ontologyInterface: OntologyInterface,
  registry: OntologyRegistryResponse
): ObjectType[] {
  const ids = new Set(interfaceImplementationIds(ontologyInterface, registry));
  return (registry.objectTypes ?? []).filter((objectType) => ids.has(objectType.id));
}

function normalizedType(value: unknown): string {
  return normalizedOntologyPhysicalType(String(value ?? ""));
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

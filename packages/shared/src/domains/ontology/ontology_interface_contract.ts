import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceDefinition,
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition
} from "../../ontology.js";

export interface OntologyInterfaceContract {
  propertyIds: string[];
  propertyRequirements: OntologyInterfacePropertyRequirement[];
  linkTypeConstraints: OntologyInterfaceLinkTypeConstraint[];
  actionTypeConstraints: OntologyInterfaceActionTypeConstraint[];
}

export function ontologyInterfaceContract(
  root: OntologyInterfaceDefinition,
  interfaces: readonly OntologyInterfaceDefinition[]
): OntologyInterfaceContract {
  const propertyIds = new Set<string>();
  const properties = new Map<string, OntologyInterfacePropertyRequirement>();
  const links = new Map<string, OntologyInterfaceLinkTypeConstraint>();
  const actions = new Map<string, OntologyInterfaceActionTypeConstraint>();
  const visited = new Set<string>();
  const visit = (item: OntologyInterfaceDefinition) => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    for (const propertyId of item.propertyIds ?? []) propertyIds.add(propertyId);
    for (const property of item.propertyRequirements ?? []) {
      propertyIds.add(property.propertyId);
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
  visit(root);
  return {
    propertyIds: Array.from(propertyIds),
    propertyRequirements: Array.from(properties.values()),
    linkTypeConstraints: Array.from(links.values()),
    actionTypeConstraints: Array.from(actions.values())
  };
}

export function ontologyInterfacePropertyAllowsPrimaryKey(
  requirement: OntologyInterfacePropertyRequirement,
  propertyId: string,
  primaryKey: string | undefined
): boolean {
  if (requirement.primaryKeyConstraint === "required") return propertyId === primaryKey;
  if (requirement.primaryKeyConstraint === "forbidden") return propertyId !== primaryKey;
  return true;
}

export function ontologyInterfaceLinkTargetIds(
  constraint: OntologyInterfaceLinkTypeConstraint,
  objectTypes: readonly Pick<OntologyObjectTypeDefinition, "id" | "interfaces">[],
  interfaces: readonly OntologyInterfaceDefinition[]
): ReadonlySet<string> {
  if (constraint.targetKind === "objectType") return new Set([constraint.targetId]);
  const interfaceImplementers = new Set(interfaces.find((item) => item.id === constraint.targetId)?.implementedBy);
  return new Set(objectTypes
    .filter((candidate) => candidate.interfaces?.includes(constraint.targetId) || interfaceImplementers.has(candidate.id))
    .map((candidate) => candidate.id));
}

export function ontologyInterfaceLinkMatches(
  link: Pick<OntologyLinkDefinition, "from" | "to" | "cardinality">,
  objectTypeId: string,
  targetIds: ReadonlySet<string>,
  cardinality: OntologyInterfaceLinkTypeConstraint["cardinality"]
): boolean {
  return ontologyInterfaceLinkDirection(link, objectTypeId, targetIds, cardinality) !== undefined;
}

export function ontologyInterfaceLinkDirection(
  link: Pick<OntologyLinkDefinition, "from" | "to" | "cardinality">,
  objectTypeId: string,
  targetIds: ReadonlySet<string>,
  cardinality: OntologyInterfaceLinkTypeConstraint["cardinality"]
): "forward" | "reverse" | undefined {
  if (link.from === objectTypeId && targetIds.has(link.to) && link.cardinality === cardinality) return "forward";
  if (link.to === objectTypeId && targetIds.has(link.from) && reverseCardinality(link.cardinality) === cardinality) return "reverse";
  return undefined;
}

function reverseCardinality(cardinality: OntologyLinkDefinition["cardinality"]): OntologyLinkDefinition["cardinality"] {
  if (cardinality === "one_to_many") return "many_to_one";
  if (cardinality === "many_to_one") return "one_to_many";
  return cardinality;
}

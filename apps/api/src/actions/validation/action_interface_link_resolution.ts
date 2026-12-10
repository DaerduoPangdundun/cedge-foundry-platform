import type { ActionInterfaceExecutionResolution } from "#shared/actions";
import {
  ontologyInterfaceContract,
  ontologyInterfaceLinkDirection,
  type OntologyInterfaceDefinition,
  type OntologyLinkDefinition,
  type OntologyObjectTypeDefinition,
  type OntologyRegistryResponse
} from "#shared/ontology";

export type InterfaceActionLinkReference = Pick<ActionInterfaceExecutionResolution,
  "interfaceId" | "linkConstraintId" | "concreteObjectTypeId" | "concreteTargetObjectTypeId">;

export interface ResolvedInterfaceActionLink {
  link: OntologyLinkDefinition;
  direction: "forward" | "reverse";
}

export function objectTypeImplementsActionInterface(
  objectType: OntologyObjectTypeDefinition,
  ontologyInterface: OntologyInterfaceDefinition
): boolean {
  return ontologyInterface.implementedBy.includes(objectType.id) && objectType.interfaces?.includes(ontologyInterface.id) === true;
}

export function resolveInterfaceActionLinks(
  ontology: OntologyRegistryResponse,
  reference: InterfaceActionLinkReference
): { ok: true; links: ResolvedInterfaceActionLink[] } | { ok: false; error: string } {
  const ontologyInterface = ontology.interfaces?.find((item) => item.id === reference.interfaceId);
  const sourceType = ontology.objectTypes.find((item) => item.id === reference.concreteObjectTypeId);
  if (!ontologyInterface || !sourceType || !objectTypeImplementsActionInterface(sourceType, ontologyInterface)) {
    return { ok: false, error: `Object type '${reference.concreteObjectTypeId}' must implement '${reference.interfaceId}'.` };
  }
  const constraint = ontologyInterfaceContract(ontologyInterface, ontology.interfaces ?? []).linkTypeConstraints
    .find((item) => item.id === reference.linkConstraintId);
  if (!constraint) {
    return { ok: false, error: `Link constraint '${reference.linkConstraintId ?? ""}' is unavailable on '${ontologyInterface.id}'.` };
  }
  const targetType = ontology.objectTypes.find((item) => item.id === reference.concreteTargetObjectTypeId);
  if (!targetType) {
    return { ok: false, error: `Target object type '${reference.concreteTargetObjectTypeId}' is unavailable.` };
  }
  const targetInterface = constraint.targetKind === "interface"
    ? ontology.interfaces?.find((item) => item.id === constraint.targetId)
    : undefined;
  const targetMatches = constraint.targetKind === "objectType"
    ? targetType.id === constraint.targetId
    : targetInterface && objectTypeImplementsActionInterface(targetType, targetInterface);
  if (!targetMatches) {
    return { ok: false, error: `Target '${targetType.id}' does not satisfy link constraint '${constraint.id}' for '${constraint.targetId}'.` };
  }

  const implementation = ontologyInterface.implementations?.find((item) => item.objectTypeId === sourceType.id);
  const explicitMappings = implementation?.linkTypeMappings.filter((item) => item.constraintId === constraint.id);
  if (explicitMappings && explicitMappings.length > 1) {
    return { ok: false, error: `Object type '${sourceType.id}' maps link constraint '${constraint.id}' more than once.` };
  }
  const linkIds = new Set(explicitMappings
    ? explicitMappings.map((item) => item.linkTypeId)
    : constraint.fulfilledByLinkTypeIds);
  const targetIds = new Set([targetType.id]);
  const links: ResolvedInterfaceActionLink[] = [];
  for (const id of linkIds) {
    const matches = ontology.links.flatMap((link) => {
      if (!link.implemented || link.id !== id) return [];
      const direction = ontologyInterfaceLinkDirection(link, sourceType.id, targetIds, constraint.cardinality);
      return direction ? [{ link, direction }] : [];
    });
    if (matches.length > 1) return { ok: false, error: `Mapped link '${id}' is ambiguous in the project Ontology.` };
    if (matches[0]) links.push(matches[0]);
  }
  if (explicitMappings?.length && links.length !== 1) {
    return { ok: false, error: `Mapped link '${explicitMappings[0]!.linkTypeId}' is unavailable or incompatible with constraint '${constraint.id}'.` };
  }
  return { ok: true, links };
}

export function interfaceActionLinkBacking({ link, direction }: ResolvedInterfaceActionLink) {
  const mapping = link.backingObject;
  if (!mapping || mapping.fromProperty === mapping.toProperty) return undefined;
  return {
    linkTypeId: link.id,
    backingObjectTypeId: mapping.objectTypeId,
    sourcePropertyId: direction === "reverse" ? mapping.toProperty : mapping.fromProperty,
    targetPropertyId: direction === "reverse" ? mapping.fromProperty : mapping.toProperty
  };
}

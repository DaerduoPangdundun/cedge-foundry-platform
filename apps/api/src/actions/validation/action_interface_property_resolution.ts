import type { ActionInterfaceExecutionResolution } from "#shared/actions";
import {
  normalizedOntologyPhysicalType,
  ontologyInterfaceContract,
  ontologyInterfacePropertyAllowsPrimaryKey,
  ontologySharedPropertyIdsEqual,
  type OntologyInterfaceDefinition,
  type OntologyObjectTypeDefinition,
  type OntologyRegistryResponse
} from "#shared/ontology";

type PropertyMappings = ActionInterfaceExecutionResolution["propertyMappings"];

export function resolveInterfaceActionPropertyMappings(
  ontology: OntologyRegistryResponse,
  ontologyInterface: OntologyInterfaceDefinition,
  objectType: OntologyObjectTypeDefinition,
  propertyIds: readonly string[]
): { ok: true; mappings: PropertyMappings } | { ok: false; error: string } {
  const contract = ontologyInterfaceContract(ontologyInterface, ontology.interfaces ?? []);
  const declaredProperties = new Set(contract.propertyIds);
  const implementation = ontologyInterface.implementations?.find((item) => item.objectTypeId === objectType.id);
  const mappings: PropertyMappings = [];
  const writtenPropertyIds = new Set<string>();

  for (const propertyId of propertyIds) {
    if (!declaredProperties.has(propertyId)) {
      return { ok: false, error: `Property '${propertyId}' is not declared by interface '${ontologyInterface.id}'.` };
    }
    const requirement = contract.propertyRequirements.find((item) => item.propertyId === propertyId);
    const explicitMappings = implementation?.propertyMappings.filter((item) => item.interfacePropertyId === propertyId);
    if (explicitMappings && explicitMappings.length !== 1) {
      return { ok: false, error: `Interface property '${propertyId}' needs exactly one configured mapping on '${objectType.id}'.` };
    }
    const candidates = objectType.properties.filter((property) => explicitMappings
      ? property.id === explicitMappings[0]?.objectPropertyId
      : property.id === propertyId
        || ontologySharedPropertyIdsEqual(property.sharedPropertyId, requirement?.sharedPropertyId)
        || ontologySharedPropertyIdsEqual(property.sharedPropertyId, propertyId));
    const property = candidates[0];
    if (candidates.length !== 1 || !property) {
      return { ok: false, error: `Interface property '${propertyId}' must resolve to exactly one concrete property on '${objectType.id}'; found ${candidates.length}.` };
    }
    if (requirement) {
      const sharedProperty = ontology.sharedProperties?.find((item) => ontologySharedPropertyIdsEqual(item.id, property.sharedPropertyId));
      if ((requirement.type && normalizedOntologyPhysicalType(requirement.type) !== normalizedOntologyPhysicalType(property.type))
        || (requirement.sharedPropertyId && !ontologySharedPropertyIdsEqual(requirement.sharedPropertyId, property.sharedPropertyId))
        || (requirement.valueTypeId && requirement.valueTypeId !== (property.valueTypeId ?? sharedProperty?.valueTypeId))
        || !ontologyInterfacePropertyAllowsPrimaryKey(requirement, property.id, objectType.primaryKey)) {
        return { ok: false, error: `Interface property '${propertyId}' is incompatible with mapped property '${objectType.id}.${property.id}'.` };
      }
    }
    if (writtenPropertyIds.has(property.id)) {
      return { ok: false, error: `More than one Interface property writes '${objectType.id}.${property.id}'.` };
    }
    writtenPropertyIds.add(property.id);
    mappings.push({ interfacePropertyId: propertyId, objectPropertyId: property.id });
  }

  return { ok: true, mappings };
}

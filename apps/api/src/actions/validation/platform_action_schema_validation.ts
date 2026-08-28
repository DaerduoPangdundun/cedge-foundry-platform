import type { ActionStructFieldType, ActionTypeDefinition } from "#shared/actions";
import type {
  OntologyPropertyDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import {
  normalizedOntologyPhysicalType,
  ontologySharedPropertyIdsEqual
} from "#shared/ontology";
import type { PlatformActionRegistryValidationIssue } from "./platform_action_registry_validation.js";

export function validateActionParameterDefault(
  actionType: ActionTypeDefinition,
  parameterLabel: string,
  definition: ActionTypeDefinition["parameters"][number]["defaultValue"],
  parametersById: Map<string, ActionTypeDefinition["parameters"][number]>,
  objectTypePropertyIds: Map<string, Set<string>> | undefined,
  issues: PlatformActionRegistryValidationIssue[]
): void {
  if (definition?.kind !== "object_property") return;
  const sourceParameterId = definition.objectParameterId?.trim();
  const propertyId = definition.propertyId?.trim();
  const sourceParameter = sourceParameterId ? parametersById.get(sourceParameterId) : undefined;
  if (!sourceParameterId || !sourceParameter
    || (sourceParameter.type !== "object_ref" && sourceParameter.type !== "interface_ref")) {
    issues.push(schemaIssue(
      "parameters",
      sourceParameterId ?? parameterLabel,
      `ActionType ${actionType.id} parameter ${parameterLabel} object-property default must reference an object or interface parameter.`,
      actionType.id
    ));
    return;
  }
  if (!propertyId) {
    issues.push(schemaIssue(
      "parameters",
      parameterLabel,
      `ActionType ${actionType.id} parameter ${parameterLabel} object-property default is missing propertyId.`,
      actionType.id
    ));
    return;
  }
  if (sourceParameter.objectType
    && objectTypePropertyIds
    && !objectTypePropertyIds.get(sourceParameter.objectType)?.has(propertyId)) {
    issues.push(schemaIssue(
      "parameters",
      propertyId,
      `ActionType ${actionType.id} parameter ${parameterLabel} references unknown property ${sourceParameter.objectType}.${propertyId}.`,
      actionType.id
    ));
  }
}

const actionStructFieldTypes = new Set<ActionStructFieldType>([
  "boolean",
  "date",
  "double",
  "geopoint",
  "integer",
  "long",
  "string",
  "timestamp"
]);

export function actionStructTypesFromOntology(
  ontology: OntologyRegistryResponse
): Map<string, ReadonlyMap<string, string>> {
  const valueTypes = new Map((ontology.valueTypes ?? []).map((valueType) => [valueType.id, valueType]));
  const result = new Map<string, ReadonlyMap<string, string>>();
  for (const valueType of ontology.valueTypes ?? []) {
    if (normalizedOntologyPhysicalType(valueType.baseType) !== "struct") continue;
    const fields = new Map<string, string>();
    for (const constraint of valueType.constraintDefinitions ?? []) {
      if (constraint.kind !== "struct_fields") continue;
      for (const [fieldId, fieldValueTypeId] of Object.entries(constraint.fieldValueTypeIds ?? {})) {
        const fieldType = normalizedOntologyPhysicalType(
          valueTypes.get(fieldValueTypeId)?.baseType ?? fieldValueTypeId
        );
        fields.set(fieldId, fieldType);
      }
    }
    result.set(valueType.id, fields);
  }
  return result;
}

export function actionInterfacePropertiesFromOntology(
  ontology: OntologyRegistryResponse
): Map<string, OntologyPropertyDefinition[]> {
  return new Map((ontology.interfaces ?? []).map((ontologyInterface) => {
    const declaredImplementations = new Set(ontologyInterface.implementedBy);
    const implementations = ontology.objectTypes.filter((objectType) =>
      declaredImplementations.has(objectType.id)
      && objectType.interfaces?.includes(ontologyInterface.id)
    );
    const propertyIds = new Set([
      ...ontologyInterface.propertyIds,
      ...(ontologyInterface.propertyRequirements ?? []).map((requirement) => requirement.propertyId)
    ]);
    const properties = [...propertyIds].flatMap((propertyId) => {
      const requirement = ontologyInterface.propertyRequirements?.find((candidate) =>
        candidate.propertyId === propertyId
      );
      const concrete = implementations.map((objectType) => objectType.properties.filter((property) =>
        property.id === propertyId
        || ontologySharedPropertyIdsEqual(property.sharedPropertyId, requirement?.sharedPropertyId)
        || ontologySharedPropertyIdsEqual(property.sharedPropertyId, propertyId)
      ));
      if (!concrete.length || concrete.some((matches) => matches.length !== 1)) return [];
      const resolved = concrete.map((matches) => matches[0]!);
      const first = resolved[0]!;
      if (resolved.some((property) =>
        property.type !== first.type || property.structTypeId !== first.structTypeId
      )) return [];
      return [{
        ...first,
        id: propertyId
      }];
    });
    return [ontologyInterface.id, properties];
  }));
}

export function validateStructParameter(
  actionType: ActionTypeDefinition,
  parameter: ActionTypeDefinition["parameters"][number],
  structTypes: ReadonlyMap<string, ReadonlyMap<string, string>> | undefined,
  issues: PlatformActionRegistryValidationIssue[]
): void {
  if (parameter.type !== "struct") {
    if (parameter.structTypeId || parameter.structFields?.length) {
      issues.push(schemaIssue(
        "parameters",
        parameter.id,
        `ActionType ${actionType.id} non-struct parameter ${parameter.id} cannot define struct metadata.`,
        actionType.id
      ));
    }
    return;
  }
  if (!parameter.structTypeId?.trim() || !parameter.structFields?.length) {
    issues.push(schemaIssue(
      "parameters",
      parameter.id,
      `ActionType ${actionType.id} struct parameter ${parameter.id} requires a struct type and fields.`,
      actionType.id
    ));
    return;
  }
  const schema = structTypes?.get(parameter.structTypeId);
  if (structTypes && !schema) {
    issues.push(schemaIssue(
      "ontology",
      parameter.structTypeId,
      `ActionType ${actionType.id} struct parameter ${parameter.id} references unknown struct type ${parameter.structTypeId}.`,
      actionType.id
    ));
  }
  for (const duplicate of duplicateSchemaIds(parameter.structFields.map((field) => field.id))) {
    issues.push(schemaIssue(
      "parameters",
      duplicate,
      `ActionType ${actionType.id} struct parameter ${parameter.id} has duplicate field ${duplicate}.`,
      actionType.id
    ));
  }
  for (const field of parameter.structFields) {
    if (!field.id.trim() || !field.label.trim() || !actionStructFieldTypes.has(field.type)) {
      issues.push(schemaIssue(
        "parameters",
        field.id || parameter.id,
        `ActionType ${actionType.id} struct parameter ${parameter.id} has an invalid field definition.`,
        actionType.id
      ));
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
      issues.push(schemaIssue("parameters", field.id, `ActionType ${actionType.id} struct field ${field.id} has min greater than max.`, actionType.id));
    }
    if (field.minLength !== undefined && (!Number.isInteger(field.minLength) || field.minLength < 0)) {
      issues.push(schemaIssue("parameters", field.id, `ActionType ${actionType.id} struct field ${field.id} has invalid minLength.`, actionType.id));
    }
    if (field.maxLength !== undefined && (!Number.isInteger(field.maxLength) || field.maxLength < 0)) {
      issues.push(schemaIssue("parameters", field.id, `ActionType ${actionType.id} struct field ${field.id} has invalid maxLength.`, actionType.id));
    }
    if (field.minLength !== undefined && field.maxLength !== undefined && field.minLength > field.maxLength) {
      issues.push(schemaIssue("parameters", field.id, `ActionType ${actionType.id} struct field ${field.id} has minLength greater than maxLength.`, actionType.id));
    }
    if (field.pattern !== undefined) {
      try {
        new RegExp(field.pattern);
      } catch {
        issues.push(schemaIssue("parameters", field.id, `ActionType ${actionType.id} struct field ${field.id} has an invalid regular expression.`, actionType.id));
      }
    }
    const ontologyType = schema?.get(field.id);
    if (schema && ontologyType !== field.type) {
      issues.push(schemaIssue(
        "parameters",
        field.id,
        ontologyType
          ? `ActionType ${actionType.id} struct field ${field.id} type ${field.type} does not match Ontology type ${ontologyType}.`
          : `ActionType ${actionType.id} struct field ${field.id} is not defined by Ontology struct ${parameter.structTypeId}.`,
        actionType.id
      ));
    }
  }
  if (schema) {
    const configured = new Set(parameter.structFields.map((field) => field.id));
    for (const fieldId of schema.keys()) {
      if (!configured.has(fieldId)) {
        issues.push(schemaIssue(
          "parameters",
          fieldId,
          `ActionType ${actionType.id} struct parameter ${parameter.id} is missing Ontology field ${fieldId}.`,
          actionType.id
        ));
      }
    }
  }
}

export function validateStructPropertyMappings(
  actionType: ActionTypeDefinition,
  effect: ActionTypeDefinition["effects"][number],
  parametersById: ReadonlyMap<string, ActionTypeDefinition["parameters"][number]>,
  objectTypeProperties: ReadonlyMap<string, ReadonlyMap<string, OntologyPropertyDefinition>> | undefined,
  interfaceProperties: ReadonlyMap<string, ReadonlyMap<string, OntologyPropertyDefinition>> | undefined,
  structTypes: ReadonlyMap<string, ReadonlyMap<string, string>> | undefined,
  issues: PlatformActionRegistryValidationIssue[]
): void {
  const mappings = effect.propertyMappings ?? [];
  for (const duplicate of duplicateSchemaIds(mappings.map((mapping) => mapping.propertyId))) {
    issues.push(schemaIssue(
      "effects",
      duplicate,
      `ActionType ${actionType.id} effect ${effect.id} maps property ${duplicate} more than once.`,
      actionType.id
    ));
  }
  for (const mapping of mappings) {
    const property = objectTypeProperties?.get(effect.target)?.get(mapping.propertyId)
      ?? interfaceProperties?.get(effect.target)?.get(mapping.propertyId);
    const sourceParameter = mapping.value.source === "parameter" && mapping.value.parameterId
      ? parametersById.get(mapping.value.parameterId)
      : undefined;
    const fieldMappings = mapping.structFieldMappings ?? [];
    if (property?.type !== "struct") {
      if (fieldMappings.length || sourceParameter?.type === "struct") {
        issues.push(schemaIssue(
          "effects",
          mapping.propertyId,
          `ActionType ${actionType.id} struct parameters may map only to a consistent Struct property on the target object type or Interface.`,
          actionType.id
        ));
      }
      continue;
    }
    if (mapping.value.source !== "parameter" || sourceParameter?.type !== "struct") {
      issues.push(schemaIssue(
        "effects",
        mapping.propertyId,
        `ActionType ${actionType.id} struct property ${effect.target}.${mapping.propertyId} must map from exactly one struct parameter.`,
        actionType.id
      ));
      continue;
    }
    if (!property.structTypeId || sourceParameter.structTypeId !== property.structTypeId) {
      issues.push(schemaIssue(
        "effects",
        mapping.propertyId,
        `ActionType ${actionType.id} struct parameter ${sourceParameter.id} must use the same struct type as ${effect.target}.${mapping.propertyId}.`,
        actionType.id
      ));
      continue;
    }
    const schema = structTypes?.get(property.structTypeId);
    const parameterFields = new Set((sourceParameter.structFields ?? []).map((field) => field.id));
    const propertyFieldIds = fieldMappings.map((field) => field.propertyFieldId);
    const parameterFieldIds = fieldMappings.map((field) => field.parameterFieldId);
    const duplicatePropertyFields = duplicateSchemaIds(propertyFieldIds);
    const duplicateParameterFields = duplicateSchemaIds(parameterFieldIds);
    if (duplicatePropertyFields.length || duplicateParameterFields.length) {
      issues.push(schemaIssue(
        "effects",
        mapping.propertyId,
        `ActionType ${actionType.id} struct mapping for ${mapping.propertyId} must be one-to-one.`,
        actionType.id
      ));
    }
    for (const fieldMapping of fieldMappings) {
      if (!parameterFields.has(fieldMapping.parameterFieldId)
        || (schema && !schema.has(fieldMapping.propertyFieldId))) {
        issues.push(schemaIssue(
          "effects",
          mapping.propertyId,
          `ActionType ${actionType.id} struct mapping for ${mapping.propertyId} references an unknown field.`,
          actionType.id
        ));
      }
    }
    const completePropertyMapping = schema
      ? schema.size === new Set(propertyFieldIds).size
        && [...schema.keys()].every((fieldId) => propertyFieldIds.includes(fieldId))
      : fieldMappings.length > 0;
    const completeParameterMapping = parameterFields.size === new Set(parameterFieldIds).size
      && [...parameterFields].every((fieldId) => parameterFieldIds.includes(fieldId));
    if (!completePropertyMapping || !completeParameterMapping) {
      issues.push(schemaIssue(
        "effects",
        mapping.propertyId,
        `ActionType ${actionType.id} struct mapping for ${mapping.propertyId} must map every field exactly once.`,
        actionType.id
      ));
    }
  }
}

function schemaIssue(
  field: PlatformActionRegistryValidationIssue["field"],
  value: string,
  message: string,
  actionTypeId: string
): PlatformActionRegistryValidationIssue {
  return {
    severity: "error",
    field,
    value,
    actionTypeId,
    message
  };
}

function duplicateSchemaIds(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}

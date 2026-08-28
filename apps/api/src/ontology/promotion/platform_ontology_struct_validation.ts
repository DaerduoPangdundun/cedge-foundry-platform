import type {
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologySharedPropertyDefinition
} from "#shared/ontology";
import {
  canonicalOntologySharedPropertyId,
  normalizedOntologyPhysicalType,
  ontologyStructFieldTypes
} from "#shared/ontology";
import { duplicateIds, issue } from "./platform_ontology_promotion_validation_payload.js";
import type { PlatformOntologyPromotionValidationIssue } from "./platform_ontology_promotion_validation.js";

export function validateObjectStructProperty(
  objectType: OntologyObjectTypeDefinition,
  property: OntologyPropertyDefinition,
  sharedPropertiesById: ReadonlyMap<string, OntologySharedPropertyDefinition>,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const isStruct = property.type === "struct"
    || (property.type === "array" && property.arrayItemType === "struct");
  if (!isStruct) {
    if (property.structFields?.length) {
      issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} non-struct property ${property.id} cannot define struct fields.`));
    }
    return;
  }

  if (property.structTypeId) {
    issues.push(issue(
      "error",
      "properties",
      property.id,
      `Object type ${objectType.id} struct property ${property.id} uses retired structTypeId; define fields on the property instead.`
    ));
  }
  const fields = property.structFields ?? [];
  if (!fields.length) {
    issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} struct property ${property.id} requires at least one field.`));
  }
  for (const [label, values] of [
    ["id", fields.map((field) => field.id)],
    ["API name", fields.map((field) => field.apiName)],
    ["RID", fields.map((field) => field.rid).filter((rid): rid is string => Boolean(rid))]
  ] as const) {
    for (const duplicate of duplicateIds(values)) {
      issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} struct property ${property.id} has duplicate field ${label}: ${duplicate}`));
    }
  }
  for (const field of fields) {
    if (!ontologyStructFieldTypes.includes(field.type)) {
      issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} struct property ${property.id} field ${field.id} has unsupported type ${field.type}.`));
    }
    if (!field.sharedPropertyId) continue;
    const sharedField = sharedPropertiesById.get(canonicalOntologySharedPropertyId(field.sharedPropertyId));
    if (!sharedField) {
      issues.push(issue("error", "sharedProperties", field.sharedPropertyId, `Struct field ${objectType.id}.${property.id}.${field.id} references unknown shared property ${field.sharedPropertyId}.`));
    } else if (normalizedOntologyPhysicalType(sharedField.type) !== normalizedOntologyPhysicalType(field.type)) {
      issues.push(issue("error", "sharedProperties", sharedField.id, `Struct field ${objectType.id}.${property.id}.${field.id} type ${field.type} is incompatible with shared property ${sharedField.id} type ${sharedField.type}.`));
    }
  }
}

export function validateSharedStructProperty(
  sharedProperty: OntologySharedPropertyDefinition,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const fields = sharedProperty.structFields ?? [];
  if (normalizedOntologyPhysicalType(sharedProperty.type) !== "struct") {
    if (fields.length) {
      issues.push(issue("error", "sharedProperties", sharedProperty.id, `Non-struct shared property ${sharedProperty.id} cannot define struct fields.`));
    }
    return;
  }

  if (!fields.length) {
    issues.push(issue("error", "sharedProperties", sharedProperty.id, `Shared struct property ${sharedProperty.id} requires at least one field.`));
  }
  for (const [label, values] of [
    ["id", fields.map((field) => field.id)],
    ["API name", fields.map((field) => field.apiName)],
    ["RID", fields.map((field) => field.rid).filter((rid): rid is string => Boolean(rid))]
  ] as const) {
    for (const duplicate of duplicateIds(values)) {
      issues.push(issue("error", "sharedProperties", sharedProperty.id, `Shared struct property ${sharedProperty.id} has duplicate field ${label}: ${duplicate}`));
    }
  }
  for (const field of fields) {
    if (!ontologyStructFieldTypes.includes(field.type)) {
      issues.push(issue("error", "sharedProperties", sharedProperty.id, `Shared struct property ${sharedProperty.id} field ${field.id} has unsupported type ${field.type}.`));
    }
  }
}

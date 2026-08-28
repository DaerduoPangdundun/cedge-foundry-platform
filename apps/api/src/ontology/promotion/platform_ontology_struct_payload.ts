import { ontologyStructFieldTypes, type OntologyPropertyDefinition } from "#shared/ontology";
import type {
  OntologyProjectScopeFields,
  PlatformOntologyPromotionValidationIssue
} from "./platform_ontology_promotion_validation.js";
import { platformOntologyResourceIdentifier } from "./platform_ontology_resource_identity.js";
import { localizedText, recordArray, stringValue } from "./platform_ontology_payload_primitives.js";

export function normalizeStructFields(
  value: unknown,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string,
  propertyId: string,
  scope: OntologyProjectScopeFields
): NonNullable<OntologyPropertyDefinition["structFields"]> {
  const supportedTypes = new Set<string>(ontologyStructFieldTypes);
  return recordArray(value).flatMap((field, index) => {
    const id = stringValue(field.id) || stringValue(field.apiName);
    const apiName = stringValue(field.apiName) || id;
    const type = stringValue(field.type)?.toLowerCase();
    if (!id || !apiName || !type || !supportedTypes.has(type)) {
      issues.push({
        severity: "error",
        field: "properties",
        value: propertyId,
        message: `Object type ${objectTypeId} struct property ${propertyId} field ${index + 1} requires id, apiName, and a supported primitive field type.`
      });
      return [];
    }
    return [{
      id,
      apiName,
      rid: stringValue(field.rid) ?? platformOntologyResourceIdentifier({
        kind: "struct-field",
        id: apiName,
        objectTypeId: `${objectTypeId}.${propertyId}`,
        scope
      }),
      label: localizedText(field.label) ?? stringValue(field.name) ?? id,
      ...(localizedText(field.description) ? { description: localizedText(field.description) } : {}),
      type: type as NonNullable<OntologyPropertyDefinition["structFields"]>[number]["type"],
      ...(stringValue(field.sourceField) ? { sourceField: stringValue(field.sourceField) } : {}),
      ...(stringValue(field.sharedPropertyId) ? { sharedPropertyId: stringValue(field.sharedPropertyId) } : {}),
      ...(field.mainField === true ? { mainField: true } : {})
    }];
  });
}

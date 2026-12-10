import {
  ontologyValueTypeConstraintFingerprint,
  ontologyValueTypeVersionGreaterThan,
  type OntologyInterfaceDefinition,
  type OntologyObjectTypeDefinition,
  type OntologySharedPropertyDefinition,
  type OntologyValueTypeDefinition,
} from "#shared/ontology";
import { uniqueStrings } from "./platform_ontology_payload_primitives.js";
import type {
  PlatformOntologyDefinitions,
  PlatformOntologyPromotionApplyOptions,
  PlatformOntologyPromotionValidationIssue,
} from "./platform_ontology_promotion_contract.js";
import { issue } from "./platform_ontology_promotion_issues.js";
import { definitionScopesSame } from "./platform_ontology_promotion_validation_payload.js";

interface OntologyValueTypeConsumerDefinitions {
  objectTypes: OntologyObjectTypeDefinition[];
  sharedProperties: OntologySharedPropertyDefinition[];
  interfaces: OntologyInterfaceDefinition[];
}

export function previewOntologyValueTypeConsumers(values: string[], limit = 5): string {
  const visible = values.slice(0, limit);
  const remaining = values.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")}, +${remaining} more` : visible.join(", ");
}

export function ontologyValueTypeConsumerReferences(
  definitions: OntologyValueTypeConsumerDefinitions,
  valueTypeId: string,
  previous: OntologyValueTypeDefinition,
  next: OntologyValueTypeDefinition,
): string[] {
  return [...new Set([
    ...previous.usedByProperties,
    ...next.usedByProperties,
    ...definitions.objectTypes.flatMap((objectType) => objectType.properties
      .filter((property) => property.valueTypeId === valueTypeId)
      .map((property) => `${objectType.id}.${property.id}`)),
    ...definitions.sharedProperties
      .filter((property) => property.valueTypeId === valueTypeId)
      .map((property) => property.id),
    ...definitions.interfaces.flatMap((item) => (item.propertyRequirements ?? [])
      .filter((requirement) => requirement.valueTypeId === valueTypeId)
      .map((requirement) => `${item.id}.${requirement.propertyId}`)),
  ])];
}

export function validateValueTypeVersionChange(
  candidate: PlatformOntologyDefinitions,
  next: OntologyValueTypeDefinition,
  issues: PlatformOntologyPromotionValidationIssue[],
  publishedBaseline: PlatformOntologyPromotionApplyOptions["publishedValueTypeBaseline"]
): void {
  // Other workspace drafts can supply references, but they do not revise the published value type.
  const previous = (publishedBaseline ?? candidate).valueTypes.find((type) =>
    type.id === next.id && definitionScopesSame(type, next)
  );
  if (!previous) return;

  if (previous.baseType !== next.baseType) {
    issues.push(issue(
      "error",
      "valueTypes",
      next.id,
      `Value type ${next.id} base type is immutable. Create a new value type instead of changing ${previous.baseType} to ${next.baseType}.`
    ));
  }

  if (ontologyValueTypeConstraintFingerprint(previous) === ontologyValueTypeConstraintFingerprint(next)) return;

  const previousVersion = previous.version ?? "";
  const nextVersion = next.version ?? "";
  if (!ontologyValueTypeVersionGreaterThan(nextVersion, previousVersion)) {
    issues.push(issue(
      "error",
      "valueTypes",
      next.id,
      `Value type ${next.id} constraint changes must publish a newer version. Current version is ${previousVersion || "unset"}; draft version is ${nextVersion || "unset"}.`
    ));
  }

  const consumers = uniqueStrings([
    ...ontologyValueTypeConsumerReferences(candidate, next.id, previous, next),
    ...(publishedBaseline ? ontologyValueTypeConsumerReferences(publishedBaseline, next.id, previous, next) : [])
  ]);
  if (consumers.length) {
    issues.push(issue(
      "warning",
      "valueTypes",
      next.id,
      `Value type ${next.id} changes validation constraints while ${consumers.length} consumer reference(s) exist: ${previewOntologyValueTypeConsumers(consumers)}. Consider deprecating the current value type and creating a new one for breaking changes.`
    ));
  }
}

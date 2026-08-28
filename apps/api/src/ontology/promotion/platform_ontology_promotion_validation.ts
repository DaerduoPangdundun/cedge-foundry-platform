import type {
  LocalizedText,
  OntologyCodeRepositoryDefinition,
  OntologyDataSourceDefinition,
  OntologyGroupDefinition,
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyMirrorGovernanceMetadata,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyPropertyType,
  OntologyQueryPattern,
  OntologyRegistryResponse,
  OntologyResourceStatus,
  OntologySharedPropertyDefinition,
  OntologySourceMappingDefinition,
  OntologyValueTypeConstraintDefinition,
  OntologyValueTypeConstraintKind,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import {
  canonicalOntologyValueTypeConstraints,
  ontologyValueTypeConsumerReferences,
  ontologyValueTypeVersionGreaterThan,
  previewOntologyValueTypeConsumers,
} from "./platform_ontology_promotion_value_type_versions.js";
import {
  canonicalOntologySharedPropertyId,
  normalizedOntologyPhysicalType,
  ontologySharedPropertyIdsEqual,
  ontologyPropertyPrimaryKeyEligibility,
  ontologyPropertyTitleKeyEligibility,
  ontologyCanonicalPropertyTypes,
  ontologySupportedPropertyTypes
} from "#shared/ontology";
import {
  ontologyLinkReferencesObjectType,
  ontologyObjectTypeMatchesEndpoint,
  resolveOntologyObjectTypeEndpoint
} from "../registry/platform_ontology_endpoints.js";
import {
  isOntologyProjectDatasetDataSourceId,
  ontologyProjectDatasetDataSourceDefinition,
  parseOntologyProjectDatasetDataSourceId
} from "../registry/platform_ontology_dataset_sources.js";
import { deriveOntologyResources } from "../registry/ontology_resource_derivation.js";
import { validateOntologyLinkChangeImpactSnapshots } from "../change-impact/platform_ontology_link_change_impact_validation.js";
import { validateOntologyObjectSecurityPolicyConfiguration } from "../security/ontology_object_security_policy_validation.js";
import {
  definitionTenantProjectScopesSame,
  validateMultiDatasourceObjectTypes
} from "./platform_ontology_multi_datasource_validation.js";
import {
  validateObjectStructProperty,
  validateSharedStructProperty
} from "./platform_ontology_struct_validation.js";

import {
  absentDeletionIssue,
  dataSourceFromPayload,
  dedupePromotedIds,
  dedupedPromotedIds,
  definitionScopesSame,
  definitionSpaceId,
  developmentStatusValue,
  duplicateIds,
  formatValueTypeConstraint,
  groupFromPayload,
  implicitDataSourceDefinition,
  implicitDataSources,
  interfaceFromPayload,
  isImplicitDataSourceId,
  isRecord,
  issue,
  linkFromPayload,
  localizedText,
  mirrorGovernanceFromPayload,
  mirrorSchemaChangeFromPayload,
  normalizeInterfaceLinkTypeConstraints,
  normalizeInterfacePropertyRequirements,
  normalizeProperties,
  normalizeValueTypeConstraintDefinitions,
  numberValue,
  objectTypeFromPayload,
  ontologyCodeRepositoryFromPayload,
  ontologyCodeRepositoryImportsFromPayload,
  primitiveValue,
  projectDependencyScope,
  projectScopeFields,
  projectScopeMatches,
  projectScopesSame,
  queryPatternFromPayload,
  recordArray,
  recordImplicitDataSourceIds,
  resolveScopedOntologyObjectTypeEndpoint,
  resourceStatusValue,
  sharedPropertyFromPayload,
  sourceMappingFromPayload,
  stringArray,
  stringRecord,
  stringValue,
  uniqueStrings,
  upsertByScopedId,
  validationResult,
  valueTypeConstraintKindValue,
  valueTypeFromPayload,
  visibilityValue
} from "./platform_ontology_promotion_validation_payload.js";

export type PlatformOntologyPromotionDraftKind = "ontology_object_type" | "ontology";

export type PlatformOntologyPromotionValidationField =
  | "draft"
  | "objectTypes"
  | "links"
  | "dataSources"
  | "sourceMappings"
  | "queryPatterns"
  | "sharedProperties"
  | "groups"
  | "interfaces"
  | "valueTypes"
  | "ontologyCodeRepositories"
  | "properties"
  | "governance";

export interface PlatformOntologyPromotionDraft {
  draftId?: string;
  kind: PlatformOntologyPromotionDraftKind | string;
  payload: Record<string, unknown>;
}

export interface PlatformOntologyPromotionValidationIssue {
  severity: "error" | "warning";
  field: PlatformOntologyPromotionValidationField;
  value: string;
  message: string;
}

export interface PlatformOntologyPromotionValidationResult {
  ok: boolean;
  generatedAt: string;
  draftId?: string;
  draftKind: string;
  summary: {
    objectTypes: number;
    links: number;
    dataSources: number;
    sourceMappings: number;
    queryPatterns: number;
    sharedProperties: number;
    groups: number;
    interfaces: number;
    valueTypes: number;
    ontologyCodeRepositories: number;
    errors: number;
    warnings: number;
  };
  promoted: {
    objectTypeIds: string[];
    linkIds: string[];
    dataSourceIds: string[];
    sourceMappingIds: string[];
    queryPatternIds: string[];
    sharedPropertyIds: string[];
    groupIds: string[];
    interfaceIds: string[];
    valueTypeIds: string[];
    ontologyCodeRepositoryIds: string[];
  };
  issues: PlatformOntologyPromotionValidationIssue[];
}

export type PlatformOntologyDefinitions = {
  objectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
  dataSources: OntologyDataSourceDefinition[];
  sourceMappings?: OntologySourceMappingDefinition[];
  queryPatterns: OntologyQueryPattern[];
  sharedProperties: OntologySharedPropertyDefinition[];
  groups: OntologyGroupDefinition[];
  interfaces: OntologyInterfaceDefinition[];
  valueTypes: OntologyValueTypeDefinition[];
  ontologyCodeRepositories: OntologyCodeRepositoryDefinition[];
};

export type OntologyProjectScopeFields = {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
  };
};

type OntologyValueTypeScopeFields = OntologyProjectScopeFields & {
  spaceId?: string;
};

export type PlatformOntologyPromotionPromoted = PlatformOntologyPromotionValidationResult["promoted"];

export interface PlatformOntologyPromotionApplyOptions {
  existingObjectTypeIds?: Set<string>;
  warnOnExistingObjectTypes?: boolean;
}

function refreshImplicitDerivedInterfaces(
  candidate: PlatformOntologyDefinitions,
  activeOntology: OntologyRegistryResponse,
  promotedInterfaceIds: string[]
): void {
  const promotedIds = new Set(promotedInterfaceIds);
  const activeInterfaces = new Map((activeOntology.interfaces ?? []).map((item) => [item.id, item]));
  const activeDerived = deriveOntologyResources({
    ...activeOntology,
    interfaces: []
  }).interfaces;
  const implicitIds = new Set(activeDerived
    .filter((item) => !promotedIds.has(item.id)
      && JSON.stringify(activeInterfaces.get(item.id)) === JSON.stringify(item))
    .map((item) => item.id));
  const preserved = candidate.interfaces.filter((item) => !implicitIds.has(item.id));
  const preservedIds = new Set(preserved.map((item) => item.id));
  const refreshed = deriveOntologyResources({
    ...activeOntology,
    objectTypes: candidate.objectTypes,
    links: candidate.links,
    interfaces: []
  }).interfaces.filter((item) => !preservedIds.has(item.id) && !promotedIds.has(item.id));
  candidate.interfaces = [...preserved, ...refreshed];
}

const propertyTypes = new Set<OntologyPropertyType>(ontologySupportedPropertyTypes);

export function validatePlatformOntologyPromotion(
  draft: PlatformOntologyPromotionDraft,
  activeOntology: OntologyRegistryResponse,
  workspaceDrafts: PlatformOntologyPromotionDraft[] = []
): PlatformOntologyPromotionValidationResult {
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  issues.push(...validateOntologyLinkChangeImpactSnapshots(draft, activeOntology));
  const definitionSourceMigration = isOntologyDefinitionSourceRetirementDraft(draft)
    || isOntologyDefinitionSourceMergeDraft(draft)
    || isOntologySourceMappingReviewDraft(draft);
  const promoted = createPlatformOntologyPromotionPromoted();
  const candidate: PlatformOntologyDefinitions = {
    objectTypes: [...activeOntology.objectTypes],
    links: [...activeOntology.links],
    dataSources: [...activeOntology.dataSources],
    sourceMappings: [...(activeOntology.sourceMappings ?? [])],
    queryPatterns: [...activeOntology.queryPatterns],
    sharedProperties: [...(activeOntology.sharedProperties ?? [])],
    groups: [...(activeOntology.groups ?? [])],
    interfaces: [...(activeOntology.interfaces ?? [])],
    valueTypes: [...(activeOntology.valueTypes ?? [])],
    ontologyCodeRepositories: [...(activeOntology.ontologyCodeRepositories ?? [])]
  };

  for (const workspaceDraft of workspaceDrafts) {
    if (workspaceDraft.draftId && workspaceDraft.draftId === draft.draftId) continue;
    applyPlatformOntologyPromotionDraft(
      candidate,
      workspaceDraft,
      createPlatformOntologyPromotionPromoted(),
      [],
      {
        existingObjectTypeIds: new Set(activeOntology.objectTypes.map((item) => item.id)),
        warnOnExistingObjectTypes: false
      }
    );
  }

  const inheritedIssueKeys = new Set<string>();
  if (definitionSourceMigration) {
    const inheritedIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(candidate, inheritedIssues);
    inheritedIssues
      .filter((item) => item.severity === "error")
      .forEach((item) => inheritedIssueKeys.add(ontologyValidationIssueKey(item)));
  }

  applyPlatformOntologyPromotionDraft(candidate, draft, promoted, issues, {
    existingObjectTypeIds: new Set(activeOntology.objectTypes.map((item) => item.id)),
    warnOnExistingObjectTypes: true
  });

  refreshImplicitDerivedInterfaces(candidate, activeOntology, promoted.interfaceIds);

  validatePromotedCanonicalPropertyTypes(candidate, promoted, issues);

  validateOntologyDefinitions(candidate, issues, new Set([
    ...promoted.objectTypeIds,
    ...promoted.linkIds,
    ...promoted.dataSourceIds,
    ...promoted.sourceMappingIds,
    ...promoted.queryPatternIds,
    ...promoted.sharedPropertyIds,
    ...promoted.groupIds,
    ...promoted.interfaceIds,
    ...promoted.valueTypeIds,
    ...promoted.ontologyCodeRepositoryIds
  ]));

  if (definitionSourceMigration && inheritedIssueKeys.size) {
    for (let index = 0; index < issues.length; index += 1) {
      const current = issues[index];
      if (
        current?.severity === "error"
        && inheritedIssueKeys.has(ontologyValidationIssueKey(current))
      ) {
        issues[index] = {
          ...current,
          severity: "warning",
          message: `Inherited active ontology issue (does not block governed definition-source migration): ${current.message}`
        };
      }
    }
  }

  const candidateHasErrors = issues.some((item) => item.severity === "error");
  if (!activeOntology.configuration.validation.ok) {
    const inheritedSeverity = definitionSourceMigration || !candidateHasErrors ? "warning" : "error";
    const prefix = definitionSourceMigration
      ? "Inherited active ontology registry issue (does not block governed definition-source migration)"
      : inheritedSeverity === "warning"
        ? "Active ontology registry issue is absent from or governed by this candidate"
      : "Active ontology registry is invalid";
    issues.unshift(...activeOntology.configuration.validation.errors.map((message) =>
      issue(inheritedSeverity, "governance", activeOntology.version, `${prefix}: ${message}`)
    ));
  }

  return validationResult(draft, candidate, promoted, issues);
}

const canonicalPropertyTypes = new Set<string>(ontologyCanonicalPropertyTypes);

function validatePromotedCanonicalPropertyTypes(
  candidate: PlatformOntologyDefinitions,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const objectTypeIds = new Set(promoted.objectTypeIds);
  for (const objectType of candidate.objectTypes.filter((item) => objectTypeIds.has(item.id))) {
    for (const property of objectType.properties) {
      if (!canonicalPropertyTypes.has(property.type)) {
        issues.push(issue(
          "error",
          "properties",
          property.id,
          `Object type ${objectType.id} property ${property.id} uses retired type ${property.type}; migrate it to a canonical property type before publication.`
        ));
      }
      if (property.arrayItemType && !canonicalPropertyTypes.has(property.arrayItemType)) {
        issues.push(issue(
          "error",
          "properties",
          property.id,
          `Object type ${objectType.id} property ${property.id} uses retired array item type ${property.arrayItemType}.`
        ));
      }
    }
  }
  const sharedPropertyIds = new Set(promoted.sharedPropertyIds);
  for (const property of candidate.sharedProperties.filter((item) => sharedPropertyIds.has(item.id))) {
    if (!canonicalPropertyTypes.has(property.type)) {
      issues.push(issue("error", "properties", property.id, `Shared property ${property.id} uses retired type ${property.type}.`));
    }
  }
  const interfaceIds = new Set(promoted.interfaceIds);
  for (const ontologyInterface of candidate.interfaces.filter((item) => interfaceIds.has(item.id))) {
    for (const requirement of ontologyInterface.propertyRequirements ?? []) {
      if (requirement.type && !canonicalPropertyTypes.has(requirement.type)) {
        issues.push(issue("error", "properties", requirement.propertyId, `Interface ${ontologyInterface.id} property ${requirement.propertyId} uses retired type ${requirement.type}.`));
      }
    }
  }
  const valueTypeIds = new Set(promoted.valueTypeIds);
  for (const valueType of candidate.valueTypes.filter((item) => valueTypeIds.has(item.id))) {
    if (!canonicalPropertyTypes.has(valueType.baseType)) {
      issues.push(issue("error", "properties", valueType.id, `Value type ${valueType.id} uses retired base type ${valueType.baseType}.`));
    }
  }
}

function ontologyValidationIssueKey(item: PlatformOntologyPromotionValidationIssue): string {
  return [item.field, item.value, item.message].join("\u0000");
}

function isOntologyDefinitionSourceRetirementDraft(draft: PlatformOntologyPromotionDraft): boolean {
  if (
    draft.kind !== "ontology"
    || stringValue(draft.payload.cleanupMode) !== "retire_definition_source"
    || !isOntologyDefinitionDeletionPayload(draft.payload)
  ) {
    return false;
  }
  const objectTypes = recordArray(draft.payload.objectTypes);
  if (!objectTypes.length || objectTypes.some((item) => !isOntologyDefinitionDeletionPayload(item))) {
    return false;
  }
  return [
    "links",
    "dataSources",
    "sourceMappings",
    "queryPatterns",
    "sharedProperties",
    "groups",
    "interfaces",
    "valueTypes",
    "ontologyCodeRepositories"
  ].every((field) => recordArray(draft.payload[field]).length === 0);
}

function isOntologyDefinitionSourceMergeDraft(draft: PlatformOntologyPromotionDraft): boolean {
  if (
    draft.kind !== "ontology"
    || stringValue(draft.payload.cleanupMode) !== "merge_definition_source"
    || isOntologyDefinitionDeletionPayload(draft.payload)
  ) {
    return false;
  }
  const objectTypes = recordArray(draft.payload.objectTypes);
  if (!objectTypes.length || objectTypes.some((item) => {
    const scope = projectScopeFields(item, projectScopeFields(draft.payload));
    return isOntologyDefinitionDeletionPayload(item)
      || !scope.projectId
      || !scope.resourceId
      || !scope.resourceType;
  })) {
    return false;
  }
  return [
    "links",
    "dataSources",
    "sourceMappings",
    "queryPatterns",
    "sharedProperties",
    "groups",
    "interfaces",
    "valueTypes",
    "ontologyCodeRepositories"
  ].every((field) => recordArray(draft.payload[field]).length === 0);
}

function isOntologySourceMappingReviewDraft(draft: PlatformOntologyPromotionDraft): boolean {
  if (
    draft.kind !== "ontology"
    || stringValue(draft.payload.cleanupMode) !== "review_source_schema"
    || isOntologyDefinitionDeletionPayload(draft.payload)
  ) {
    return false;
  }
  const sourceMappings = recordArray(draft.payload.sourceMappings);
  if (!sourceMappings.length || sourceMappings.some((mapping) =>
    !stringValue(mapping.id)
    || stringValue(mapping.status) !== "mapped"
    || !stringValue(mapping.dataSourceId)
    || !stringValue(mapping.targetObjectTypeId)
    || !stringValue(mapping.fieldFingerprint)
    || recordArray(mapping.fields).length === 0
  )) {
    return false;
  }
  return [
    "objectTypes",
    "links",
    "dataSources",
    "queryPatterns",
    "sharedProperties",
    "groups",
    "interfaces",
    "valueTypes",
    "ontologyCodeRepositories"
  ].every((field) => recordArray(draft.payload[field]).length === 0);
}

export function validateOntologyDefinitions(
  definitions: PlatformOntologyDefinitions,
  issues: PlatformOntologyPromotionValidationIssue[],
  promotedIds: Set<string> = new Set()
): void {
  for (const [field, label, ids] of [
    ["objectTypes", "object type", scopedDuplicateIds(definitions.objectTypes)],
    ["links", "link", scopedDuplicateIds(definitions.links)],
    ["dataSources", "data source", scopedDuplicateIds(definitions.dataSources)],
    ["sourceMappings", "source mapping", scopedDuplicateIds(definitions.sourceMappings ?? [])],
    ["queryPatterns", "query pattern", scopedDuplicateIds(definitions.queryPatterns)],
    ["sharedProperties", "shared property", scopedDuplicateIds(definitions.sharedProperties)],
    ["groups", "group", scopedDuplicateIds(definitions.groups)],
    ["interfaces", "interface", scopedDuplicateIds(definitions.interfaces)],
    ["valueTypes", "value type", scopedDuplicateIds(definitions.valueTypes)],
    ["ontologyCodeRepositories", "Ontology as Code repository", scopedDuplicateIds(definitions.ontologyCodeRepositories)]
  ] as const) {
    for (const duplicate of ids) {
      issues.push(issue("error", field, duplicate, `Duplicate ontology ${label} id: ${duplicate}`));
    }
  }

  const linkIds = new Set(definitions.links.map((item) => item.id));
  const dataSourceIds = new Set(definitions.dataSources.map((item) => item.id));
  const sharedPropertyIds = new Set(definitions.sharedProperties.map((item) =>
    canonicalOntologySharedPropertyId(item.id)
  ));
  const sharedPropertiesById = new Map(definitions.sharedProperties.map((item) => [
    canonicalOntologySharedPropertyId(item.id),
    item
  ]));
  const valueTypeIds = new Set(definitions.valueTypes.map((item) => item.id));
  const valueTypesById = new Map(definitions.valueTypes.map((item) => [item.id, item]));
  const interfaceIds = new Set(definitions.interfaces.map((item) => item.id));
  const groupIds = new Set(definitions.groups.map((item) => item.id));
  const objectTypeIds = new Set(definitions.objectTypes.map((item) => item.id));
  const propertyRefs = new Set(definitions.objectTypes.flatMap((objectType) =>
    objectType.properties.map((property) => `${objectType.id}.${property.id}`)
  ));

  for (const objectType of definitions.objectTypes) {
    const promoted = promotedIds.has(objectType.id);
    const propertyIds = new Set(objectType.properties.map((property) => property.id));
    for (const securityIssue of validateOntologyObjectSecurityPolicyConfiguration(objectType)) {
      issues.push(issue("error", "objectTypes", objectType.id, securityIssue));
    }
    const searchAround = objectType.searchAround;
    const incomingMergeLinks = searchAround?.incomingLinkTypeIdsToMerge ?? [];
    const outgoingMergeLinks = searchAround?.outgoingLinkTypeIdsToMerge ?? [];
    if (!searchAround?.linkMergeAlways && (Boolean(incomingMergeLinks.length) !== Boolean(outgoingMergeLinks.length))) {
      issues.push(issue("error", "objectTypes", objectType.id,
        `Object type ${objectType.id} Search Around requires both incoming and outgoing links to merge.`));
    }
    for (const linkTypeId of [...incomingMergeLinks, ...outgoingMergeLinks]) {
      const link = definitions.links.find(
        (candidate) => candidate.id === linkTypeId && definitionTenantProjectScopesSame(candidate, objectType),
      );
      if (!link) {
        issues.push(issue("error", "objectTypes", objectType.id,
          `Object type ${objectType.id} Search Around references unknown link type: ${linkTypeId}.`));
        continue;
      }
      const from = resolveOntologyObjectTypeEndpoint(definitions.objectTypes, link.from);
      const to = resolveOntologyObjectTypeEndpoint(definitions.objectTypes, link.to);
      if (from?.id !== objectType.id && to?.id !== objectType.id) {
        issues.push(issue("error", "objectTypes", objectType.id,
          `Object type ${objectType.id} Search Around link ${linkTypeId} does not connect to the intermediary object type.`));
      }
    }
    if (objectType.developmentStatus === "deprecated") {
      const deadline = objectType.deprecation?.deadline;
      if (
        !objectType.deprecation
        || !localizedText(objectType.deprecation.reason)
        || !deadline
        || !Number.isFinite(new Date(deadline).getTime())
      ) {
        issues.push(issue("error", "objectTypes", objectType.id, `Deprecated object type ${objectType.id} requires a reason and a valid deprecation deadline.`));
      }
      const replacementId = objectType.deprecation?.replacementObjectTypeId;
      if (replacementId === objectType.id) {
        issues.push(issue("error", "objectTypes", objectType.id, `Deprecated object type ${objectType.id} cannot replace itself.`));
      } else if (replacementId && !objectTypeIds.has(replacementId)) {
        issues.push(issue("error", "objectTypes", objectType.id, `Deprecated object type ${objectType.id} references unknown replacement object type: ${replacementId}.`));
      }
    }
    if (!objectType.primaryKey) {
      issues.push(issue("error", "objectTypes", objectType.id, `Object type ${objectType.id} is missing primaryKey.`));
    } else if (promoted && objectType.properties.length && !propertyIds.has(objectType.primaryKey)) {
      issues.push(issue("error", "properties", objectType.primaryKey, `Object type ${objectType.id} primaryKey is not declared as a property.`));
    } else {
      const primaryProperty = objectType.properties.find((property) => property.id === objectType.primaryKey);
      const eligibility = primaryProperty ? ontologyPropertyPrimaryKeyEligibility(primaryProperty.type) : "valid";
      if (eligibility === "invalid") {
        issues.push(issue("error", "properties", objectType.primaryKey, `Object type ${objectType.id} property ${objectType.primaryKey} cannot be used as a primary key with type ${primaryProperty?.type}.`));
      } else if (eligibility === "discouraged") {
        issues.push(issue("warning", "properties", objectType.primaryKey, `Object type ${objectType.id} property ${objectType.primaryKey} uses discouraged primary key type ${primaryProperty?.type}.`));
      }
    }
    if (!objectType.displayField) {
      issues.push(issue("error", "objectTypes", objectType.id, `Object type ${objectType.id} is missing displayField.`));
    } else if (promoted && objectType.properties.length && !propertyIds.has(objectType.displayField)) {
      issues.push(issue("warning", "properties", objectType.displayField, `Object type ${objectType.id} displayField is not declared as a property.`));
    } else {
      const titleProperty = objectType.properties.find((property) => property.id === objectType.displayField);
      if (titleProperty && ontologyPropertyTitleKeyEligibility(titleProperty.type, titleProperty.arrayItemType) === "invalid") {
        issues.push(issue("error", "properties", objectType.displayField, `Object type ${objectType.id} property ${objectType.displayField} cannot be used as a title key with type ${titleProperty.type}.`));
      }
    }
    if (!objectType.properties.length) {
      issues.push(issue("error", "properties", objectType.id, `Object type ${objectType.id} has no properties.`));
    }
    for (const duplicate of duplicateIds(objectType.properties.map((property) => property.id))) {
      issues.push(issue("error", "properties", duplicate, `Object type ${objectType.id} has duplicate property id: ${duplicate}`));
    }
    for (const duplicate of duplicateIds(objectType.properties.map((property) => property.apiName?.trim() || property.id.trim()))) {
      issues.push(issue("error", "properties", duplicate, `Object type ${objectType.id} has duplicate property API name: ${duplicate}`));
    }
    for (const property of objectType.properties) {
      if (!propertyTypes.has(property.type)) {
        issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} property ${property.id} has unsupported type: ${property.type}`));
      }
      if (property.type === "enum" && !property.enumValues?.length) {
        issues.push(issue("warning", "properties", property.id, `Object type ${objectType.id} enum property ${property.id} has no enumValues.`));
      }
      if (property.type === "array") {
        const arrayItemType = property.arrayItemType as string | undefined;
        if (!arrayItemType) {
          issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} array property ${property.id} requires arrayItemType.`));
        } else if (arrayItemType === "vector" || arrayItemType === "time_series") {
          issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} array property ${property.id} cannot contain ${arrayItemType} values.`));
        }
      }
      validateObjectStructProperty(objectType, property, sharedPropertiesById, issues);
      if (property.type === "media_reference" && !property.mediaSourceRid) {
        issues.push(issue("error", "properties", property.id, `Object type ${objectType.id} media reference property ${property.id} requires mediaSourceRid.`));
      }
      if (property.valueTypeId && !valueTypeIds.has(property.valueTypeId)) {
        issues.push(issue("warning", "valueTypes", property.valueTypeId, `Object type ${objectType.id} property ${property.id} references unknown value type: ${property.valueTypeId}`));
      }
      const valueType = property.valueTypeId ? valueTypesById.get(property.valueTypeId) : undefined;
      if (
        valueType
        && normalizedOntologyPhysicalType(valueType.baseType) !== normalizedOntologyPhysicalType(property.type)
      ) {
        issues.push(issue(
          "error",
          "valueTypes",
          property.valueTypeId!,
          `Object type ${objectType.id} property ${property.id} type ${property.type} is incompatible with value type ${property.valueTypeId} base type ${valueType.baseType}.`
        ));
      }
      if (
        property.sharedPropertyId
        && !sharedPropertyIds.has(canonicalOntologySharedPropertyId(property.sharedPropertyId))
      ) {
        issues.push(issue("warning", "sharedProperties", property.sharedPropertyId, `Object type ${objectType.id} property ${property.id} references unknown shared property: ${property.sharedPropertyId}`));
      }
      const sharedProperty = property.sharedPropertyId
        ? sharedPropertiesById.get(canonicalOntologySharedPropertyId(property.sharedPropertyId))
        : undefined;
      if (
        sharedProperty
        && normalizedOntologyPhysicalType(sharedProperty.type) !== normalizedOntologyPhysicalType(property.type)
      ) {
        issues.push(issue(
          "error",
          "sharedProperties",
          sharedProperty.id,
          `Object type ${objectType.id} property ${property.id} type ${property.type} is incompatible with shared property ${sharedProperty.id} type ${sharedProperty.type}.`
        ));
      }
      if (
        sharedProperty?.valueTypeId
        && property.valueTypeId
        && sharedProperty.valueTypeId !== property.valueTypeId
      ) {
        issues.push(issue(
          "error",
          "valueTypes",
          property.valueTypeId,
          `Object type ${objectType.id} property ${property.id} value type ${property.valueTypeId} does not match shared property ${sharedProperty.id} value type ${sharedProperty.valueTypeId}.`
        ));
      }
    }
    for (const source of objectType.dataSources) {
      if (!dataSourceIds.has(source)) {
        issues.push(issue(promoted ? "error" : "warning", "dataSources", source, `Object type ${objectType.id} references unknown data source: ${source}`));
      }
    }
    for (const groupId of objectType.groups ?? []) {
      if (!groupIds.has(groupId)) {
        issues.push(issue("warning", "groups", groupId, `Object type ${objectType.id} references unknown group: ${groupId}`));
      }
    }
    for (const interfaceId of objectType.interfaces ?? []) {
      if (!interfaceIds.has(interfaceId)) {
        issues.push(issue("warning", "interfaces", interfaceId, `Object type ${objectType.id} references unknown interface: ${interfaceId}`));
      }
    }
  }

  for (const mapping of definitions.sourceMappings ?? []) {
    if (!dataSourceIds.has(mapping.dataSourceId)) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} references unknown data source: ${mapping.dataSourceId}`));
    }
    const target = mapping.targetObjectTypeId
      ? resolveOntologyObjectTypeEndpoint(definitions.objectTypes, mapping.targetObjectTypeId)
      : undefined;
    if ((mapping.status === "in_review" || mapping.status === "active") && !target) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} requires an existing target object type before promotion.`));
    }
    if (!mapping.fields.length) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} has no field mappings.`));
    }
    for (const duplicate of duplicateIds(mapping.fields.map((field) => field.sourceField))) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} has duplicate source field: ${duplicate}`));
    }
    for (const duplicate of duplicateIds(mapping.fields.flatMap((field) => field.targetPropertyId ? [field.targetPropertyId] : []))) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} maps target property more than once: ${duplicate}`));
    }
    if (target) {
      const targetPropertyIds = new Set(target.properties.map((property) => property.id));
      for (const field of mapping.fields) {
        if (field.targetPropertyId && !targetPropertyIds.has(field.targetPropertyId)) {
          issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} references unknown target property: ${field.targetPropertyId}`));
        }
      }
      const primaryKeySource = mapping.primaryKeyField
        ?? mapping.fields.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
      if (!primaryKeySource || !mapping.fields.some((field) => field.sourceField === primaryKeySource && field.targetPropertyId === target.primaryKey)) {
        issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} must map one source field to primary key ${target.primaryKey}.`));
      }
      const displaySource = mapping.displayField
        ?? mapping.fields.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
      if (!displaySource || !mapping.fields.some((field) => field.sourceField === displaySource && field.targetPropertyId === target.displayField)) {
        issues.push(issue("warning", "sourceMappings", mapping.id, `Source mapping ${mapping.id} does not map a display field to ${target.displayField}.`));
      }
    }
    if (mapping.mirrorGovernance?.schemaChange?.status === "changed") {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} has unreviewed schema drift.`));
    }
  }

  validateMultiDatasourceObjectTypes(definitions, issues);

  const linkSideApiNames = new Map<string, string>();
  for (const link of definitions.links) {
    const fromObjectType = resolveOntologyObjectTypeEndpoint(definitions.objectTypes, link.from);
    const toObjectType = resolveOntologyObjectTypeEndpoint(definitions.objectTypes, link.to);
    if (!fromObjectType) {
      issues.push(issue("error", "links", link.from, `Link ${link.id} references unknown from object type: ${link.from}`));
    }
    if (!toObjectType) {
      issues.push(issue("error", "links", link.to, `Link ${link.id} references unknown to object type: ${link.to}`));
    }
    const hasSourceProperty = Boolean(link.sourceProperty);
    const hasTargetProperty = Boolean(link.targetProperty);
    // Payload normalization assigns an explicit join method to newly promoted
    // links. Registry-native runtime/resolver links predate join mappings and
    // may still declare provenance data sources; provenance alone must not
    // reinterpret those links as dataset joins.
    const joinMethod = link.joinMethod ?? (hasSourceProperty && hasTargetProperty
      ? "foreign_key"
      : undefined);
    if (joinMethod === "property") {
      issues.push(issue(
        promotedIds.has(link.id) ? "error" : "warning",
        "links",
        link.id,
        `Link ${link.id} uses a legacy arbitrary-property relationship. New or updated Link Types must use a foreign key to a primary key, a join table dataset, or a backing object type.`
      ));
    }
    if ((joinMethod === "foreign_key" || joinMethod === "property") && (!hasSourceProperty || !hasTargetProperty)) {
      issues.push(issue("error", "links", link.id, `Link ${link.id} must define both source and target properties for a ${joinMethod} relationship.`));
    } else if ((joinMethod === "foreign_key" || joinMethod === "property") && fromObjectType && toObjectType) {
      const sourceProperty = fromObjectType.properties.find((property) => property.id === link.sourceProperty);
      const targetProperty = toObjectType.properties.find((property) => property.id === link.targetProperty);
      if (!sourceProperty) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} references unknown source property: ${link.sourceProperty}.`));
      }
      if (!targetProperty) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} references unknown target property: ${link.targetProperty}.`));
      }
      if (joinMethod === "foreign_key" && link.targetProperty !== toObjectType.primaryKey) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} target property must be the primary key ${toObjectType.primaryKey} of ${toObjectType.id}.`));
      }
      if (joinMethod === "foreign_key" && link.cardinality !== "one_to_one" && link.cardinality !== "many_to_one") {
        issues.push(issue("error", "links", link.id, `Link ${link.id} foreign-key relationship only supports one-to-one or many-to-one cardinality.`));
      }
      if (
        sourceProperty
        && targetProperty
        && normalizedOntologyPhysicalType(sourceProperty.type) !== normalizedOntologyPhysicalType(targetProperty.type)
      ) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} foreign-key property types must match.`));
      }
    }
    if (joinMethod === "dataset") {
      if (link.cardinality !== "many_to_many") {
        issues.push(issue("error", "links", link.id, `Link ${link.id} dataset relationship requires many-to-many cardinality.`));
      }
      if (link.dataSources.length !== 1) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} dataset relationship requires exactly one backing datasource.`));
      }
      const mapping = link.datasetJoin;
      if (!mapping?.dataSourceId || !mapping.fromColumn || !mapping.toColumn || !mapping.fromProperty || !mapping.toProperty) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} dataset relationship requires complete column and endpoint-property mappings.`));
      } else {
        if (!link.dataSources.includes(mapping.dataSourceId)) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} dataset mapping must reference its declared backing datasource.`));
        }
        if (mapping.fromColumn === mapping.toColumn) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} dataset relationship must use distinct source and target columns.`));
        }
        if (fromObjectType && mapping.fromProperty !== fromObjectType.primaryKey) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} dataset source property must be the primary key ${fromObjectType.primaryKey} of ${fromObjectType.id}.`));
        }
        if (toObjectType && mapping.toProperty !== toObjectType.primaryKey) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} dataset target property must be the primary key ${toObjectType.primaryKey} of ${toObjectType.id}.`));
        }
        if (mapping.generatedResource) {
          const binding = parseOntologyProjectDatasetDataSourceId(mapping.dataSourceId);
          const linkProjectId = link.projectBinding?.projectId ?? link.projectId;
          if (
            !mapping.generatedResource.projectId
            || !mapping.generatedResource.resourceId
            || !mapping.generatedResource.resourceName
          ) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} generated join table requires a complete project resource binding.`));
          }
          if (
            !binding
            || binding.projectId !== mapping.generatedResource.projectId
            || binding.resourceId !== mapping.generatedResource.resourceId
          ) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} generated join table must match its dataset datasource identity.`));
          }
          if (!linkProjectId || mapping.generatedResource.projectId !== linkProjectId) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} generated join table must be created in the link project.`));
          }
        }
      }
    }
    if (joinMethod === "object_type") {
      if (link.cardinality !== "many_to_many") {
        issues.push(issue("error", "links", link.id, `Link ${link.id} backing-object relationship requires many-to-many cardinality.`));
      }
      const mapping = link.backingObject;
      const backingObjectType = mapping
        ? resolveOntologyObjectTypeEndpoint(definitions.objectTypes, mapping.objectTypeId)
        : undefined;
      if (!mapping?.objectTypeId || !mapping.fromProperty || !mapping.toProperty) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} backing-object relationship requires an object type and two backing properties.`));
      } else if (!backingObjectType) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} references unknown backing object type: ${mapping.objectTypeId}.`));
      } else if (fromObjectType && toObjectType) {
        const fromPrimaryKey = fromObjectType.properties.find((property) => property.id === fromObjectType.primaryKey);
        const toPrimaryKey = toObjectType.properties.find((property) => property.id === toObjectType.primaryKey);
        const backingFromProperty = backingObjectType.properties.find((property) => property.id === mapping.fromProperty);
        const backingToProperty = backingObjectType.properties.find((property) => property.id === mapping.toProperty);
        if (backingObjectType.id === fromObjectType.id || backingObjectType.id === toObjectType.id) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} backing object type must be distinct from both endpoint object types.`));
        }
        if (!backingFromProperty || !backingToProperty) {
          issues.push(issue("error", "links", link.id, `Link ${link.id} references unknown backing-object properties.`));
        } else {
          if (backingFromProperty.id === backingToProperty.id) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} backing-object relationship must use two distinct properties.`));
          }
          if (
            fromPrimaryKey
            && normalizedOntologyPhysicalType(backingFromProperty.type) !== normalizedOntologyPhysicalType(fromPrimaryKey.type)
          ) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} backing source property type must match ${fromObjectType.id}.${fromObjectType.primaryKey}.`));
          }
          if (
            toPrimaryKey
            && normalizedOntologyPhysicalType(backingToProperty.type) !== normalizedOntologyPhysicalType(toPrimaryKey.type)
          ) {
            issues.push(issue("error", "links", link.id, `Link ${link.id} backing target property type must match ${toObjectType.id}.${toObjectType.primaryKey}.`));
          }
        }
      }
    }
    for (const source of link.dataSources) {
      if (!dataSourceIds.has(source)) {
        issues.push(issue(promotedIds.has(link.id) ? "error" : "warning", "dataSources", source, `Link ${link.id} references unknown data source: ${source}`));
      }
    }
    if (!link.fromSide || !link.toSide) {
      issues.push(issue(
        promotedIds.has(link.id) ? "error" : "warning",
        "links",
        link.id,
        `Link ${link.id} must define metadata for both bidirectional sides.`
      ));
    } else {
      if (link.fromSide.objectTypeId !== link.from || link.toSide.objectTypeId !== link.to) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} side object types must match its from/to endpoints.`));
      }
      if (
        (link.cardinality === "many_to_one" || link.cardinality === "many_to_many")
        && !link.fromSide.pluralDisplayName
      ) {
        issues.push(issue(promotedIds.has(link.id) ? "error" : "warning", "links", link.id, `Link ${link.id} from side requires a plural display name for many cardinality.`));
      }
      if (
        (link.cardinality === "one_to_many" || link.cardinality === "many_to_many")
        && !link.toSide.pluralDisplayName
      ) {
        issues.push(issue(promotedIds.has(link.id) ? "error" : "warning", "links", link.id, `Link ${link.id} to side requires a plural display name for many cardinality.`));
      }
      recordLinkSideApiName(linkSideApiNames, link, link.from, link.toSide.apiName, "to", issues);
      recordLinkSideApiName(linkSideApiNames, link, link.to, link.fromSide.apiName, "from", issues);
    }
  }

  for (const pattern of definitions.queryPatterns) {
    for (const objectType of pattern.startTypes) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectType)) {
        issues.push(issue("error", "queryPatterns", objectType, `Query pattern ${pattern.id} references unknown start type: ${objectType}`));
      }
    }
    for (const link of pattern.traverses) {
      if (!linkIds.has(link)) {
        issues.push(issue("error", "queryPatterns", link, `Query pattern ${pattern.id} references unknown link: ${link}`));
      }
    }
  }

  for (const sharedProperty of definitions.sharedProperties) {
    if (!sharedProperty.type) {
      issues.push(issue("error", "sharedProperties", sharedProperty.id, `Shared property ${sharedProperty.id} is missing type.`));
    }
    validateSharedStructProperty(sharedProperty, issues);
    if (sharedProperty.valueTypeId && !valueTypeIds.has(sharedProperty.valueTypeId)) {
      issues.push(issue("warning", "valueTypes", sharedProperty.valueTypeId, `Shared property ${sharedProperty.id} references unknown value type: ${sharedProperty.valueTypeId}`));
    }
    const sharedValueType = sharedProperty.valueTypeId
      ? valueTypesById.get(sharedProperty.valueTypeId)
      : undefined;
    if (
      sharedValueType
      && normalizedOntologyPhysicalType(sharedValueType.baseType) !== normalizedOntologyPhysicalType(sharedProperty.type)
    ) {
      issues.push(issue(
        "error",
        "valueTypes",
        sharedProperty.valueTypeId!,
        `Shared property ${sharedProperty.id} type ${sharedProperty.type} is incompatible with value type ${sharedProperty.valueTypeId} base type ${sharedValueType.baseType}.`
      ));
    }
    for (const objectTypeId of sharedProperty.objectTypeIds) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId)) {
        issues.push(issue("warning", "sharedProperties", sharedProperty.id, `Shared property ${sharedProperty.id} references unknown object type: ${objectTypeId}`));
      }
    }
  }

  for (const valueType of definitions.valueTypes) {
    const normalizedBaseType = normalizedOntologyPhysicalType(valueType.baseType);
    if (!valueType.apiName) {
      issues.push(issue("warning", "valueTypes", valueType.id, `Value type ${valueType.id} has no API name.`));
    }
    if (!propertyTypes.has(valueType.baseType as OntologyPropertyType)
      && !propertyTypes.has(normalizedBaseType as OntologyPropertyType)) {
      issues.push(issue("warning", "valueTypes", valueType.id, `Value type ${valueType.id} has non-standard base type: ${valueType.baseType}`));
    }
    for (const constraint of valueType.constraintDefinitions ?? []) {
      if ((constraint.kind === "rid" || constraint.kind === "uuid") && normalizedBaseType !== "string") {
        issues.push(issue(
          "warning",
          "valueTypes",
          valueType.id,
          `Value type ${valueType.id} ${constraint.kind} constraint is intended for string values, but its base type is ${valueType.baseType}.`
        ));
      }
      if (constraint.kind === "array_unique" && normalizedBaseType !== "array") {
        issues.push(issue(
          "warning",
          "valueTypes",
          valueType.id,
          `Value type ${valueType.id} array_unique constraint requires an array base type.`
        ));
      }
      if (constraint.kind === "array_nested") {
        if (normalizedBaseType !== "array") {
          issues.push(issue(
            "warning",
            "valueTypes",
            valueType.id,
            `Value type ${valueType.id} array_nested constraint requires an array base type.`
          ));
        }
        if (!constraint.nestedValueTypeId) {
          issues.push(issue(
            "warning",
            "valueTypes",
            valueType.id,
            `Value type ${valueType.id} array_nested constraint is missing nestedValueTypeId.`
          ));
        } else if (!valueTypeReferenceExists(constraint.nestedValueTypeId, valueTypeIds)) {
          issues.push(issue(
            "warning",
            "valueTypes",
            valueType.id,
            `Value type ${valueType.id} array_nested constraint references unknown value type: ${constraint.nestedValueTypeId}`
          ));
        }
      }
      if (constraint.kind === "struct_fields") {
        if (normalizedBaseType !== "struct") {
          issues.push(issue(
            "warning",
            "valueTypes",
            valueType.id,
            `Value type ${valueType.id} struct_fields constraint requires a struct base type.`
          ));
        }
        const fields = Object.entries(constraint.fieldValueTypeIds ?? {});
        if (!fields.length) {
          issues.push(issue(
            "warning",
            "valueTypes",
            valueType.id,
            `Value type ${valueType.id} struct_fields constraint has no fields.`
          ));
        }
        for (const [fieldId, fieldValueTypeId] of fields) {
          if (!fieldId.trim() || !fieldValueTypeReferenceExists(fieldValueTypeId, valueTypeIds)) {
            issues.push(issue(
              "warning",
              "valueTypes",
              valueType.id,
              `Value type ${valueType.id} struct field ${fieldId || "(missing)"} references unknown value type: ${fieldValueTypeId || "(missing)"}`
            ));
          }
        }
      }
    }
    for (const propertyRef of valueType.usedByProperties) {
      const [objectTypeId, propertyId] = propertyRef.split(".");
      const objectType = objectTypeId ? resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId) : undefined;
      if (objectType && propertyId && !objectType.properties.some((property) => property.id === propertyId)) {
        issues.push(issue("warning", "valueTypes", valueType.id, `Value type ${valueType.id} references unknown property: ${propertyRef}`));
      }
    }
  }

  validateValueTypeConstraintCycles(definitions.valueTypes, valueTypeIds, issues);

  for (const group of definitions.groups) {
    if (!group.objectTypeIds.length) {
      issues.push(issue("warning", "groups", group.id, `Group ${group.id} has no object types.`));
    }
    for (const objectTypeId of group.objectTypeIds) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId)) {
        issues.push(issue("warning", "groups", group.id, `Group ${group.id} references unknown object type: ${objectTypeId}`));
      }
    }
  }

  for (const item of definitions.interfaces) {
    const implementationIds = new Set([
      ...item.implementedBy,
      ...(item.implementations ?? []).map((implementation) => implementation.objectTypeId),
      ...definitions.objectTypes
        .filter((objectType) => objectType.interfaces?.includes(item.id))
        .map((objectType) => objectType.id)
    ]);
    const implementationLimit = item.searchable === false ? 1_000 : 50;
    if (implementationIds.size > implementationLimit) {
      issues.push(issue(
        "error",
        "interfaces",
        item.id,
        `Interface ${item.id} has ${implementationIds.size} implementing object types, exceeding the ${item.searchable === false ? "non-searchable" : "searchable"} limit of ${implementationLimit}.`
      ));
    }
    for (const duplicate of duplicateIds((item.propertyRequirements ?? []).map((property) => property.propertyId))) {
      issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} has duplicate property id: ${duplicate}`));
    }
    for (const duplicate of duplicateIds((item.propertyRequirements ?? []).map((property) =>
      property.apiName?.trim() || property.propertyId.trim()
    ))) {
      issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} has duplicate property API name: ${duplicate}`));
    }
    for (const baseInterfaceId of item.extendsInterfaceIds ?? []) {
      if (baseInterfaceId === item.id) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} cannot extend itself.`));
      } else if (!interfaceIds.has(baseInterfaceId)) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} extends unknown interface: ${baseInterfaceId}`));
      }
    }
    for (const propertyId of item.propertyIds) {
      if (!interfacePropertyReferenceExists(definitions, item.id, propertyId, propertyRefs)) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} references unknown property: ${propertyId}`));
      }
    }
    for (const requirement of item.propertyRequirements ?? []) {
      if (requirement.valueTypeId && !valueTypeIds.has(requirement.valueTypeId)) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} property ${requirement.propertyId} references unknown value type: ${requirement.valueTypeId}`));
      }
      if (
        requirement.sharedPropertyId
        && !definitions.sharedProperties.some((property) =>
          ontologySharedPropertyIdsEqual(property.id, requirement.sharedPropertyId)
        )
      ) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} property ${requirement.propertyId} references unknown shared property: ${requirement.sharedPropertyId}`));
      }
      const requirementValueType = requirement.valueTypeId
        ? valueTypesById.get(requirement.valueTypeId)
        : undefined;
      if (
        requirementValueType
        && requirement.type
        && normalizedOntologyPhysicalType(requirementValueType.baseType) !== normalizedOntologyPhysicalType(requirement.type)
      ) {
        issues.push(issue(
          "error",
          "interfaces",
          item.id,
          `Interface ${item.id} property ${requirement.propertyId} type ${requirement.type} is incompatible with value type ${requirement.valueTypeId} base type ${requirementValueType.baseType}.`
        ));
      }
      const requirementSharedProperty = requirement.sharedPropertyId
        ? sharedPropertiesById.get(canonicalOntologySharedPropertyId(requirement.sharedPropertyId))
        : undefined;
      if (
        requirementSharedProperty
        && requirement.type
        && normalizedOntologyPhysicalType(requirementSharedProperty.type) !== normalizedOntologyPhysicalType(requirement.type)
      ) {
        issues.push(issue(
          "error",
          "interfaces",
          item.id,
          `Interface ${item.id} property ${requirement.propertyId} type ${requirement.type} is incompatible with shared property ${requirementSharedProperty.id} type ${requirementSharedProperty.type}.`
        ));
      }
      if (
        requirementValueType
        && requirementSharedProperty?.valueTypeId
        && requirement.valueTypeId !== requirementSharedProperty.valueTypeId
      ) {
        issues.push(issue(
          "error",
          "interfaces",
          item.id,
          `Interface ${item.id} property ${requirement.propertyId} value type ${requirement.valueTypeId} does not match shared property ${requirementSharedProperty.id} value type ${requirementSharedProperty.valueTypeId}.`
        ));
      }
      if (
        requirement.type
        && !propertyTypes.has(requirement.type as OntologyPropertyType)
        && !propertyTypes.has(normalizedOntologyPhysicalType(requirement.type) as OntologyPropertyType)
      ) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} property ${requirement.propertyId} has unsupported type: ${requirement.type}`));
      }
    }
    for (const constraint of item.linkTypeConstraints ?? []) {
      if (constraint.targetKind === "objectType" && !resolveOntologyObjectTypeEndpoint(definitions.objectTypes, constraint.targetId)) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} link constraint references unknown object type: ${constraint.targetId}`));
      }
      if (constraint.targetKind === "interface" && !definitions.interfaces.some((candidate) => candidate.id === constraint.targetId)) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} link constraint references unknown interface: ${constraint.targetId}`));
      }
      for (const linkTypeId of constraint.fulfilledByLinkTypeIds) {
        if (!linkIds.has(linkTypeId)) {
          issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} link constraint references unknown link: ${linkTypeId}`));
        }
      }
    }
    for (const objectTypeId of item.implementedBy) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId)) {
        issues.push(issue("warning", "interfaces", item.id, `Interface ${item.id} implementation references unknown object type: ${objectTypeId}`));
      }
    }
    const contract = interfaceContractClosure(definitions.interfaces, item);
    for (const duplicate of duplicateIds((item.implementations ?? []).map((implementation) => implementation.objectTypeId))) {
      issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} has duplicate implementation for object type: ${duplicate}`));
    }
    for (const implementation of item.implementations ?? []) {
      const objectType = resolveOntologyObjectTypeEndpoint(definitions.objectTypes, implementation.objectTypeId);
      if (!objectType) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation references unknown object type: ${implementation.objectTypeId}`));
        continue;
      }
      const objectProperties = new Map(objectType.properties.map((property) => [property.id, property]));
      const propertyMappings = new Map(implementation.propertyMappings.map((mapping) => [mapping.interfacePropertyId, mapping.objectPropertyId]));
      for (const duplicate of duplicateIds(implementation.propertyMappings.map((mapping) => mapping.interfacePropertyId))) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps property ${duplicate} more than once.`));
      }
      for (const requirement of contract.propertyRequirements) {
        const objectPropertyId = propertyMappings.get(requirement.propertyId);
        if (requirement.required && !objectPropertyId) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} must map required property ${requirement.propertyId}.`));
          continue;
        }
        if (!objectPropertyId) continue;
        const objectProperty = objectProperties.get(objectPropertyId);
        if (!objectProperty) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps ${requirement.propertyId} to unknown property ${objectPropertyId}.`));
          continue;
        }
        if (
          requirement.type
          && normalizedOntologyPhysicalType(requirement.type) !== normalizedOntologyPhysicalType(objectProperty.type)
        ) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} property ${requirement.propertyId} type ${requirement.type} is incompatible with ${objectType.id}.${objectProperty.id} type ${objectProperty.type}.`));
        }
        const objectPropertySharedProperty = objectProperty.sharedPropertyId
          ? sharedPropertiesById.get(canonicalOntologySharedPropertyId(objectProperty.sharedPropertyId))
          : undefined;
        const objectPropertyValueTypeId = objectProperty.valueTypeId ?? objectPropertySharedProperty?.valueTypeId;
        if (requirement.valueTypeId && objectPropertyValueTypeId !== requirement.valueTypeId) {
          issues.push(issue(
            "error",
            "interfaces",
            item.id,
            `Interface ${item.id} implementation ${objectType.id} property ${requirement.propertyId} requires value type ${requirement.valueTypeId}, but ${objectType.id}.${objectProperty.id} provides ${objectPropertyValueTypeId ?? "none"}.`
          ));
        }
        if (
          requirement.sharedPropertyId
          && canonicalOntologySharedPropertyId(objectPropertySharedProperty?.id ?? objectProperty.sharedPropertyId ?? "")
            !== canonicalOntologySharedPropertyId(requirement.sharedPropertyId)
        ) {
          issues.push(issue(
            "error",
            "interfaces",
            item.id,
            `Interface ${item.id} implementation ${objectType.id} property ${requirement.propertyId} requires shared property ${requirement.sharedPropertyId}, but ${objectType.id}.${objectProperty.id} provides ${objectProperty.sharedPropertyId ?? "none"}.`
          ));
        }
      }
      const linkMappings = new Map(implementation.linkTypeMappings.map((mapping) => [mapping.constraintId, mapping.linkTypeId]));
      for (const constraint of contract.linkTypeConstraints) {
        const linkTypeId = linkMappings.get(constraint.id);
        if (constraint.required && !linkTypeId) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} must map required link constraint ${constraint.id}.`));
        } else if (linkTypeId && !linkIds.has(linkTypeId)) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps link constraint ${constraint.id} to unknown link ${linkTypeId}.`));
        }
      }
      const actionMappings = new Map(implementation.actionTypeMappings.map((mapping) => [mapping.constraintId, mapping]));
      for (const constraint of contract.actionTypeConstraints) {
        const actionMapping = actionMappings.get(constraint.id);
        if (constraint.required && !actionMapping) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} must map required action constraint ${constraint.id}.`));
          continue;
        }
        if (!actionMapping) continue;
        const parameterMappings = new Set(actionMapping.parameterMappings.map((mapping) => mapping.constraintParameterId));
        for (const parameter of constraint.parameterConstraints) {
          if (parameter.required && !parameterMappings.has(parameter.id)) {
            issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} action constraint ${constraint.id} requires parameter mapping ${parameter.id} for ${objectType.id}.`));
          }
        }
      }
    }
  }

  for (const item of definitions.interfaces) {
    if (interfaceExtensionCycle(definitions.interfaces, item.id)) {
      issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} participates in an extension cycle.`));
    }
  }

  for (const repository of definitions.ontologyCodeRepositories) {
    if (!repository.repositoryId) {
      issues.push(issue("warning", "ontologyCodeRepositories", repository.id, `Ontology as Code repository ${repository.id} has no repository id.`));
    }
    if (!repository.filePaths.length) {
      issues.push(issue("warning", "ontologyCodeRepositories", repository.id, `Ontology as Code repository ${repository.id} has no imported file paths.`));
    }
    for (const objectTypeId of repository.ontologyImports?.objectTypeIds ?? []) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId)) {
        issues.push(issue("warning", "ontologyCodeRepositories", repository.id, `Ontology as Code repository ${repository.id} imports unknown object type: ${objectTypeId}`));
      }
    }
    for (const linkTypeId of repository.ontologyImports?.linkTypeIds ?? []) {
      if (!linkIds.has(linkTypeId)) {
        issues.push(issue("warning", "ontologyCodeRepositories", repository.id, `Ontology as Code repository ${repository.id} imports unknown link: ${linkTypeId}`));
      }
    }
    for (const interfaceId of repository.ontologyImports?.interfaceIds ?? []) {
      if (!interfaceIds.has(interfaceId)) {
        issues.push(issue("warning", "ontologyCodeRepositories", repository.id, `Ontology as Code repository ${repository.id} imports unknown interface: ${interfaceId}`));
      }
    }
  }
}

function validateValueTypeConstraintCycles(
  valueTypes: OntologyValueTypeDefinition[],
  valueTypeIds: Set<string>,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const edges = new Map<string, string[]>();
  for (const valueType of valueTypes) {
    const references = (valueType.constraintDefinitions ?? []).flatMap((constraint) => {
      if (constraint.kind === "array_nested") {
        return constraint.nestedValueTypeId ? [constraint.nestedValueTypeId] : [];
      }
      if (constraint.kind === "struct_fields") {
        return Object.values(constraint.fieldValueTypeIds ?? {});
      }
      return [];
    });
    edges.set(valueType.id, [...new Set(references.filter((reference) => valueTypeIds.has(reference)))]);
  }

  const state = new Map<string, "visiting" | "visited">();
  const stack: string[] = [];
  const reported = new Set<string>();

  function visit(valueTypeId: string): void {
    const currentState = state.get(valueTypeId);
    if (currentState === "visited") return;
    if (currentState === "visiting") {
      const cycleStart = stack.indexOf(valueTypeId);
      const cycle = [...stack.slice(cycleStart), valueTypeId];
      const fingerprint = [...new Set(cycle)].sort().join("|");
      if (!reported.has(fingerprint)) {
        reported.add(fingerprint);
        issues.push(issue(
          "error",
          "valueTypes",
          valueTypeId,
          `Value type ${valueTypeId} has a recursive constraint cycle: ${cycle.join(" -> ")}.`
        ));
      }
      return;
    }
    state.set(valueTypeId, "visiting");
    stack.push(valueTypeId);
    for (const nextValueTypeId of edges.get(valueTypeId) ?? []) visit(nextValueTypeId);
    stack.pop();
    state.set(valueTypeId, "visited");
  }

  for (const valueType of valueTypes) visit(valueType.id);
}

function valueTypeReferenceExists(valueTypeId: string, valueTypeIds: Set<string>): boolean {
  return valueTypeIds.has(valueTypeId)
    || propertyTypes.has(valueTypeId as OntologyPropertyType)
    || valueTypeId.startsWith("type:");
}

function fieldValueTypeReferenceExists(valueTypeId: string, valueTypeIds: Set<string>): boolean {
  return valueTypeReferenceExists(valueTypeId, valueTypeIds);
}

function recordLinkSideApiName(
  seen: Map<string, string>,
  link: OntologyLinkDefinition,
  traversedFromObjectTypeId: string,
  apiName: string,
  side: "from" | "to",
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const projectId = link.projectId ?? link.projectBinding?.projectId ?? "";
  const resourceId = link.resourceId ?? link.projectBinding?.resourceId ?? "";
  const key = [projectId, resourceId, traversedFromObjectTypeId, apiName].join("\u0000");
  const previousLinkId = seen.get(key);
  if (previousLinkId && previousLinkId !== link.id) {
    issues.push(issue(
      "error",
      "links",
      link.id,
      `Link ${link.id} ${side}-side API name ${apiName} conflicts with link ${previousLinkId} when traversing from ${traversedFromObjectTypeId}.`
    ));
    return;
  }
  seen.set(key, link.id);
}

function interfacePropertyReferenceExists(
  definitions: PlatformOntologyDefinitions,
  interfaceId: string,
  propertyId: string,
  propertyRefs: Set<string>
): boolean {
  if (propertyRefs.has(propertyId)) return true;
  if (definitions.sharedProperties.some((property) => property.id === propertyId)) return true;
  if (definitions.interfaces.some((item) =>
    item.id === interfaceId
    && (item.propertyRequirements ?? []).some((property) => property.propertyId === propertyId)
  )) return true;
  if (propertyId.includes(".")) return false;
  return definitions.objectTypes
    .filter((objectType) =>
      objectType.interfaces?.includes(interfaceId)
      || definitions.interfaces.some((item) => item.id === interfaceId && item.implementedBy.includes(objectType.id))
    )
    .some((objectType) => objectType.properties.some((property) => property.id === propertyId));
}

function interfaceContractClosure(
  interfaces: OntologyInterfaceDefinition[],
  root: OntologyInterfaceDefinition
): {
  propertyRequirements: NonNullable<OntologyInterfaceDefinition["propertyRequirements"]>;
  linkTypeConstraints: NonNullable<OntologyInterfaceDefinition["linkTypeConstraints"]>;
  actionTypeConstraints: NonNullable<OntologyInterfaceDefinition["actionTypeConstraints"]>;
} {
  const propertyRequirements = new Map<string, NonNullable<OntologyInterfaceDefinition["propertyRequirements"]>[number]>();
  const linkTypeConstraints = new Map<string, NonNullable<OntologyInterfaceDefinition["linkTypeConstraints"]>[number]>();
  const actionTypeConstraints = new Map<string, NonNullable<OntologyInterfaceDefinition["actionTypeConstraints"]>[number]>();
  const visited = new Set<string>();
  const visit = (item: OntologyInterfaceDefinition) => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    for (const property of item.propertyRequirements ?? []) {
      if (!propertyRequirements.has(property.propertyId)) propertyRequirements.set(property.propertyId, property);
    }
    for (const constraint of item.linkTypeConstraints ?? []) {
      if (!linkTypeConstraints.has(constraint.id)) linkTypeConstraints.set(constraint.id, constraint);
    }
    for (const constraint of item.actionTypeConstraints ?? []) {
      if (!actionTypeConstraints.has(constraint.id)) actionTypeConstraints.set(constraint.id, constraint);
    }
    for (const baseId of item.extendsInterfaceIds ?? []) {
      const base = interfaces.find((candidate) => candidate.id === baseId);
      if (base) visit(base);
    }
  };
  visit(root);
  return {
    propertyRequirements: Array.from(propertyRequirements.values()),
    linkTypeConstraints: Array.from(linkTypeConstraints.values()),
    actionTypeConstraints: Array.from(actionTypeConstraints.values())
  };
}

function interfaceExtensionCycle(interfaces: OntologyInterfaceDefinition[], rootId: string): boolean {
  const active = new Set<string>();
  const complete = new Set<string>();
  const visit = (interfaceId: string): boolean => {
    if (active.has(interfaceId)) return true;
    if (complete.has(interfaceId)) return false;
    active.add(interfaceId);
    const item = interfaces.find((candidate) => candidate.id === interfaceId);
    for (const baseId of item?.extendsInterfaceIds ?? []) {
      if (visit(baseId)) return true;
    }
    active.delete(interfaceId);
    complete.add(interfaceId);
    return false;
  };
  return visit(rootId);
}

function scopedDuplicateIds(items: Array<{ id: string }>): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (!item.id) continue;
    const key = scopedDefinitionKey(item);
    if (seen.has(key)) duplicates.add(item.id);
    seen.add(key);
  }
  return Array.from(duplicates);
}

function scopedDefinitionKey(item: { id: string }): string {
  const spaceId = definitionSpaceId(item);
  if (spaceId) return [item.id, "space", spaceId].join("\u0000");
  const scope = isRecord(item) ? projectScopeFields(item) : {};
  return [
    item.id,
    scope.projectId ?? "",
    scope.resourceId ?? "",
    scope.resourceType ?? ""
  ].join("\u0000");
}

export function applyPlatformOntologyPromotionDraft(
  definitions: PlatformOntologyDefinitions,
  draft: PlatformOntologyPromotionDraft,
  promoted: PlatformOntologyPromotionPromoted = createPlatformOntologyPromotionPromoted(),
  issues: PlatformOntologyPromotionValidationIssue[] = [],
  options: PlatformOntologyPromotionApplyOptions = {}
): PlatformOntologyPromotionPromoted {
  if (draft.kind === "ontology_object_type") {
    const objectType = objectTypeFromPayload(draft.payload, issues);
    if (objectType) {
      upsertByScopedId(definitions.objectTypes, objectType);
      promoted.objectTypeIds.push(objectType.id);
      recordImplicitDataSourceIds(objectType.dataSources, promoted);
      for (const dataSource of implicitDataSources(objectType.dataSources, definitions.dataSources)) {
        definitions.dataSources.push(dataSource);
        promoted.dataSourceIds.push(dataSource.id);
      }
      if (options.warnOnExistingObjectTypes && options.existingObjectTypeIds?.has(objectType.id)) {
        issues.push(issue("warning", "objectTypes", objectType.id, `Object type ${objectType.id} already exists and will be promoted as an overlay patch.`));
      }
    }
  } else if (draft.kind === "ontology") {
    mergeOntologyPayload(draft.payload, definitions, promoted, issues);
  } else {
    issues.push(issue("warning", "draft", String(draft.kind), `Draft kind ${draft.kind} has no ontology promotion validation rules.`));
  }
  dedupePromotedIds(promoted);
  return promoted;
}

export function createPlatformOntologyPromotionPromoted(): PlatformOntologyPromotionPromoted {
  return {
    objectTypeIds: [],
    linkIds: [],
    dataSourceIds: [],
    sourceMappingIds: [],
    queryPatternIds: [],
    sharedPropertyIds: [],
    groupIds: [],
    interfaceIds: [],
    valueTypeIds: [],
    ontologyCodeRepositoryIds: []
  };
}

function mergeOntologyPayload(
  payload: Record<string, unknown>,
  candidate: PlatformOntologyDefinitions,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const payloadScope = projectScopeFields(payload);
  const topLevelDeletedObjectTypeIds = new Set(deletedObjectTypeIds(payload));
  const topLevelDeletedLinkIds = new Set(deletedDefinitionIds(payload, "links", "linkIds", "link"));
  const topLevelDeletedQueryPatternIds = new Set(deletedDefinitionIds(payload, "queryPatterns", "queryPatternIds", "queryPattern"));
  const topLevelDeletedSharedPropertyIds = new Set(deletedDefinitionIds(payload, "sharedProperties", "sharedPropertyIds", "sharedProperty"));
  const topLevelDeletedGroupIds = new Set(deletedDefinitionIds(payload, "groups", "groupIds", "group"));
  const topLevelDeletedInterfaceIds = new Set(deletedDefinitionIds(payload, "interfaces", "interfaceIds", "interface"));
  const topLevelDeletedValueTypeIds = new Set(deletedDefinitionIds(payload, "valueTypes", "valueTypeIds", "valueType"));
  const topLevelDeletedOntologyCodeRepositoryIds = new Set(deletedDefinitionIds(
    payload,
    "ontologyCodeRepositories",
    "ontologyCodeRepositoryIds",
    "ontologyCodeRepository"
  ));
  for (const objectTypeId of topLevelDeletedObjectTypeIds) {
    deleteObjectTypeDefinition(candidate, objectTypeId, promoted, issues, payloadScope);
  }
  for (const linkId of topLevelDeletedLinkIds) {
    deleteLinkDefinition(candidate, linkId, promoted, issues, payloadScope);
  }
  for (const queryPatternId of topLevelDeletedQueryPatternIds) {
    deleteQueryPatternDefinition(candidate, queryPatternId, promoted, issues, payloadScope);
  }
  for (const sharedPropertyId of topLevelDeletedSharedPropertyIds) {
    deleteSharedPropertyDefinition(candidate, sharedPropertyId, promoted, issues, payloadScope);
  }
  for (const groupId of topLevelDeletedGroupIds) {
    deleteGroupDefinition(candidate, groupId, promoted, issues, payloadScope);
  }
  for (const interfaceId of topLevelDeletedInterfaceIds) {
    deleteInterfaceDefinition(candidate, interfaceId, promoted, issues, payloadScope);
  }
  for (const valueTypeId of topLevelDeletedValueTypeIds) {
    deleteValueTypeDefinition(candidate, valueTypeId, promoted, issues, valueTypeScopeFields(payload, payloadScope));
  }
  for (const repositoryId of topLevelDeletedOntologyCodeRepositoryIds) {
    deleteOntologyCodeRepositoryDefinition(candidate, repositoryId, promoted, issues, payloadScope);
  }
  for (const dataSource of recordArray(payload.dataSources)) {
    const normalized = dataSourceFromPayload(dataSource, issues);
    if (!normalized) continue;
    upsertByScopedId(candidate.dataSources, normalized);
    promoted.dataSourceIds.push(normalized.id);
  }
  for (const sourceMappingPayload of recordArray(payload.sourceMappings)) {
    const mapping = sourceMappingFromPayload(sourceMappingPayload, issues);
    if (!mapping) continue;
    candidate.sourceMappings ??= [];
    upsertByScopedId(candidate.sourceMappings, mapping);
    promoted.sourceMappingIds.push(mapping.id);
  }
  for (const objectTypePayload of recordArray(payload.objectTypes)) {
    if (isObjectTypeDeletionPayload(objectTypePayload)) {
      const objectTypeId = stringValue(objectTypePayload.id);
      if (!objectTypeId) {
        issues.push(issue("error", "objectTypes", "", "Object type id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedObjectTypeIds.has(objectTypeId)) continue;
      deleteObjectTypeDefinition(candidate, objectTypeId, promoted, issues, projectScopeFields(objectTypePayload, payloadScope));
      continue;
    }
    const objectType = objectTypeFromPayload(objectTypePayload, issues);
    if (!objectType) continue;
    upsertByScopedId(candidate.objectTypes, objectType);
    promoted.objectTypeIds.push(objectType.id);
    recordImplicitDataSourceIds(objectType.dataSources, promoted);
    for (const dataSource of implicitDataSources(objectType.dataSources, candidate.dataSources)) {
      candidate.dataSources.push(dataSource);
      promoted.dataSourceIds.push(dataSource.id);
    }
  }
  for (const linkPayload of recordArray(payload.links)) {
    if (isOntologyDefinitionDeletionPayload(linkPayload)) {
      const linkId = stringValue(linkPayload.id);
      if (!linkId) {
        issues.push(issue("error", "links", "", "Link id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedLinkIds.has(linkId)) continue;
      deleteLinkDefinition(candidate, linkId, promoted, issues, projectScopeFields(linkPayload, payloadScope));
      continue;
    }
    const link = linkFromPayload(linkPayload, issues);
    if (!link) continue;
    upsertByScopedId(candidate.links, link);
    promoted.linkIds.push(link.id);
    recordImplicitDataSourceIds(link.dataSources, promoted);
    for (const dataSource of implicitDataSources(link.dataSources, candidate.dataSources)) {
      candidate.dataSources.push(dataSource);
      promoted.dataSourceIds.push(dataSource.id);
    }
  }
  for (const patternPayload of recordArray(payload.queryPatterns)) {
    if (isOntologyDefinitionDeletionPayload(patternPayload)) {
      const patternId = stringValue(patternPayload.id);
      if (!patternId) {
        issues.push(issue("error", "queryPatterns", "", "Query pattern id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedQueryPatternIds.has(patternId)) continue;
      deleteQueryPatternDefinition(candidate, patternId, promoted, issues, projectScopeFields(patternPayload, payloadScope));
      continue;
    }
    const pattern = queryPatternFromPayload(patternPayload, issues);
    if (!pattern) continue;
    upsertByScopedId(candidate.queryPatterns, pattern);
    promoted.queryPatternIds.push(pattern.id);
  }
  for (const sharedPropertyPayload of recordArray(payload.sharedProperties)) {
    if (isOntologyDefinitionDeletionPayload(sharedPropertyPayload)) {
      const sharedPropertyId = stringValue(sharedPropertyPayload.id);
      if (!sharedPropertyId) {
        issues.push(issue("error", "sharedProperties", "", "Shared property id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedSharedPropertyIds.has(sharedPropertyId)) continue;
      deleteSharedPropertyDefinition(candidate, sharedPropertyId, promoted, issues, projectScopeFields(sharedPropertyPayload, payloadScope));
      continue;
    }
    const sharedProperty = sharedPropertyFromPayload(sharedPropertyPayload, issues);
    if (!sharedProperty) continue;
    upsertByScopedId(candidate.sharedProperties, sharedProperty);
    promoted.sharedPropertyIds.push(sharedProperty.id);
  }
  for (const groupPayload of recordArray(payload.groups)) {
    if (isOntologyDefinitionDeletionPayload(groupPayload)) {
      const groupId = stringValue(groupPayload.id);
      if (!groupId) {
        issues.push(issue("error", "groups", "", "Group id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedGroupIds.has(groupId)) continue;
      deleteGroupDefinition(candidate, groupId, promoted, issues, projectScopeFields(groupPayload, payloadScope));
      continue;
    }
    const group = groupFromPayload(groupPayload, issues);
    if (!group) continue;
    upsertByScopedId(candidate.groups, group);
    promoted.groupIds.push(group.id);
  }
  for (const interfacePayload of recordArray(payload.interfaces)) {
    if (isOntologyDefinitionDeletionPayload(interfacePayload)) {
      const interfaceId = stringValue(interfacePayload.id);
      if (!interfaceId) {
        issues.push(issue("error", "interfaces", "", "Interface id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedInterfaceIds.has(interfaceId)) continue;
      deleteInterfaceDefinition(candidate, interfaceId, promoted, issues, projectScopeFields(interfacePayload, payloadScope));
      continue;
    }
    const item = interfaceFromPayload(interfacePayload, issues);
    if (!item) continue;
    upsertByScopedId(candidate.interfaces, item);
    promoted.interfaceIds.push(item.id);
  }
  for (const valueTypePayload of recordArray(payload.valueTypes)) {
    if (isOntologyDefinitionDeletionPayload(valueTypePayload)) {
      const valueTypeId = stringValue(valueTypePayload.id);
      if (!valueTypeId) {
        issues.push(issue("error", "valueTypes", "", "Value type id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedValueTypeIds.has(valueTypeId)) continue;
      deleteValueTypeDefinition(candidate, valueTypeId, promoted, issues, valueTypeScopeFields(valueTypePayload, valueTypeScopeFields(payload, payloadScope)));
      continue;
    }
    const valueType = valueTypeFromPayload(valueTypePayload, issues);
    if (!valueType) continue;
    validateValueTypeVersionChange(candidate, valueType, issues);
    upsertByScopedId(candidate.valueTypes, valueType);
    promoted.valueTypeIds.push(valueType.id);
  }
  for (const repositoryPayload of recordArray(payload.ontologyCodeRepositories)) {
    if (isOntologyDefinitionDeletionPayload(repositoryPayload)) {
      const repositoryId = stringValue(repositoryPayload.id);
      if (!repositoryId) {
        issues.push(issue("error", "ontologyCodeRepositories", "", "Ontology as Code repository id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedOntologyCodeRepositoryIds.has(repositoryId)) continue;
      deleteOntologyCodeRepositoryDefinition(candidate, repositoryId, promoted, issues, projectScopeFields(repositoryPayload, payloadScope));
      continue;
    }
    const repository = ontologyCodeRepositoryFromPayload(repositoryPayload, issues);
    if (!repository) continue;
    upsertByScopedId(candidate.ontologyCodeRepositories, repository);
    promoted.ontologyCodeRepositoryIds.push(repository.id);
  }
  if (!hasPromotedOntologyDefinitions(promoted)) {
    issues.push(issue("warning", "draft", "ontology", "Ontology draft contains no objectTypes, links, dataSources, sourceMappings, queryPatterns, sharedProperties, groups, interfaces, valueTypes, or ontologyCodeRepositories to promote."));
  }
}

function hasPromotedOntologyDefinitions(promoted: PlatformOntologyPromotionPromoted): boolean {
  return Boolean(
    promoted.objectTypeIds.length ||
    promoted.linkIds.length ||
    promoted.dataSourceIds.length ||
    promoted.sourceMappingIds.length ||
    promoted.queryPatternIds.length ||
    promoted.sharedPropertyIds.length ||
    promoted.groupIds.length ||
    promoted.interfaceIds.length ||
    promoted.valueTypeIds.length ||
    promoted.ontologyCodeRepositoryIds.length
  );
}

function deletedObjectTypeIds(payload: Record<string, unknown>): string[] {
  const deletions: Record<string, unknown> = isRecord(payload.deletions) ? payload.deletions : {};
  return uniqueStrings([
    ...stringArray(payload.deletedObjectTypes),
    ...stringArray(payload.deletedObjectTypeIds),
    ...stringArray(payload.removeObjectTypes),
    ...stringArray(deletions.objectTypes),
    ...stringArray(deletions.objectTypeIds),
    ...recordArray(deletions.objectTypes).map((item) => stringValue(item.id) ?? "")
  ]);
}

function deletedDefinitionIds(
  payload: Record<string, unknown>,
  collectionKey: string,
  idCollectionKey: string,
  singularKey: string
): string[] {
  const deletions: Record<string, unknown> = isRecord(payload.deletions) ? payload.deletions : {};
  const deletedCollectionKey = `deleted${upperFirst(collectionKey)}`;
  const deletedIdCollectionKey = `deleted${upperFirst(idCollectionKey)}`;
  const removeCollectionKey = `remove${upperFirst(collectionKey)}`;
  return uniqueStrings([
    ...stringArray(payload[deletedCollectionKey]),
    ...stringArray(payload[deletedIdCollectionKey]),
    ...stringArray(payload[removeCollectionKey]),
    ...stringArray(deletions[collectionKey]),
    ...stringArray(deletions[idCollectionKey]),
    ...recordArray(deletions[collectionKey]).map((item) => stringValue(item.id) ?? ""),
    ...recordArray(deletions[singularKey]).map((item) => stringValue(item.id) ?? "")
  ]);
}

function isObjectTypeDeletionPayload(payload: Record<string, unknown>): boolean {
  return isOntologyDefinitionDeletionPayload(payload);
}

function isOntologyDefinitionDeletionPayload(payload: Record<string, unknown>): boolean {
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return payload.deleted === true
    || payload.delete === true
    || payload.remove === true
    || operation === "delete"
    || operation === "remove"
    || operation === "deleted";
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function deleteObjectTypeDefinition(
  candidate: PlatformOntologyDefinitions,
  objectTypeId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const targetObjectType = resolveScopedOntologyObjectTypeEndpoint(candidate.objectTypes, objectTypeId, scope);
  const deletedObjectTypeId = targetObjectType?.id ?? objectTypeId;
  const targetScope = targetObjectType && isRecord(targetObjectType)
    ? projectScopeFields(targetObjectType, scope)
    : scope;
  const beforeObjectTypes = candidate.objectTypes.length;
  candidate.objectTypes = candidate.objectTypes.filter((objectType) =>
    !ontologyObjectTypeMatchesEndpoint(objectType, deletedObjectTypeId)
      || (targetScope.projectId
        ? !projectScopesSame(objectType, targetScope)
        : !projectScopeMatches(objectType, targetScope))
  );
  if (candidate.objectTypes.length === beforeObjectTypes) {
    const scopeSuffix = scope.projectId ? ` in project ${scope.projectId}` : "";
    issues.push(issue("warning", "objectTypes", objectTypeId, `Object type ${objectTypeId} is already absent from the active ontology${scopeSuffix}.`));
  }

  const dependencyScope = projectDependencyScope(targetScope);
  const removedLinkIds = new Set<string>();
  candidate.links = candidate.links.filter((link) => {
    const remove = targetObjectType
      ? ontologyLinkReferencesObjectType(targetObjectType, link)
      : link.from === objectTypeId || link.to === objectTypeId;
    const removeInScope = remove && dependencyScopeMatches(link, dependencyScope);
    if (removeInScope) removedLinkIds.add(link.id);
    return !removeInScope;
  });

  const removedQueryPatternIds = new Set<string>();
  candidate.queryPatterns = candidate.queryPatterns.filter((pattern) => {
    const startsAtDeletedObject = targetObjectType
      ? pattern.startTypes.some((startType) => ontologyObjectTypeMatchesEndpoint(targetObjectType, startType))
      : pattern.startTypes.includes(objectTypeId);
    const remove = startsAtDeletedObject || pattern.traverses.some((linkId) => removedLinkIds.has(linkId));
    const removeInScope = remove && dependencyScopeMatches(pattern, dependencyScope);
    if (removeInScope) removedQueryPatternIds.add(pattern.id);
    return !removeInScope;
  });

  if (removedLinkIds.size || removedQueryPatternIds.size) {
    issues.push(issue(
      "warning",
      "objectTypes",
      deletedObjectTypeId,
      `Deleting object type ${deletedObjectTypeId} will remove ${removedLinkIds.size} related link(s) and ${removedQueryPatternIds.size} related query pattern(s).`
    ));
  }

  promoted.objectTypeIds.push(deletedObjectTypeId);
  promoted.linkIds.push(...removedLinkIds);
  promoted.queryPatternIds.push(...removedQueryPatternIds);
}

function dependencyScopeMatches(value: unknown, scope: OntologyProjectScopeFields): boolean {
  if (!scope.projectId) return true;
  if (!projectScopeMatches(value, scope)) return false;
  const valueScope = isRecord(value) ? projectScopeFields(value) : {};
  return (valueScope.resourceId ?? "") === (scope.resourceId ?? "");
}

function deleteLinkDefinition(
  candidate: PlatformOntologyDefinitions,
  linkId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.links, linkId, scope);
  candidate.links = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("links", "Link", linkId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedQueryPatternIds = new Set<string>();
  candidate.queryPatterns = candidate.queryPatterns.map((pattern) => {
    if (!projectScopeMatches(pattern, dependencyScope) || !pattern.traverses.includes(linkId)) return pattern;
    affectedQueryPatternIds.add(pattern.id);
    return {
      ...pattern,
      traverses: pattern.traverses.filter((item) => item !== linkId)
    };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope) || !item.linkTypeConstraints?.length) return item;
    const linkTypeConstraints = item.linkTypeConstraints.map((constraint) => ({
      ...constraint,
      fulfilledByLinkTypeIds: constraint.fulfilledByLinkTypeIds.filter((item) => item !== linkId)
    }));
    if (JSON.stringify(linkTypeConstraints) === JSON.stringify(item.linkTypeConstraints)) return item;
    affectedInterfaceIds.add(item.id);
    return { ...item, linkTypeConstraints };
  });

  promoted.linkIds.push(linkId);
  promoted.queryPatternIds.push(...affectedQueryPatternIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function deleteQueryPatternDefinition(
  candidate: PlatformOntologyDefinitions,
  queryPatternId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.queryPatterns, queryPatternId, scope);
  candidate.queryPatterns = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("queryPatterns", "Query pattern", queryPatternId, scope));
  }
  promoted.queryPatternIds.push(queryPatternId);
}

function deleteSharedPropertyDefinition(
  candidate: PlatformOntologyDefinitions,
  sharedPropertyId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.sharedProperties, sharedPropertyId, scope);
  candidate.sharedProperties = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("sharedProperties", "Shared property", sharedPropertyId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope)) return objectType;
    let changed = false;
    const properties = objectType.properties.map((property) => {
      if (!ontologySharedPropertyIdsEqual(property.sharedPropertyId, sharedPropertyId)) return property;
      changed = true;
      const { sharedPropertyId: _sharedPropertyId, ...next } = property;
      return next;
    });
    if (!changed) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return { ...objectType, properties };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope)) return item;
    const propertyIds = item.propertyIds.filter((propertyId) =>
      !ontologySharedPropertyIdsEqual(propertyId, sharedPropertyId)
    );
    const propertyRequirements = (item.propertyRequirements ?? []).map((requirement) => {
      if (!ontologySharedPropertyIdsEqual(requirement.sharedPropertyId, sharedPropertyId)) return requirement;
      const { sharedPropertyId: _sharedPropertyId, ...next } = requirement;
      return next;
    });
    if (propertyIds.length === item.propertyIds.length && JSON.stringify(propertyRequirements) === JSON.stringify(item.propertyRequirements ?? [])) {
      return item;
    }
    affectedInterfaceIds.add(item.id);
    return {
      ...item,
      propertyIds,
      ...(item.propertyRequirements ? { propertyRequirements } : {})
    };
  });

  promoted.sharedPropertyIds.push(sharedPropertyId);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function deleteGroupDefinition(
  candidate: PlatformOntologyDefinitions,
  groupId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.groups, groupId, scope);
  candidate.groups = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("groups", "Group", groupId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope) || !objectType.groups?.includes(groupId)) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return {
      ...objectType,
      groups: objectType.groups.filter((item) => item !== groupId)
    };
  });

  promoted.groupIds.push(groupId);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
}

function deleteInterfaceDefinition(
  candidate: PlatformOntologyDefinitions,
  interfaceId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.interfaces, interfaceId, scope);
  candidate.interfaces = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("interfaces", "Interface", interfaceId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope) || !objectType.interfaces?.includes(interfaceId)) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return {
      ...objectType,
      interfaces: objectType.interfaces.filter((item) => item !== interfaceId)
    };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope)) return item;
    const extendsInterfaceIds = (item.extendsInterfaceIds ?? []).filter((item) => item !== interfaceId);
    const linkTypeConstraints = (item.linkTypeConstraints ?? []).filter((constraint) =>
      constraint.targetKind !== "interface" || constraint.targetId !== interfaceId
    );
    if (
      extendsInterfaceIds.length === (item.extendsInterfaceIds ?? []).length &&
      linkTypeConstraints.length === (item.linkTypeConstraints ?? []).length
    ) {
      return item;
    }
    affectedInterfaceIds.add(item.id);
    return {
      ...item,
      ...(item.extendsInterfaceIds ? { extendsInterfaceIds } : {}),
      ...(item.linkTypeConstraints ? { linkTypeConstraints } : {})
    };
  });

  promoted.interfaceIds.push(interfaceId, ...affectedInterfaceIds);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
}

function deleteValueTypeDefinition(
  candidate: PlatformOntologyDefinitions,
  valueTypeId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyValueTypeScopeFields = {}
): void {
  const removed = removeValueTypeDefinitions(candidate.valueTypes, valueTypeId, scope);
  candidate.valueTypes = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("valueTypes", "Value type", valueTypeId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope)) return objectType;
    let changed = false;
    const properties = objectType.properties.map((property) => {
      if (property.valueTypeId !== valueTypeId) return property;
      changed = true;
      const { valueTypeId: _valueTypeId, ...next } = property;
      return next;
    });
    if (!changed) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return { ...objectType, properties };
  });

  const affectedSharedPropertyIds = new Set<string>();
  candidate.sharedProperties = candidate.sharedProperties.map((property) => {
    if (!projectScopeMatches(property, dependencyScope) || property.valueTypeId !== valueTypeId) return property;
    affectedSharedPropertyIds.add(property.id);
    const { valueTypeId: _valueTypeId, ...next } = property;
    return next;
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope) || !item.propertyRequirements?.length) return item;
    const propertyRequirements = item.propertyRequirements.map((requirement) => {
      if (requirement.valueTypeId !== valueTypeId) return requirement;
      const { valueTypeId: _valueTypeId, ...next } = requirement;
      return next;
    });
    if (JSON.stringify(propertyRequirements) === JSON.stringify(item.propertyRequirements)) return item;
    affectedInterfaceIds.add(item.id);
    return { ...item, propertyRequirements };
  });

  promoted.valueTypeIds.push(valueTypeId);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
  promoted.sharedPropertyIds.push(...affectedSharedPropertyIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function validateValueTypeVersionChange(
  candidate: PlatformOntologyDefinitions,
  next: OntologyValueTypeDefinition,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  const previous = findScopedDefinition(candidate.valueTypes, next);
  if (!previous) return;

  if (previous.baseType !== next.baseType) {
    issues.push(issue(
      "error",
      "valueTypes",
      next.id,
      `Value type ${next.id} base type is immutable. Create a new value type instead of changing ${previous.baseType} to ${next.baseType}.`
    ));
  }

  if (!valueTypeConstraintsChanged(previous, next)) return;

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

  const consumers = ontologyValueTypeConsumerReferences(candidate, next.id, previous, next);
  if (consumers.length) {
    issues.push(issue(
      "warning",
      "valueTypes",
      next.id,
      `Value type ${next.id} changes validation constraints while ${consumers.length} consumer reference(s) exist: ${previewOntologyValueTypeConsumers(consumers)}. Consider deprecating the current value type and creating a new one for breaking changes.`
    ));
  }
}

function findScopedDefinition<T extends { id: string }>(items: T[], item: T): T | undefined {
  return items.find((candidate) =>
    candidate.id === item.id && definitionScopesSame(candidate, item)
  );
}

function valueTypeConstraintsChanged(
  previous: OntologyValueTypeDefinition,
  next: OntologyValueTypeDefinition
): boolean {
  return canonicalOntologyValueTypeConstraints(previous.constraints).join("\n") !== canonicalOntologyValueTypeConstraints(next.constraints).join("\n");
}

function deleteOntologyCodeRepositoryDefinition(
  candidate: PlatformOntologyDefinitions,
  repositoryId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.ontologyCodeRepositories, repositoryId, scope);
  candidate.ontologyCodeRepositories = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("ontologyCodeRepositories", "Ontology as Code repository", repositoryId, scope));
  }
  promoted.ontologyCodeRepositoryIds.push(repositoryId);
}

function removeScopedDefinitions<T extends { id: string }>(
  items: T[],
  id: string,
  scope: OntologyProjectScopeFields
): { remaining: T[]; removed: T[] } {
  const removed: T[] = [];
  const remaining = items.filter((item) => {
    const remove = item.id === id && projectScopeMatches(item, scope);
    if (remove) removed.push(item);
    return !remove;
  });
  return { remaining, removed };
}

function removeValueTypeDefinitions(
  items: OntologyValueTypeDefinition[],
  id: string,
  scope: OntologyValueTypeScopeFields
): { remaining: OntologyValueTypeDefinition[]; removed: OntologyValueTypeDefinition[] } {
  const removed: OntologyValueTypeDefinition[] = [];
  const remaining = items.filter((item) => {
    const scopeMatches = scope.spaceId
      ? definitionSpaceId(item) === scope.spaceId
      : projectScopeMatches(item, scope);
    const remove = item.id === id && scopeMatches;
    if (remove) removed.push(item);
    return !remove;
  });
  return { remaining, removed };
}

function valueTypeScopeFields(
  payload: Record<string, unknown>,
  fallback: OntologyValueTypeScopeFields = {}
): OntologyValueTypeScopeFields {
  const projectScope = projectScopeFields(payload, fallback);
  const spaceId = stringValue(payload.spaceId) ?? fallback.spaceId;
  return {
    ...projectScope,
    ...(spaceId ? { spaceId } : {})
  };
}

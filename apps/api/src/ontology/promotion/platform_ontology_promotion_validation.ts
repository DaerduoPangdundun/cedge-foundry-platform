import { applyPlatformOntologyPromotionDraft, isOntologyDefinitionDeletionPayload } from "./platform_ontology_promotion_apply.js";
export { applyPlatformOntologyPromotionDraft } from "./platform_ontology_promotion_apply.js";
import {ontologyAuthoringPublishedIds} from "../registry/ontology_authoring_registry.js";
import {inheritedOntologyPromotionIssues} from "./platform_ontology_promotion_inherited_issues.js";
import {
  appendResourceValidationIssues,
  ontologyValidationIssueKey,
  promotionErrorKeys,
  promotionValidationResource
} from "./platform_ontology_promotion_issues.js";
import { createPlatformOntologyPromotionPromoted, validationResult } from "./platform_ontology_promotion_result.js";
export { createPlatformOntologyPromotionPromoted } from "./platform_ontology_promotion_result.js";
import { assessOntologyPromotionWorkspace } from "./platform_ontology_workspace_selection.js";
import type {
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyPropertyType,
  OntologyRegistryResponse,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import {
  canonicalOntologySharedPropertyId,
  normalizedOntologyPhysicalType,
  ontologyInterfaceContract,
  ontologyInterfaceLinkMatches,
  ontologyInterfaceLinkTargetIds,
  ontologyInterfacePropertyAllowsPrimaryKey,
  ontologySharedPropertyIdsEqual,
  ontologyPropertyPrimaryKeyEligibility,
  ontologyPropertyTitleKeyEligibility,
  ontologyCanonicalPropertyTypes,
  ontologySupportedPropertyTypes
} from "#shared/ontology";
import {
  ontologyObjectTypeMatchesEndpoint,
  resolveOntologyLinkEndpoint,
  resolveOntologyObjectTypeEndpoint,
  resolveOntologySourceMappingTarget
} from "../registry/platform_ontology_endpoints.js";
import { ontologyDefinitionVisibleInProject } from "../registry/registry_route_model.js";
import {
  parseOntologyProjectDatasetDataSourceId
} from "../registry/platform_ontology_dataset_sources.js";
import {
  canonicalOntologyGroupId,
  deriveOntologyResources
} from "../registry/ontology_resource_derivation.js";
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
  duplicateIds,
  isRecord,
  issue,
  localizedText,
  projectScopeFields,
  recordArray,
  scopedDefinitionKey,
  stringValue
} from "./platform_ontology_promotion_validation_payload.js";

import type {
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionValidationIssue,
  PlatformOntologyPromotionValidationResult,
  PlatformOntologyWorkspaceDraft,
  PlatformOntologyDefinitions,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionApplyOptions
} from "./platform_ontology_promotion_contract.js";
export type {
  PlatformOntologyPromotionDraftKind,
  PlatformOntologyPromotionValidationField,
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionValidationIssue,
  PlatformOntologyPromotionValidationResult,
  PlatformOntologyDefinitions,
  OntologyProjectScopeFields,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionApplyOptions
} from "./platform_ontology_promotion_contract.js";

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
  workspaceDrafts: readonly PlatformOntologyWorkspaceDraft[] = [],
  spaceId?: string
): PlatformOntologyPromotionValidationResult {
  const { candidate, promoted, issues } = assessOntologyPromotionWorkspace(draft, workspaceDrafts,
    (siblings, current) => assessOntologyPromotion(activeOntology, siblings, current, spaceId));
  return validationResult(draft, candidate, promoted, issues);
}

function assessOntologyPromotion(
  activeOntology: OntologyRegistryResponse,
  workspaceDrafts: readonly PlatformOntologyWorkspaceDraft[],
  draft?: PlatformOntologyPromotionDraft,
  spaceId?: string,
) {
  const issues: PlatformOntologyPromotionValidationIssue[] = [];
  const strictPublishedIds = ontologyAuthoringPublishedIds(activeOntology);
  const definitionSourceMigration = draft !== undefined && (isOntologyDefinitionSourceRetirementDraft(draft)
    || isOntologyDefinitionSourceMergeDraft(draft)
    || isOntologySourceMappingReviewDraft(draft));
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

  let inheritedIssueKeys: ReadonlySet<string> = new Set();
  if (definitionSourceMigration && strictPublishedIds === undefined) {
    const inheritedIssues: PlatformOntologyPromotionValidationIssue[] = [];
    validateOntologyDefinitions(candidate, inheritedIssues);
    inheritedIssueKeys = promotionErrorKeys(inheritedIssues);
  }

  const changedObjectTypeKeys = new Set<string>();
  const options: PlatformOntologyPromotionApplyOptions = {
    changedObjectTypeKeys,
    publishedValueTypeBaseline: {
      spaceId,
      valueTypes: activeOntology.valueTypes ?? [],
      objectTypes: activeOntology.objectTypes,
      sharedProperties: activeOntology.sharedProperties ?? [],
      interfaces: activeOntology.interfaces ?? []
    }
  };
  const allPromoted = workspaceDrafts.map((workspaceDraft) => {
    const workspaceIssues = validateOntologyLinkChangeImpactSnapshots(workspaceDraft, activeOntology);
    const workspacePromoted = applyPlatformOntologyPromotionDraft(
      candidate, workspaceDraft, createPlatformOntologyPromotionPromoted(), workspaceIssues, options,
    );
    issues.push(...workspaceIssues.filter((item) => item.severity === "error"));
    return workspacePromoted;
  });
  if (draft) {
    issues.push(...validateOntologyLinkChangeImpactSnapshots(draft, activeOntology));
    applyPlatformOntologyPromotionDraft(candidate, draft, promoted, issues, options);
    allPromoted.push(promoted);
  }

  refreshImplicitDerivedInterfaces(candidate, activeOntology, allPromoted.flatMap((item) => item.interfaceIds));
  validatePromotedCanonicalPropertyTypes(candidate, changedObjectTypeKeys, allPromoted, issues);
  const definitionIssues: PlatformOntologyPromotionValidationIssue[] = [];
  validateOntologyDefinitions(candidate, definitionIssues, new Set([
    ...(strictPublishedIds ?? []),
    ...allPromoted.flatMap((item) => Object.values(item).flat()),
  ]), { changedObjectTypeKeys, strictPublishedIds: new Set(strictPublishedIds) });

  if (inheritedIssueKeys.size) {
    for (let index = 0; index < definitionIssues.length; index += 1) {
      const current = definitionIssues[index];
      if (
        current?.severity === "error"
        && inheritedIssueKeys.has(ontologyValidationIssueKey(current))
      ) {
        definitionIssues[index] = {
          ...current,
          severity: "warning",
          message: `Inherited active ontology issue (does not block governed definition-source migration): ${current.message}`
        };
      }
    }
  }

  issues.push(...definitionIssues);
  if (draft) {
    const candidateHasErrors = issues.some((item) => item.severity === "error");
    issues.unshift(...inheritedOntologyPromotionIssues(activeOntology, definitionSourceMigration, candidateHasErrors));
  }

  return { candidate, promoted, issues };
}

const canonicalPropertyTypes = new Set<string>(ontologyCanonicalPropertyTypes);

function validatePromotedCanonicalPropertyTypes(
  candidate: PlatformOntologyDefinitions,
  changedObjectTypeKeys: ReadonlySet<string>,
  promoted: readonly PlatformOntologyPromotionPromoted[],
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  for (const objectType of candidate.objectTypes.filter((item) => changedObjectTypeKeys.has(scopedDefinitionKey(item)))) {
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
  const sharedPropertyIds = new Set(promoted.flatMap((item) => item.sharedPropertyIds));
  for (const property of candidate.sharedProperties.filter((item) => sharedPropertyIds.has(item.id))) {
    if (!canonicalPropertyTypes.has(property.type)) {
      issues.push(issue("error", "properties", property.id, `Shared property ${property.id} uses retired type ${property.type}.`));
    }
  }
  const interfaceIds = new Set(promoted.flatMap((item) => item.interfaceIds));
  for (const ontologyInterface of candidate.interfaces.filter((item) => interfaceIds.has(item.id))) {
    for (const requirement of ontologyInterface.propertyRequirements ?? []) {
      if (requirement.type && !canonicalPropertyTypes.has(requirement.type)) {
        issues.push(issue("error", "properties", requirement.propertyId, `Interface ${ontologyInterface.id} property ${requirement.propertyId} uses retired type ${requirement.type}.`));
      }
    }
  }
  const valueTypeIds = new Set(promoted.flatMap((item) => item.valueTypeIds));
  for (const valueType of candidate.valueTypes.filter((item) => valueTypeIds.has(item.id))) {
    if (!canonicalPropertyTypes.has(valueType.baseType)) {
      issues.push(issue("error", "properties", valueType.id, `Value type ${valueType.id} uses retired base type ${valueType.baseType}.`));
    }
  }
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
  definitionIssues: PlatformOntologyPromotionValidationIssue[],
  promotedIds: Set<string> = new Set(),
  options: {
    publishedReplay?: boolean;
    changedObjectTypeKeys?: ReadonlySet<string>;
    strictPublishedIds?: ReadonlySet<string>;
  } = {}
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
      definitionIssues.push(issue("error", field, duplicate, `Duplicate ontology ${label} id: ${duplicate}`));
    }
  }

  const linksById = new Map<string, OntologyLinkDefinition[]>();
  for (const link of definitions.links) {
    const candidates = linksById.get(link.id);
    if (candidates) candidates.push(link);
    else linksById.set(link.id, [link]);
  }
  const linkIds = new Set(linksById.keys());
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
  const groupIds = new Set(definitions.groups.map((item) => canonicalOntologyGroupId(item.id)));
  const objectTypeIds = new Set(definitions.objectTypes.map((item) => item.id));
  const propertyRefs = new Set(definitions.objectTypes.flatMap((objectType) =>
    objectType.properties.map((property) => `${objectType.id}.${property.id}`)
  ));

  for (const objectType of definitions.objectTypes) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    const promoted = options.changedObjectTypeKeys
      ? options.changedObjectTypeKeys.has(scopedDefinitionKey(objectType)) || options.strictPublishedIds?.has(objectType.id) === true
      : promotedIds.has(objectType.id);
    const propertyIds = new Set(objectType.properties.map((property) => property.id));
    for (const securityIssue of validateOntologyObjectSecurityPolicyConfiguration(objectType, definitions.objectTypes)) {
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
      if (!groupIds.has(canonicalOntologyGroupId(groupId))) {
        issues.push(issue("warning", "groups", groupId, `Object type ${objectType.id} references unknown group: ${groupId}`));
      }
    }
    for (const interfaceId of objectType.interfaces ?? []) {
      if (!interfaceIds.has(interfaceId)) {
        issues.push(issue("warning", "interfaces", interfaceId, `Object type ${objectType.id} references unknown interface: ${interfaceId}`));
      }
    }
    appendResourceValidationIssues(definitionIssues, issues, "object_type", objectType);
  }

  for (const mapping of definitions.sourceMappings ?? []) {
    if (mapping.status === "stale" && mapping.promotion?.state === "superseded") continue;
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    if (!dataSourceIds.has(mapping.dataSourceId)) {
      issues.push(issue("error", "sourceMappings", mapping.id, `Source mapping ${mapping.id} references unknown data source: ${mapping.dataSourceId}`));
    }
    const target = resolveOntologySourceMappingTarget(definitions.objectTypes, mapping);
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
    appendResourceValidationIssues(definitionIssues, issues, "source_mapping", mapping);
  }

  validateMultiDatasourceObjectTypes(definitions, definitionIssues);

  const linkSideApiNames = new Map<string, string>();
  for (const link of definitions.links) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    const fromObjectType = resolveOntologyLinkEndpoint(definitions.objectTypes, link, link.from);
    const toObjectType = resolveOntologyLinkEndpoint(definitions.objectTypes, link, link.to);
    if (!fromObjectType) {
      issues.push(linkEndpointResolutionIssue(definitions.objectTypes, link, "from", link.from));
    }
    if (!toObjectType) {
      issues.push(linkEndpointResolutionIssue(definitions.objectTypes, link, "to", link.to));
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
      // Replaying a published legacy relationship is not a new promotion.
      // Preserve its identity and direction; endpoint/property/type integrity
      // checks below still apply. Candidate publication uses the strict default.
      issues.push(issue(
        promotedIds.has(link.id) && !options.publishedReplay ? "error" : "warning",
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
        ? resolveOntologyLinkEndpoint(definitions.objectTypes, link, mapping.objectTypeId)
        : undefined;
      if (!mapping?.objectTypeId || !mapping.fromProperty || !mapping.toProperty) {
        issues.push(issue("error", "links", link.id, `Link ${link.id} backing-object relationship requires an object type and two backing properties.`));
      } else if (!backingObjectType) {
        issues.push(linkEndpointResolutionIssue(definitions.objectTypes, link, "backing", mapping.objectTypeId, link.id));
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
    appendResourceValidationIssues(definitionIssues, issues, "link_type", link);
  }

  for (const pattern of definitions.queryPatterns) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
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
    appendResourceValidationIssues(definitionIssues, issues, "query_pattern", pattern);
  }

  for (const sharedProperty of definitions.sharedProperties) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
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
    appendResourceValidationIssues(definitionIssues, issues, "shared_property", sharedProperty);
  }

  for (const valueType of definitions.valueTypes) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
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
    appendResourceValidationIssues(definitionIssues, issues, "value_type", valueType);
  }

  validateValueTypeConstraintCycles(definitions.valueTypes, valueTypeIds, definitionIssues);

  for (const group of definitions.groups) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
    if (!group.objectTypeIds.length) {
      issues.push(issue("warning", "groups", group.id, `Group ${group.id} has no object types.`));
    }
    for (const objectTypeId of group.objectTypeIds) {
      if (!resolveOntologyObjectTypeEndpoint(definitions.objectTypes, objectTypeId)) {
        issues.push(issue("warning", "groups", group.id, `Group ${group.id} references unknown object type: ${objectTypeId}`));
      }
    }
    appendResourceValidationIssues(definitionIssues, issues, "group", group);
  }

  for (const item of definitions.interfaces) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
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
    const implementations = item.implementations ?? [];
    if (!implementations.length) {
      appendResourceValidationIssues(definitionIssues, issues, "interface", item);
      continue;
    }
    const contract = ontologyInterfaceContract(item, definitions.interfaces);
    const projectId = item.projectId ?? item.projectBinding?.projectId;
    const objectTypes = projectId
      ? definitions.objectTypes.filter((candidate) => ontologyDefinitionVisibleInProject(candidate, candidate.dataSources, { projectId }))
      : definitions.objectTypes;
    const normalizeEndpoint = (endpoint: string) => resolveOntologyObjectTypeEndpoint(objectTypes, endpoint)?.id ?? endpoint;
    const linkConstraints = contract.linkTypeConstraints.map((constraint) => ({
      ...constraint,
      targetIds: ontologyInterfaceLinkTargetIds({
        ...constraint,
        targetId: constraint.targetKind === "objectType" ? normalizeEndpoint(constraint.targetId) : constraint.targetId
      }, objectTypes, definitions.interfaces)
    }));
    for (const duplicate of duplicateIds(implementations.map((implementation) => implementation.objectTypeId))) {
      issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} has duplicate implementation for object type: ${duplicate}`));
    }
    for (const implementation of implementations) {
      const objectType = resolveOntologyObjectTypeEndpoint(objectTypes, implementation.objectTypeId);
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
        if (!ontologyInterfacePropertyAllowsPrimaryKey(requirement, objectPropertyId, objectType.primaryKey)) {
          const rule = requirement.primaryKeyConstraint === "required" ? "must map to" : "must not map to";
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} property ${requirement.propertyId} ${rule} the primary key ${objectType.primaryKey}.`));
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
      for (const duplicate of duplicateIds(implementation.linkTypeMappings.map((mapping) => mapping.constraintId))) {
        issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps link constraint ${duplicate} more than once.`));
      }
      const linkProjectId = projectId ?? objectType.projectId ?? objectType.projectBinding?.projectId;
      for (const constraint of linkConstraints) {
        const linkTypeId = linkMappings.get(constraint.id);
        if (!linkTypeId) {
          if (constraint.required) {
            issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} must map required link constraint ${constraint.id}.`));
          }
          continue;
        }
        const link = linksById.get(linkTypeId)?.find((candidate) =>
          !linkProjectId || ontologyDefinitionVisibleInProject(candidate, candidate.dataSources, { projectId: linkProjectId })
        );
        if (!link) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps link constraint ${constraint.id} to unknown link ${linkTypeId}.`));
          continue;
        }
        const endpoints = { from: normalizeEndpoint(link.from), to: normalizeEndpoint(link.to), cardinality: link.cardinality };
        if (!ontologyInterfaceLinkMatches(endpoints, objectType.id, constraint.targetIds, constraint.cardinality)) {
          issues.push(issue("error", "interfaces", item.id, `Interface ${item.id} implementation ${objectType.id} maps link constraint ${constraint.id} to link ${linkTypeId} with incompatible endpoints or cardinality.`));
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
    appendResourceValidationIssues(definitionIssues, issues, "interface", item);
  }

  for (const item of definitions.interfaces) {
    if (interfaceExtensionCycle(definitions.interfaces, item.id)) {
      definitionIssues.push(issue("error", "interfaces", item.id,
        `Interface ${item.id} participates in an extension cycle.`, promotionValidationResource("interface", item)));
    }
  }

  for (const repository of definitions.ontologyCodeRepositories) {
    const issues: PlatformOntologyPromotionValidationIssue[] = [];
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
    appendResourceValidationIssues(definitionIssues, issues, "ontology_code_repository", repository);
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

function linkEndpointResolutionIssue(
  types: PlatformOntologyDefinitions["objectTypes"],
  link: OntologyLinkDefinition,
  role: "from" | "to" | "backing",
  endpoint: string,
  issueId = endpoint
): PlatformOntologyPromotionValidationIssue {
  const exists = types.some((type) => ontologyObjectTypeMatchesEndpoint(type, endpoint));
  return issue("error", "links", issueId, exists
    ? `Link ${link.id} ${role} object type ${endpoint} does not resolve to a unique dataset binding.`
    : `Link ${link.id} references unknown ${role} object type: ${endpoint}`);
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

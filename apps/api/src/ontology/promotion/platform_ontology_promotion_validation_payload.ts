import type {
  OntologyCodeRepositoryDefinition,
  OntologyDataSourceDefinition,
  OntologyGroupDefinition,
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyMirrorGovernanceMetadata,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition,
  OntologyPropertyRenderHint,
  OntologyPropertyType,
  OntologyQueryPattern,
  OntologyRegistryResponse,
  OntologyResourceStatus,
  OntologySourceMappingDefinition,
  OntologySharedPropertyDefinition,
  OntologyValueTypeConstraintDefinition,
  OntologyValueTypeConstraintKind,
  OntologyValueTypeDefinition,
  OntologyWorkingStateResourceKind
} from "#shared/ontology";
import {
  ontologyPropertyRenderHints,
  ontologyPropertyRenderHintsAreValid
} from "#shared/ontology";
import { matchingOntologyObjectTypeEndpoints } from "../registry/platform_ontology_endpoints.js";
import {
  isOntologyProjectDatasetDataSourceId,
  ontologyProjectDatasetDataSourceDefinition
} from "../registry/platform_ontology_dataset_sources.js";
import { platformOntologyResourceIdentifier } from "./platform_ontology_resource_identity.js";

import { isRecord, localizedText, numberValue, recordArray, stringArray, stringValue, uniqueStrings } from "./platform_ontology_payload_primitives.js";
export { isRecord, localizedText, numberValue, recordArray, stringArray, stringValue, uniqueStrings } from "./platform_ontology_payload_primitives.js";
import { normalizeStructFields } from "./platform_ontology_struct_payload.js";
import { objectSecurityFromPayload } from "./platform_ontology_security_payload.js";
import { validateOntologyObjectSecurityPolicyConfiguration } from "../security/ontology_object_security_policy_validation.js";

import type {
  OntologyProjectScopeFields,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionValidationField,
  PlatformOntologyPromotionValidationIssue
} from "./platform_ontology_promotion_contract.js";

import {
  coordinateTransformsFromPayload,
  eventMetadataFromPayload,
  sourceBlueprintFromPayload,
  spatialProjectionFromPayload,
  timeSeriesPropertiesFromPayload
} from "./platform_ontology_promotion_metadata_payload.js";
import { issue, promotionValidationResource } from "./platform_ontology_promotion_issues.js";
export { issue } from "./platform_ontology_promotion_issues.js";

export function absentDeletionIssue(
  field: PlatformOntologyPromotionValidationField,
  kind: OntologyWorkingStateResourceKind,
  label: string,
  id: string,
  scope: OntologyProjectScopeFields
): PlatformOntologyPromotionValidationIssue {
  const scopeSuffix = scope.projectId ? ` in project ${scope.projectId}` : "";
  return issue("warning", field, id, `${label} ${id} is already absent from the active ontology${scopeSuffix}.`,
    promotionValidationResource(kind, { ...scope, id }));
}

export function projectDependencyScope(scope: OntologyProjectScopeFields): OntologyProjectScopeFields {
  return scope.projectId
    ? {
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {})
      }
    : {};
}

export function dependencyScopeMatches(value: unknown, scope: OntologyProjectScopeFields): boolean {
  if (!scope.projectId) return true;
  if (!projectScopeMatches(value, scope)) return false;
  const valueScope = isRecord(value) ? projectScopeFields(value) : {};
  return (valueScope.resourceId ?? "") === (scope.resourceId ?? "");
}

export function scopedOntologyObjectTypeEndpointMatches(
  objectTypes: OntologyObjectTypeDefinition[],
  endpoint: string,
  scope: OntologyProjectScopeFields
): OntologyObjectTypeDefinition[] {
  const eligible = objectTypes.filter(item => projectScopeMatches(item, scope));
  const matches = matchingOntologyObjectTypeEndpoints(eligible, endpoint);
  const exact = matches.filter(item => projectScopesSame(item, scope));
  return exact.length ? exact : matches;
}

export function resolveScopedOntologyObjectTypeEndpoint(
  objectTypes: OntologyObjectTypeDefinition[],
  endpoint: string,
  scope: OntologyProjectScopeFields
): OntologyObjectTypeDefinition | undefined {
  const matches = scopedOntologyObjectTypeEndpointMatches(objectTypes, endpoint, scope);
  return matches.length === 1 ? matches[0] : undefined;
}

export function mirrorGovernanceFromPayload(payload: Record<string, unknown>): OntologyMirrorGovernanceMetadata | undefined {
  const record = isRecord(payload.mirrorGovernance) ? payload.mirrorGovernance : undefined;
  if (!record) return undefined;
  const sourceId = stringValue(record.sourceId);
  const fieldFingerprint = stringValue(record.fieldFingerprint);
  if (!sourceId || !fieldFingerprint) return undefined;
  const reviewState = stringValue(record.reviewState);
  const schemaChange = mirrorSchemaChangeFromPayload(record.schemaChange);
  return {
    source: "data_connection_mirror",
    sourceId,
    ...(stringValue(record.syncId) ? { syncId: stringValue(record.syncId) } : {}),
    ...(stringValue(record.runId) ? { runId: stringValue(record.runId) } : {}),
    ...(stringValue(record.mirrorId) ? { mirrorId: stringValue(record.mirrorId) } : {}),
    ...(stringValue(record.schemaDigest) ? { schemaDigest: stringValue(record.schemaDigest) } : {}),
    fieldFingerprint,
    artifactIds: stringArray(record.artifactIds),
    publicationMode: "auto_published_projection",
    reviewState: reviewState === "schema_changed_review_recommended"
      ? "schema_changed_review_recommended"
      : "published_without_manual_approval",
    ...(schemaChange ? { schemaChange } : {}),
    evidence: stringArray(record.evidence)
  };
}

export function mirrorSchemaChangeFromPayload(value: unknown): OntologyMirrorGovernanceMetadata["schemaChange"] | undefined {
  const record = isRecord(value) ? value : undefined;
  if (!record) return undefined;
  const status = stringValue(record.status);
  if (status !== "first_seen" && status !== "unchanged" && status !== "changed") return undefined;
  const changedAt = stringValue(record.changedAt);
  if (!changedAt) return undefined;
  return {
    status,
    changedAt,
    ...(stringValue(record.previousFieldFingerprint)
      ? { previousFieldFingerprint: stringValue(record.previousFieldFingerprint) }
      : {}),
    ...(stringValue(record.previousSchemaDigest) ? { previousSchemaDigest: stringValue(record.previousSchemaDigest) } : {}),
    addedFields: stringArray(record.addedFields),
    removedFields: stringArray(record.removedFields),
    changedFields: stringArray(record.changedFields)
  };
}

function panelObjectViewFromPayload(
  value: unknown,
  properties: OntologyPropertyDefinition[],
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["panelObjectView"] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an invalid Panel Object View.`));
    return undefined;
  }
  const id = stringValue(value.id);
  const sectionValues = Array.isArray(value.sections) ? value.sections : [];
  if (!id) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View id is required.`));
  }
  if (!sectionValues.length) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View requires at least one section.`));
  }
  const knownPropertyIds = new Set(properties.map((property) => property.id));
  const sectionIds = new Set<string>();
  const sections = sectionValues.flatMap((candidate) => {
    if (!isRecord(candidate)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View contains an invalid section.`));
      return [];
    }
    const sectionId = stringValue(candidate.id);
    const propertyIds = stringArray(candidate.propertyIds);
    const columns = numberValue(candidate.columns);
    if (!sectionId) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section id is required.`));
      return [];
    }
    if (sectionIds.has(sectionId)) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section id ${sectionId} is duplicated.`));
    }
    sectionIds.add(sectionId);
    if (!propertyIds.length) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section ${sectionId} requires at least one property.`));
    }
    if (new Set(propertyIds).size !== propertyIds.length) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section ${sectionId} contains duplicate properties.`));
    }
    for (const propertyId of propertyIds) {
      if (!knownPropertyIds.has(propertyId)) {
        issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section ${sectionId} references unknown property ${propertyId}.`));
      }
    }
    if (columns !== undefined && columns !== 1 && columns !== 2) {
      issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Panel Object View section ${sectionId} columns must be 1 or 2.`));
    }
    return [{
      id: sectionId,
      ...(localizedText(candidate.title) ? { title: localizedText(candidate.title) } : {}),
      propertyIds,
      ...(columns === 1 ? { columns: 1 as const } : {}),
      ...(columns === 2 ? { columns: 2 as const } : {})
    }];
  });
  if (!id) return undefined;
  return {
    id,
    ...(localizedText(value.title) ? { title: localizedText(value.title) } : {}),
    sections
  };
}

function objectSelectionPanelFromPayload(
  value: unknown,
  panelObjectView: OntologyObjectTypeDefinition["panelObjectView"],
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["defaultSelectionPanel"] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value !== "properties" && value !== "series" && value !== "events" && value !== "object_view") {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an invalid default selection panel.`));
    return undefined;
  }
  if (value === "object_view" && !panelObjectView) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} cannot default to Object View without a configured Panel Object View.`));
  }
  return value;
}

function searchAroundCapabilityFromPayload(
  value: unknown,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["searchAround"] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} has an invalid Search Around capability.`));
    return undefined;
  }
  if (value.linkMergeAlways !== undefined && typeof value.linkMergeAlways !== "boolean") {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Search Around linkMergeAlways must be boolean.`));
  }
  const incoming = linkMergeIds(value.incomingLinkTypeIdsToMerge, issues, objectTypeId, "incoming");
  const outgoing = linkMergeIds(value.outgoingLinkTypeIdsToMerge, issues, objectTypeId, "outgoing");
  return value.linkMergeAlways === true || incoming.length || outgoing.length ? {
    ...(value.linkMergeAlways === true ? { linkMergeAlways: true } : {}),
    ...(incoming.length ? { incomingLinkTypeIdsToMerge: incoming } : {}),
    ...(outgoing.length ? { outgoingLinkTypeIdsToMerge: outgoing } : {})
  } : undefined;
}

function linkMergeIds(
  value: unknown,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string,
  direction: "incoming" | "outgoing"
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    issues.push(issue("error", "objectTypes", objectTypeId, `Object type ${objectTypeId} Search Around ${direction} links must be non-empty link type ids.`));
    return [];
  }
  return uniqueStrings(value.map((item) => item.trim()));
}

export function objectTypeFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyObjectTypeDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "objectTypes", "", "Object type id is required for ontology promotion."));
    return null;
  }
  const scope = projectScopeFields(payload);
  const properties = normalizeProperties(payload.properties, issues, id, scope);
  const primaryKey = stringValue(payload.primaryKey)
    || stringArray(payload.keyProperties)[0]
    || properties.find((property) => property.required)?.id
    || properties[0]?.id
    || "";
  const displayField = stringValue(payload.displayField)
    || stringValue(payload.titleProperty)
    || properties.find((property) => ["name", "title", "number"].includes(property.id.toLowerCase()))?.id
    || properties[0]?.id
    || primaryKey;
  const timeSeriesProperties = timeSeriesPropertiesFromPayload(
    payload.timeSeriesProperties,
    properties,
    issues,
    id
  );
  const event = eventMetadataFromPayload(
    payload.event,
    properties,
    issues,
    id
  );
  const panelObjectView = panelObjectViewFromPayload(
    payload.panelObjectView,
    properties,
    issues,
    id
  );
  const defaultSelectionPanel = objectSelectionPanelFromPayload(
    payload.defaultSelectionPanel,
    panelObjectView,
    issues,
    id
  );
  const searchAround = searchAroundCapabilityFromPayload(payload.searchAround, issues, id);
  const spatial = spatialProjectionFromPayload(
    payload.spatial,
    properties,
    timeSeriesProperties,
    issues,
    id
  );
  const coordinateTransforms = coordinateTransformsFromPayload(
    payload.coordinateTransforms,
    properties,
    spatial,
    issues,
    id
  );
  const dataSources = stringArray(payload.dataSources);
  const sourceBlueprint = sourceBlueprintFromPayload(
    payload.sourceBlueprint,
    dataSources,
    properties,
    issues,
    id
  );
  const developmentStatus = objectTypeDevelopmentStatusValue(payload.developmentStatus) ?? "experimental";
  const deprecation = objectTypeDeprecationFromPayload(payload.deprecation, issues, id);
  const icon = stringValue(payload.icon);
  const iconColor = stringValue(payload.iconColor);
  if (developmentStatus === "deprecated" && !deprecation) {
    issues.push(issue(
      "error",
      "objectTypes",
      id,
      `Deprecated object type ${id} requires a reason and a valid deprecation deadline.`
    ));
  }
  const objectType: OntologyObjectTypeDefinition & OntologyProjectScopeFields = {
    id,
    apiName: stringValue(payload.apiName) || id,
    rid: stringValue(payload.rid) ?? platformOntologyResourceIdentifier({
      kind: "object-type",
      id,
      scope
    }),
    ...(localizedText(payload.pluralName) ? { pluralName: localizedText(payload.pluralName) } : {}),
    displayVisibility: developmentStatus === "promoted"
      ? "prominent"
      : displayVisibilityValue(payload.displayVisibility) ?? "normal",
    developmentStatus,
    ...(developmentStatus === "deprecated" && deprecation ? { deprecation } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? stringValue(payload.title) ?? id,
    description: localizedText(payload.description) ?? stringValue(payload.name) ?? id,
    ...(icon ? { icon } : {}),
    ...(iconColor ? { iconColor } : {}),
    category: stringValue(payload.category) || "custom",
    primaryKey,
    displayField,
    dataSources,
    properties,
    ...(timeSeriesProperties.length ? { timeSeriesProperties } : {}),
    ...(event ? { event } : {}),
    ...(panelObjectView ? { panelObjectView } : {}),
    ...(defaultSelectionPanel ? { defaultSelectionPanel } : {}),
    ...(searchAround ? { searchAround } : {}),
    ...(spatial ? { spatial } : {}),
    ...(coordinateTransforms.length ? { coordinateTransforms } : {}),
    groups: uniqueStrings([
      ...stringArray(payload.groups),
      ...stringArray(payload.groupIds)
    ]),
    interfaces: uniqueStrings([
      ...stringArray(payload.interfaces),
      ...stringArray(payload.interfaceIds)
    ]),
    tools: uniqueStrings([
      ...stringArray(payload.tools),
      ...stringArray(payload.mappedTools),
      ...stringArray(payload.actionIds)
    ]),
    ...(numberValue(payload.sampleCount) !== undefined ? { sampleCount: numberValue(payload.sampleCount) } : {}),
    ...(stringArray(payload.sampleIds).length ? { sampleIds: stringArray(payload.sampleIds) } : {}),
    ...(sourceBlueprint ? { sourceBlueprint } : {}),
    ...scope
  };
  try {
    const security = objectSecurityFromPayload(payload.security);
    if (security) {
      objectType.security = security;
      const securityIssues = validateOntologyObjectSecurityPolicyConfiguration(objectType);
      for (const message of securityIssues)
        issues.push(issue("error", "objectTypes", id, message));
      if (securityIssues.length)
        objectType.security = { inheritance: "override", objectPolicies: [], propertyPolicies: [] };
    }
  } catch (error) {
    issues.push(issue("error", "objectTypes", id, `Invalid object security: ${error instanceof Error ? error.message : String(error)}`));
    // Invalid historical payloads must not become an unrestricted object type.
    objectType.security = { inheritance: "override", objectPolicies: [], propertyPolicies: [] };
  }
  return objectType;
}

function objectTypeDeprecationFromPayload(
  value: unknown,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string
): OntologyObjectTypeDefinition["deprecation"] | undefined {
  if (!isRecord(value)) return undefined;
  const reason = localizedText(value.reason);
  const deadline = stringValue(value.deadline);
  if (!reason || !deadline || !Number.isFinite(new Date(deadline).getTime())) {
    issues.push(issue(
      "error",
      "objectTypes",
      objectTypeId,
      `Object type ${objectTypeId} deprecation metadata requires a reason and a valid deadline.`
    ));
    return undefined;
  }
  const replacementObjectTypeId = stringValue(value.replacementObjectTypeId);
  return {
    reason,
    deadline: new Date(deadline).toISOString(),
    ...(replacementObjectTypeId ? { replacementObjectTypeId } : {})
  };
}

export function dataSourceFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyDataSourceDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "dataSources", "", "Data source id is required for ontology promotion."));
    return null;
  }
  const status = stringValue(payload.status);
  const mirrorGovernance = mirrorGovernanceFromPayload(payload);
  const dataSource: OntologyDataSourceDefinition & OntologyProjectScopeFields = {
    id,
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    kind: stringValue(payload.kind) || "local_store",
    status: status === "partial" || status === "blocked" ? status : "ready",
    description: localizedText(payload.description) ?? id,
    evidence: stringArray(payload.evidence),
    ...(payload.objectBackingMode === "dataset"
      || payload.objectBackingMode === "restricted_view"
      || payload.objectBackingMode === "streaming"
      ? { objectBackingMode: payload.objectBackingMode }
      : {}),
    ...(payload.objectStorageVersion === "osv2"
      ? { objectStorageVersion: "osv2" as const }
      : {}),
    ...(mirrorGovernance ? { mirrorGovernance } : {}),
    ...projectScopeFields(payload)
  };
  return dataSource;
}

export function sourceMappingFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologySourceMappingDefinition | null {
  const id = stringValue(payload.id);
  const sourceId = stringValue(payload.sourceId);
  const artifactId = stringValue(payload.artifactId);
  const entityId = stringValue(payload.entityId);
  const dataSourceId = stringValue(payload.dataSourceId);
  const fieldFingerprint = stringValue(payload.fieldFingerprint);
  if (!id || !sourceId || !artifactId || !entityId || !dataSourceId || !fieldFingerprint) {
    issues.push(issue(
      "error",
      "sourceMappings",
      id ?? "",
      "Source mapping id, sourceId, artifactId, entityId, dataSourceId, and fieldFingerprint are required for ontology promotion."
    ));
    return null;
  }
  const fields = recordArray(payload.fields).flatMap((field) => {
    const sourceField = stringValue(field.sourceField);
    if (!sourceField) return [];
    return [{
      sourceField,
      ...(stringValue(field.sourceType) ? { sourceType: stringValue(field.sourceType) } : {}),
      ...(stringValue(field.targetPropertyId) ? { targetPropertyId: stringValue(field.targetPropertyId) } : {}),
      ...(typeof field.nullable === "boolean" ? { nullable: field.nullable } : {}),
      ...(localizedText(field.description) ? { description: localizedText(field.description) } : {})
    }];
  });
  const mirrorGovernance = mirrorGovernanceFromPayload(payload);
  const promotion = isRecord(payload.promotion) && stringValue(payload.promotion.targetObjectTypeId)
    ? {
        state: sourcePromotionStateValue(payload.promotion.state),
        targetObjectTypeId: stringValue(payload.promotion.targetObjectTypeId)!,
        ...(isRecord(payload.promotion.targetObjectTypeBinding) ? {
          targetObjectTypeBinding: {
            ...(stringValue(payload.promotion.targetObjectTypeBinding.resourceId)
              ? { resourceId: stringValue(payload.promotion.targetObjectTypeBinding.resourceId) } : {}),
            ...(stringValue(payload.promotion.targetObjectTypeBinding.resourceType)
              ? { resourceType: stringValue(payload.promotion.targetObjectTypeBinding.resourceType) } : {})
          }
        } : {}),
        ...(stringValue(payload.promotion.workingStateId) ? { workingStateId: stringValue(payload.promotion.workingStateId) } : {}),
        ...(stringValue(payload.promotion.requestedAt) ? { requestedAt: stringValue(payload.promotion.requestedAt) } : {}),
        ...(stringValue(payload.promotion.requestedBy) ? { requestedBy: stringValue(payload.promotion.requestedBy) } : {}),
        ...(stringValue(payload.promotion.activatedAt) ? { activatedAt: stringValue(payload.promotion.activatedAt) } : {}),
        ...(stringValue(payload.promotion.activatedBy) ? { activatedBy: stringValue(payload.promotion.activatedBy) } : {}),
        ...(stringValue(payload.promotion.ontologyVersionId) ? { ontologyVersionId: stringValue(payload.promotion.ontologyVersionId) } : {}),
        ...(stringValue(payload.promotion.previousMappingId) ? { previousMappingId: stringValue(payload.promotion.previousMappingId) } : {})
      }
    : undefined;
  return {
    id,
    label: localizedText(payload.label) ?? entityId,
    description: localizedText(payload.description) ?? id,
    sourceId,
    ...(stringValue(payload.sourceInstanceId) ? { sourceInstanceId: stringValue(payload.sourceInstanceId) } : {}),
    ...(stringValue(payload.syncId) ? { syncId: stringValue(payload.syncId) } : {}),
    ...(stringValue(payload.runId) ? { runId: stringValue(payload.runId) } : {}),
    ...(stringValue(payload.mirrorId) ? { mirrorId: stringValue(payload.mirrorId) } : {}),
    artifactId,
    entityId,
    dataSourceId,
    ...(stringValue(payload.schemaVersion) ? { schemaVersion: stringValue(payload.schemaVersion) } : {}),
    ...(stringValue(payload.schemaDigest) ? { schemaDigest: stringValue(payload.schemaDigest) } : {}),
    fieldFingerprint,
    status: sourceMappingStatusValue(payload.status),
    ...(stringValue(payload.targetObjectTypeId) ? { targetObjectTypeId: stringValue(payload.targetObjectTypeId) } : {}),
    ...(stringValue(payload.primaryKeyField) ? { primaryKeyField: stringValue(payload.primaryKeyField) } : {}),
    ...(stringValue(payload.displayField) ? { displayField: stringValue(payload.displayField) } : {}),
    fields,
    ...(numberValue(payload.rowCount) !== undefined ? { rowCount: numberValue(payload.rowCount) } : {}),
    ...(stringValue(payload.observedAt) ? { observedAt: stringValue(payload.observedAt) } : {}),
    evidence: stringArray(payload.evidence),
    ...(mirrorGovernance ? { mirrorGovernance } : {}),
    ...(promotion ? { promotion } : {}),
    ...projectScopeFields(payload)
  };
}

function sourceMappingStatusValue(value: unknown): OntologySourceMappingDefinition["status"] {
  const status = stringValue(value);
  return status === "unmapped" || status === "mapped" || status === "review_required" || status === "in_review"
    || status === "active" || status === "rejected" || status === "stale"
    ? status
    : "ready";
}

function sourcePromotionStateValue(value: unknown): NonNullable<OntologySourceMappingDefinition["promotion"]>["state"] {
  const state = stringValue(value);
  return state === "draft" || state === "in_review" || state === "active"
    || state === "rejected" || state === "superseded"
    ? state
    : "candidate";
}

export function linkFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyLinkDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "links", "", "Link id is required for ontology promotion."));
    return null;
  }
  const cardinality = stringValue(payload.cardinality)?.replaceAll("-", "_");
  const normalizedCardinality = cardinality === "one_to_one" || cardinality === "many_to_one" || cardinality === "many_to_many"
    ? cardinality
    : "one_to_many";
  const from = stringValue(payload.from) || stringValue(payload.source) || "";
  const to = stringValue(payload.to) || stringValue(payload.target) || "";
  const requestedJoinMethod = stringValue(payload.joinMethod);
  const joinMethod = requestedJoinMethod === "foreign_key"
    || requestedJoinMethod === "property"
    || requestedJoinMethod === "dataset"
    || requestedJoinMethod === "object_type"
    ? requestedJoinMethod
    : stringValue(payload.sourceProperty) && stringValue(payload.targetProperty)
      ? "foreign_key"
      : stringArray(payload.dataSources).length
        ? "dataset"
      : undefined;
  const unresolvedTargetPolicy = stringValue(payload.unresolvedTargetPolicy) === "omit"
    ? "omit" as const
    : "reject" as const;
  const datasetJoin = isRecord(payload.datasetJoin)
    ? {
        dataSourceId: stringValue(payload.datasetJoin.dataSourceId) ?? "",
        fromColumn: stringValue(payload.datasetJoin.fromColumn) ?? "",
        toColumn: stringValue(payload.datasetJoin.toColumn) ?? "",
        fromProperty: stringValue(payload.datasetJoin.fromProperty) ?? "",
        toProperty: stringValue(payload.datasetJoin.toProperty) ?? "",
        ...(isRecord(payload.datasetJoin.generatedResource)
          ? {
              generatedResource: {
                projectId: stringValue(payload.datasetJoin.generatedResource.projectId) ?? "",
                resourceId: stringValue(payload.datasetJoin.generatedResource.resourceId) ?? "",
                resourceName: stringValue(payload.datasetJoin.generatedResource.resourceName) ?? ""
              }
            }
          : {})
      }
    : undefined;
  const backingObject = isRecord(payload.backingObject)
    ? {
        objectTypeId: stringValue(payload.backingObject.objectTypeId) ?? "",
        fromProperty: stringValue(payload.backingObject.fromProperty) ?? "",
        toProperty: stringValue(payload.backingObject.toProperty) ?? ""
      }
    : undefined;
  const scope = projectScopeFields(payload);
  const link: OntologyLinkDefinition & OntologyProjectScopeFields = {
    id,
    rid: stringValue(payload.rid) ?? platformOntologyResourceIdentifier({
      kind: "link-type",
      id,
      scope
    }),
    developmentStatus: typeDevelopmentStatusValue(payload.developmentStatus) ?? "experimental",
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    from,
    to,
    fromSide: linkSideFromPayload(payload.fromSide, {
      objectTypeId: from
    }),
    toSide: linkSideFromPayload(payload.toSide, {
      objectTypeId: to
    }),
    ...(joinMethod ? { joinMethod } : {}),
    cardinality: normalizedCardinality,
    ...(stringValue(payload.sourceProperty) ? { sourceProperty: stringValue(payload.sourceProperty) } : {}),
    ...(stringValue(payload.targetProperty) ? { targetProperty: stringValue(payload.targetProperty) } : {}),
    unresolvedTargetPolicy,
    ...(datasetJoin ? { datasetJoin } : {}),
    ...(backingObject ? { backingObject } : {}),
    description: localizedText(payload.description) ?? id,
    dataSources: stringArray(payload.dataSources),
    resolverTools: stringArray(payload.resolverTools),
    ...(stringArray(payload.typeClasses).length ? { typeClasses: stringArray(payload.typeClasses) } : {}),
    implemented: payload.implemented === true,
    ...(numberValue(payload.sampleCount) !== undefined ? { sampleCount: numberValue(payload.sampleCount) } : {}),
    ...scope
  };
  return link;
}

function linkSideFromPayload(
  value: unknown,
  fallback: { objectTypeId: string }
): NonNullable<OntologyLinkDefinition["fromSide"]> {
  const side = isRecord(value) ? value : {};
  const objectTypeId = stringValue(side.objectTypeId) ?? fallback.objectTypeId;
  const displayName = localizedText(side.displayName)
    ?? localizedText(side.label)
    ?? objectTypeId;
  return {
    objectTypeId,
    displayName,
    ...(localizedText(side.pluralDisplayName)
      ? { pluralDisplayName: localizedText(side.pluralDisplayName) }
      : {}),
    apiName: stringValue(side.apiName) ?? lowerCamelIdentifier(objectTypeId),
    visibility: displayVisibilityValue(side.visibility) ?? "normal"
  };
}

function lowerCamelIdentifier(value: string): string {
  const parts = value.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return "linkedObject";
  const joined = parts.map((part, index) =>
    index === 0
      ? `${part.charAt(0).toLowerCase()}${part.slice(1)}`
      : `${part.charAt(0).toUpperCase()}${part.slice(1)}`
  ).join("");
  return /^[A-Za-z_]/.test(joined) ? joined : `linked${joined}`;
}

export function queryPatternFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyQueryPattern | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "queryPatterns", "", "Query pattern id is required for ontology promotion."));
    return null;
  }
  const status = stringValue(payload.status);
  const pattern: OntologyQueryPattern & OntologyProjectScopeFields = {
    id,
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    startTypes: stringArray(payload.startTypes),
    traverses: stringArray(payload.traverses),
    tools: stringArray(payload.tools),
    scenarioIds: stringArray(payload.scenarioIds),
    status: status === "ready" || status === "blocked" ? status : "partial",
    ...projectScopeFields(payload)
  };
  return pattern;
}

export function sharedPropertyFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologySharedPropertyDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "sharedProperties", "", "Shared property id is required for ontology promotion."));
    return null;
  }
  const type = stringValue(payload.type) ?? "string";
  const scope = projectScopeFields(payload);
  const structFields = normalizeStructFields(
    payload.structFields,
    issues,
    `shared-property:${id}`,
    id,
    scope
  );
  const status = resourceStatusValue(payload.status);
  const rawRenderHints = stringArray(payload.renderHints);
  const renderHintSet = new Set<string>(ontologyPropertyRenderHints);
  const renderHints = uniqueStrings(rawRenderHints.filter(
    (hint): hint is OntologyPropertyRenderHint => renderHintSet.has(hint)
  )) as OntologyPropertyRenderHint[];
  if (renderHints.length !== new Set(rawRenderHints).size || !ontologyPropertyRenderHintsAreValid(renderHints)) {
    issues.push(issue("error", "sharedProperties", id, `Shared property ${id} has invalid render hints.`));
  }
  return {
    id,
    ...(stringValue(payload.apiName) ? { apiName: stringValue(payload.apiName) } : {}),
    ...(stringValue(payload.rid) ? { rid: stringValue(payload.rid) } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    ...(stringArray(payload.aliases).length ? { aliases: stringArray(payload.aliases) } : {}),
    type,
    objectTypeIds: stringArray(payload.objectTypeIds),
    propertyIds: stringArray(payload.propertyIds),
    ...(stringValue(payload.valueTypeId) ? { valueTypeId: stringValue(payload.valueTypeId) } : {}),
    ...(structFields.length ? { structFields } : {}),
    ...(typeof payload.required === "boolean" ? { required: payload.required } : {}),
    requiredCount: numberValue(payload.requiredCount) ?? 0,
    ...(stringArray(payload.metadataFields).length ? { metadataFields: stringArray(payload.metadataFields) } : {}),
    ...(displayVisibilityValue(payload.displayVisibility) ? { displayVisibility: displayVisibilityValue(payload.displayVisibility) } : {}),
    ...(renderHints.length ? { renderHints } : {}),
    ...(stringArray(payload.typeClasses).length ? { typeClasses: stringArray(payload.typeClasses) } : {}),
    ...(visibilityValue(payload.visibility) ? { visibility: visibilityValue(payload.visibility) } : {}),
    ...(developmentStatusValue(payload.developmentStatus) ? { developmentStatus: developmentStatusValue(payload.developmentStatus) } : {}),
    status,
    ...scope
  };
}

export function groupFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyGroupDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "groups", "", "Group id is required for ontology promotion."));
    return null;
  }
  return {
    id,
    ...(stringValue(payload.apiName) ? { apiName: stringValue(payload.apiName) } : {}),
    ...(stringValue(payload.rid) ? { rid: stringValue(payload.rid) } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    objectTypeIds: stringArray(payload.objectTypeIds),
    ...(typeof payload.searchable === "boolean" ? { searchable: payload.searchable } : {}),
    ...(typeof payload.filterable === "boolean" ? { filterable: payload.filterable } : {}),
    ...(visibilityValue(payload.visibility) ? { visibility: visibilityValue(payload.visibility) } : {}),
    ...(developmentStatusValue(payload.developmentStatus) ? { developmentStatus: developmentStatusValue(payload.developmentStatus) } : {}),
    status: resourceStatusValue(payload.status),
    ...projectScopeFields(payload)
  };
}

export function interfaceFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyInterfaceDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "interfaces", "", "Interface id is required for ontology promotion."));
    return null;
  }
  const implementations = normalizeInterfaceImplementations(payload.implementations);
  const implementedBy = uniqueStrings([
    ...stringArray(payload.implementedBy),
    ...implementations.map((implementation) => implementation.objectTypeId)
  ]);
  return {
    id,
    ...(stringValue(payload.icon) ? { icon: stringValue(payload.icon) } : {}),
    ...(stringValue(payload.apiName) ? { apiName: stringValue(payload.apiName) } : {}),
    ...(stringValue(payload.rid) ? { rid: stringValue(payload.rid) } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    propertyIds: stringArray(payload.propertyIds),
    ...(normalizeInterfacePropertyRequirements(payload.propertyRequirements).length
      ? { propertyRequirements: normalizeInterfacePropertyRequirements(payload.propertyRequirements) }
      : {}),
    ...(normalizeInterfaceLinkTypeConstraints(payload.linkTypeConstraints).length
      ? { linkTypeConstraints: normalizeInterfaceLinkTypeConstraints(payload.linkTypeConstraints) }
      : {}),
    ...(normalizeInterfaceActionTypeConstraints(payload.actionTypeConstraints).length
      ? { actionTypeConstraints: normalizeInterfaceActionTypeConstraints(payload.actionTypeConstraints) }
      : {}),
    ...(implementations.length
      ? { implementations }
      : {}),
    ...(stringArray(payload.extendsInterfaceIds).length ? { extendsInterfaceIds: stringArray(payload.extendsInterfaceIds) } : {}),
    actionTypeIds: stringArray(payload.actionTypeIds),
    implementedBy,
    ...(visibilityValue(payload.visibility) ? { visibility: visibilityValue(payload.visibility) } : {}),
    ...(developmentStatusValue(payload.developmentStatus) ? { developmentStatus: developmentStatusValue(payload.developmentStatus) } : {}),
    status: resourceStatusValue(payload.status),
    ...projectScopeFields(payload)
  };
}

export function valueTypeFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyValueTypeDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "valueTypes", "", "Value type id is required for ontology promotion."));
    return null;
  }
  const baseType = stringValue(payload.baseType) ?? stringValue(payload.type) ?? "string";
  const constraintDefinitions = normalizeValueTypeConstraintDefinitions(payload.constraintDefinitions, id, issues);
  const constraints = uniqueStrings([
    ...stringArray(payload.constraints),
    ...constraintDefinitions.map(formatValueTypeConstraint)
  ]);
  const status = resourceStatusValue(payload.status);
  return {
    id,
    ...(stringValue(payload.apiName) ? { apiName: stringValue(payload.apiName) } : {}),
    ...(stringValue(payload.rid) ? { rid: stringValue(payload.rid) } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    ...(stringValue(payload.version) ? { version: stringValue(payload.version) } : {}),
    ...(stringValue(payload.spaceId) ? { spaceId: stringValue(payload.spaceId) } : {}),
    baseType,
    constraints,
    ...(constraintDefinitions.length ? { constraintDefinitions } : {}),
    ...(primitiveValue(payload.previewValue) !== undefined ? { previewValue: primitiveValue(payload.previewValue) } : {}),
    usedByProperties: stringArray(payload.usedByProperties),
    ...(visibilityValue(payload.visibility) ? { visibility: visibilityValue(payload.visibility) } : {}),
    ...(developmentStatusValue(payload.developmentStatus) ? { developmentStatus: developmentStatusValue(payload.developmentStatus) } : {}),
    status,
    ...projectScopeFields(payload)
  };
}

export function ontologyCodeRepositoryFromPayload(
  payload: Record<string, unknown>,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyCodeRepositoryDefinition | null {
  const id = stringValue(payload.id);
  if (!id) {
    issues.push(issue("error", "ontologyCodeRepositories", "", "Ontology as Code repository id is required for ontology promotion."));
    return null;
  }
  const source = stringValue(payload.source);
  return {
    id,
    ...(stringValue(payload.apiName) ? { apiName: stringValue(payload.apiName) } : {}),
    ...(stringValue(payload.rid) ? { rid: stringValue(payload.rid) } : {}),
    label: localizedText(payload.label) ?? stringValue(payload.name) ?? id,
    description: localizedText(payload.description) ?? id,
    ...(stringValue(payload.repositoryId) ? { repositoryId: stringValue(payload.repositoryId) } : {}),
    ...(stringValue(payload.branch) ? { branch: stringValue(payload.branch) } : {}),
    source: source === "foundry_config" || source === "generated" ? source : "code_repository",
    filePaths: stringArray(payload.filePaths),
    ...(isRecord(payload.ontologyImports) ? { ontologyImports: ontologyCodeRepositoryImportsFromPayload(payload.ontologyImports) } : {}),
    ...(visibilityValue(payload.visibility) ? { visibility: visibilityValue(payload.visibility) } : {}),
    ...(developmentStatusValue(payload.developmentStatus) ? { developmentStatus: developmentStatusValue(payload.developmentStatus) } : {}),
    status: resourceStatusValue(payload.status),
    ...projectScopeFields(payload)
  };
}

export function ontologyCodeRepositoryImportsFromPayload(payload: Record<string, unknown>): OntologyCodeRepositoryDefinition["ontologyImports"] {
  return {
    objectTypeIds: stringArray(payload.objectTypeIds),
    linkTypeIds: stringArray(payload.linkTypeIds),
    interfaceIds: stringArray(payload.interfaceIds)
  };
}

export function normalizeProperties(
  value: unknown,
  issues: PlatformOntologyPromotionValidationIssue[],
  objectTypeId: string,
  scope: OntologyProjectScopeFields = {}
): OntologyPropertyDefinition[] {
  return recordArray(value).map((property) => {
    const id = stringValue(property.id);
    if (!id) {
      issues.push(issue("error", "properties", objectTypeId, `Object type ${objectTypeId} has a property without id.`));
    }
    const type = (stringValue(property.type) as OntologyPropertyType | undefined) || "string";
    const label = localizedText(property.label) ?? stringValue(property.name) ?? id ?? "Property";
    const structFields = normalizeStructFields(
      property.structFields,
      issues,
      objectTypeId,
      id || "property",
      scope
    );
    const rawRenderHints = stringArray(property.renderHints);
    const renderHintSet = new Set<string>(ontologyPropertyRenderHints);
    const renderHints = uniqueStrings(rawRenderHints.filter(
      (hint): hint is OntologyPropertyRenderHint => renderHintSet.has(hint)
    )) as OntologyPropertyRenderHint[];
    if (
      renderHints.length !== new Set(rawRenderHints).size
      || !ontologyPropertyRenderHintsAreValid(renderHints)
    ) {
      issues.push(issue(
        "error",
        "properties",
        id || objectTypeId,
        `Object type ${objectTypeId} property ${id || "property"} has invalid render hints.`
      ));
    }
    return {
      id: id || "property",
      apiName: stringValue(property.apiName) || id || "property",
      rid: stringValue(property.rid) ?? platformOntologyResourceIdentifier({
        kind: "property",
        id: id || "property",
        objectTypeId,
        scope
      }),
      displayVisibility: displayVisibilityValue(property.displayVisibility) ?? "normal",
      developmentStatus: typeDevelopmentStatusValue(property.developmentStatus) ?? "experimental",
      label,
      type,
      ...(stringValue(property.arrayItemType)
        ? { arrayItemType: stringValue(property.arrayItemType) as OntologyPropertyDefinition["arrayItemType"] }
        : {}),
      ...(stringValue(property.structTypeId) ? { structTypeId: stringValue(property.structTypeId) } : {}),
      ...(structFields.length ? { structFields } : {}),
      ...(stringValue(property.mediaSourceRid) ? { mediaSourceRid: stringValue(property.mediaSourceRid) } : {}),
      required: property.required === true,
      ...(stringValue(property.sourceField) ? { sourceField: stringValue(property.sourceField) } : {}),
      ...(localizedText(property.description) ? { description: localizedText(property.description) } : {}),
      ...(stringArray(property.enumValues).length ? { enumValues: stringArray(property.enumValues) } : {}),
      ...(stringValue(property.sharedPropertyId) ? { sharedPropertyId: stringValue(property.sharedPropertyId) } : {}),
      ...(stringValue(property.valueTypeId) ? { valueTypeId: stringValue(property.valueTypeId) } : {}),
      ...(renderHints.length ? { renderHints } : {}),
      ...(stringValue(property.inlineEditActionTypeId)
        ? { inlineEditActionTypeId: stringValue(property.inlineEditActionTypeId) }
        : {})
    };
  });
}

export function normalizeInterfacePropertyRequirements(value: unknown): NonNullable<OntologyInterfaceDefinition["propertyRequirements"]> {
  return recordArray(value).map((property) => {
    const primaryKeyConstraint = stringValue(property.primaryKeyConstraint);
    const visibility = stringValue(property.visibility);
    const renderHintSet = new Set<string>(ontologyPropertyRenderHints);
    const renderHints = uniqueStrings(stringArray(property.renderHints).filter(
      (hint): hint is OntologyPropertyRenderHint => renderHintSet.has(hint)
    )) as OntologyPropertyRenderHint[];
    return {
      propertyId: stringValue(property.propertyId) ?? stringValue(property.id) ?? "property",
      ...(stringValue(property.apiName) ? { apiName: stringValue(property.apiName) } : {}),
      ...(localizedText(property.label) ? { label: localizedText(property.label) } : {}),
      ...(localizedText(property.description) ? { description: localizedText(property.description) } : {}),
      ...(stringValue(property.type) ? { type: stringValue(property.type) } : {}),
      required: property.required !== false,
      ...(stringValue(property.sharedPropertyId) ? { sharedPropertyId: stringValue(property.sharedPropertyId) } : {}),
      ...(stringValue(property.valueTypeId) ? { valueTypeId: stringValue(property.valueTypeId) } : {}),
      ...(primaryKeyConstraint === "required" || primaryKeyConstraint === "forbidden" || primaryKeyConstraint === "allowed"
        ? { primaryKeyConstraint }
        : {}),
      ...(stringArray(property.typeClasses).length ? { typeClasses: stringArray(property.typeClasses) } : {}),
      ...(renderHints.length ? { renderHints } : {}),
      ...(visibility === "prominent" || visibility === "hidden" || visibility === "normal"
        ? { visibility }
        : {})
    };
  });
}

export function normalizeInterfaceLinkTypeConstraints(value: unknown): NonNullable<OntologyInterfaceDefinition["linkTypeConstraints"]> {
  return recordArray(value).map((constraint, index) => {
    const targetKind = stringValue(constraint.targetKind);
    const cardinality = stringValue(constraint.cardinality);
    return {
      id: stringValue(constraint.id) ?? `constraint:${index + 1}`,
      ...(localizedText(constraint.label) ? { label: localizedText(constraint.label) } : {}),
      targetKind: targetKind === "interface" ? "interface" as const : "objectType" as const,
      targetId: stringValue(constraint.targetId) ?? stringValue(constraint.objectTypeId) ?? stringValue(constraint.interfaceId) ?? "",
      cardinality: cardinality === "one_to_one" || cardinality === "many_to_one" || cardinality === "many_to_many"
        ? cardinality
        : "one_to_many",
      required: constraint.required !== false,
      fulfilledByLinkTypeIds: stringArray(constraint.fulfilledByLinkTypeIds)
    };
  });
}

export function normalizeInterfaceActionTypeConstraints(value: unknown): NonNullable<OntologyInterfaceDefinition["actionTypeConstraints"]> {
  return recordArray(value).map((constraint, index) => ({
    id: stringValue(constraint.id) ?? `action-constraint:${index + 1}`,
    ...(localizedText(constraint.label) ? { label: localizedText(constraint.label) } : {}),
    ...(localizedText(constraint.description) ? { description: localizedText(constraint.description) } : {}),
    required: constraint.required !== false,
    parameterConstraints: recordArray(constraint.parameterConstraints).map((parameter, parameterIndex) => ({
      id: stringValue(parameter.id) ?? `parameter:${parameterIndex + 1}`,
      ...(localizedText(parameter.label) ? { label: localizedText(parameter.label) } : {}),
      type: stringValue(parameter.type) ?? "string",
      required: parameter.required !== false
    })),
    fulfilledByActionTypeIds: stringArray(constraint.fulfilledByActionTypeIds)
  }));
}

export function normalizeInterfaceImplementations(value: unknown): NonNullable<OntologyInterfaceDefinition["implementations"]> {
  return recordArray(value).flatMap((implementation) => {
    const objectTypeId = stringValue(implementation.objectTypeId);
    if (!objectTypeId) return [];
    return [{
      objectTypeId,
      propertyMappings: recordArray(implementation.propertyMappings).flatMap((mapping) => {
        const interfacePropertyId = stringValue(mapping.interfacePropertyId);
        const objectPropertyId = stringValue(mapping.objectPropertyId);
        return interfacePropertyId && objectPropertyId ? [{ interfacePropertyId, objectPropertyId }] : [];
      }),
      linkTypeMappings: recordArray(implementation.linkTypeMappings).flatMap((mapping) => {
        const constraintId = stringValue(mapping.constraintId);
        const linkTypeId = stringValue(mapping.linkTypeId);
        return constraintId && linkTypeId ? [{ constraintId, linkTypeId }] : [];
      }),
      actionTypeMappings: recordArray(implementation.actionTypeMappings).flatMap((mapping) => {
        const constraintId = stringValue(mapping.constraintId);
        const actionTypeId = stringValue(mapping.actionTypeId);
        if (!constraintId || !actionTypeId) return [];
        return [{
          constraintId,
          actionTypeId,
          parameterMappings: recordArray(mapping.parameterMappings).flatMap((parameterMapping) => {
            const constraintParameterId = stringValue(parameterMapping.constraintParameterId);
            const actionParameterId = stringValue(parameterMapping.actionParameterId);
            return constraintParameterId && actionParameterId ? [{ constraintParameterId, actionParameterId }] : [];
          })
        }];
      })
    }];
  });
}

export function normalizeValueTypeConstraintDefinitions(
  value: unknown,
  valueTypeId: string,
  issues: PlatformOntologyPromotionValidationIssue[]
): OntologyValueTypeConstraintDefinition[] {
  return recordArray(value).flatMap((constraint, index) => {
    const kind = valueTypeConstraintKindValue(constraint.kind);
    if (!kind) {
      issues.push(issue("warning", "valueTypes", valueTypeId, `Value type ${valueTypeId} has an unsupported constraint kind.`));
      return [];
    }
    return [{
      id: stringValue(constraint.id) ?? `${valueTypeId}:${kind}:${index + 1}`,
      kind,
      ...(localizedText(constraint.label) ? { label: localizedText(constraint.label) } : {}),
      ...(stringArray(constraint.values).length ? { values: stringArray(constraint.values) } : {}),
      ...(typeof constraint.caseSensitive === "boolean" ? { caseSensitive: constraint.caseSensitive } : {}),
      ...(primitiveValue(constraint.min) !== undefined ? { min: primitiveValue(constraint.min) as string | number } : {}),
      ...(primitiveValue(constraint.max) !== undefined ? { max: primitiveValue(constraint.max) as string | number } : {}),
      ...(stringValue(constraint.pattern) ? { pattern: stringValue(constraint.pattern) } : {}),
      ...(typeof constraint.fullMatch === "boolean" ? { fullMatch: constraint.fullMatch } : {}),
      ...(stringValue(constraint.nestedValueTypeId) ? { nestedValueTypeId: stringValue(constraint.nestedValueTypeId) } : {}),
      ...(isRecord(constraint.fieldValueTypeIds) ? { fieldValueTypeIds: stringRecord(constraint.fieldValueTypeIds) } : {})
    }];
  });
}

export function valueTypeConstraintKindValue(value: unknown): OntologyValueTypeConstraintKind | undefined {
  const kind = stringValue(value);
  return kind === "enum" || kind === "range" || kind === "regex" || kind === "rid" || kind === "uuid"
    || kind === "array_unique" || kind === "array_nested" || kind === "struct_fields"
    ? kind
    : undefined;
}

export function formatValueTypeConstraint(constraint: OntologyValueTypeConstraintDefinition): string {
  if (constraint.kind === "enum") return `enum:${constraint.values?.join("|") ?? ""}`;
  if (constraint.kind === "range") return `range:${constraint.min ?? ""}..${constraint.max ?? ""}`;
  if (constraint.kind === "regex") return `regex:${constraint.pattern ?? ""}`;
  return constraint.kind;
}

export function resourceStatusValue(value: unknown): OntologyResourceStatus {
  const status = stringValue(value);
  return status === "ready" || status === "partial" || status === "blocked" || status === "planned"
    ? status
    : "ready";
}

export function visibilityValue(value: unknown): "public" | "project" | "private" | undefined {
  const visibility = stringValue(value);
  return visibility === "public" || visibility === "project" || visibility === "private" ? visibility : undefined;
}

export function developmentStatusValue(value: unknown): "promoted" | "active" | "experimental" | "deprecated" | "example" | "unknown" | undefined {
  const status = stringValue(value);
  return status === "promoted" || status === "active" || status === "experimental" || status === "deprecated" || status === "example" || status === "unknown"
    ? status
    : undefined;
}

export function displayVisibilityValue(value: unknown): "prominent" | "normal" | "hidden" | undefined {
  const visibility = stringValue(value);
  return visibility === "prominent" || visibility === "normal" || visibility === "hidden" ? visibility : undefined;
}

export function objectTypeDevelopmentStatusValue(value: unknown): "promoted" | "active" | "experimental" | "deprecated" | "example" | undefined {
  const status = stringValue(value);
  return status === "promoted" || status === "active" || status === "experimental" || status === "deprecated" || status === "example"
    ? status
    : undefined;
}

export function typeDevelopmentStatusValue(value: unknown): "active" | "experimental" | "deprecated" | "example" | undefined {
  const status = stringValue(value);
  return status === "active" || status === "experimental" || status === "deprecated" || status === "example"
    ? status
    : undefined;
}

export function primitiveValue(value: unknown): string | number | boolean | undefined {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : undefined;
}

export function stringRecord(value: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, item]) => [key, stringValue(item) ?? ""])
      .filter(([, item]) => item)
  );
}

export function implicitDataSources(
  sourceIds: string[],
  existing: OntologyDataSourceDefinition[]
): OntologyDataSourceDefinition[] {
  const existingIds = new Set(existing.map((item) => item.id));
  return uniqueStrings(sourceIds)
    .filter((id) => isImplicitDataSourceId(id) && !existingIds.has(id))
    .map(implicitDataSourceDefinition);
}

export function recordImplicitDataSourceIds(
  sourceIds: string[],
  promoted: PlatformOntologyPromotionPromoted
): void {
  for (const sourceId of uniqueStrings(sourceIds).filter(isImplicitDataSourceId)) {
    promoted.dataSourceIds.push(sourceId);
  }
}

export function isImplicitDataSourceId(id: string): boolean {
  return id.startsWith("generated:") || isOntologyProjectDatasetDataSourceId(id);
}

export function implicitDataSourceDefinition(id: string): OntologyDataSourceDefinition {
  const projectDataset = ontologyProjectDatasetDataSourceDefinition(id);
  if (projectDataset) return projectDataset;
  return {
    id,
    label: `Generated dataset ${id.replace(/^generated:/, "")}`,
    kind: "local_store",
    status: "ready",
    description: "Generated platform dataset declared by an ontology object type draft.",
    evidence: ["Foundry Config ontology promotion validation"]
  };
}

export function upsertByScopedId<T extends { id: string }>(
  items: T[],
  item: T,
  options: { canonicalId?: (id: string) => string; merge?: (previous: T | undefined, next: T) => T } = {}
): void {
  const canonicalId = options.canonicalId ?? ((id: string) => id);
  const id = canonicalId(item.id);
  const index = items.findIndex((candidate) =>
    canonicalId(candidate.id) === id && definitionScopesSame(candidate, item)
  );
  const replacement = options.merge ? options.merge(items[index], item) : item;
  if (index >= 0) items[index] = replacement;
  else items.push(replacement);
}

export function definitionSpaceId(value: unknown): string | undefined {
  return isRecord(value) ? stringValue(value.spaceId) : undefined;
}

export function definitionScopesSame(left: unknown, right: unknown): boolean {
  const leftSpaceId = definitionSpaceId(left);
  const rightSpaceId = definitionSpaceId(right);
  if (leftSpaceId || rightSpaceId) return leftSpaceId === rightSpaceId;
  const rightScope = isRecord(right) ? projectScopeFields(right) : {};
  return projectScopesSame(left, rightScope);
}

export function scopedDefinitionKey(item: { id: string }): string {
  const spaceId = definitionSpaceId(item);
  if (spaceId) return [item.id, "space", spaceId].join("\u0000");
  const scope = isRecord(item) ? projectScopeFields(item) : {};
  return [item.id, scope.projectId ?? "", scope.resourceId ?? "", scope.resourceType ?? ""].join("\u0000");
}

export function projectScopesSame(value: unknown, scope: OntologyProjectScopeFields): boolean {
  if (!isRecord(value)) return !scope.projectId;
  const valueScope = projectScopeFields(value);
  if (!scope.projectId && !valueScope.projectId) return true;
  if (scope.projectId !== valueScope.projectId) return false;
  if ((scope.resourceId ?? "") !== (valueScope.resourceId ?? "")) return false;
  if ((scope.resourceType ?? "") !== (valueScope.resourceType ?? "")) return false;
  return true;
}

export function duplicateIds(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}

export function projectScopeFields(payload: Record<string, unknown>, fallback: OntologyProjectScopeFields = {}): OntologyProjectScopeFields {
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : {};
  const projectId = stringValue(payload.projectId) ?? stringValue(binding.projectId) ?? fallback.projectId;
  if (!projectId) return {};
  const resourceId = stringValue(payload.resourceId) ?? stringValue(binding.resourceId) ?? fallback.resourceId;
  const resourceType = stringValue(payload.resourceType) ?? stringValue(binding.resourceType) ?? fallback.resourceType;
  const resourceName = stringValue(payload.resourceName) ?? stringValue(binding.resourceName) ?? fallback.resourceName;
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    projectBinding: {
      projectId,
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(resourceName ? { resourceName } : {})
    }
  };
}

export function projectScopeMatches(value: unknown, scope: OntologyProjectScopeFields): boolean {
  if (!scope.projectId) return true;
  if (!isRecord(value)) return false;
  const valueScope = projectScopeFields(value);
  if (valueScope.projectId !== scope.projectId) return false;
  if (scope.resourceId && valueScope.resourceId !== scope.resourceId) return false;
  if (scope.resourceType && valueScope.resourceType !== scope.resourceType) return false;
  return true;
}

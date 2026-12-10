export type { OntologyCleanupPriority, OntologyCleanupFlagId, OntologyCleanupAction, OntologyCleanupFlagSetting, OntologyCleanupSettings, OntologyCleanupUsage, OntologyCleanupCandidate, OntologyCleanupUsageCoverage, OntologyCleanupResponse, OntologyCleanupSettingsUpdateRequest, OntologyCleanupSnoozeRequest, OntologyCleanupObjectTypes } from './domains/ontology/ontology_cleanup.js';
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelReadModel
} from "./platform_dataset_kernel.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";
import type { PlatformObjectSpatialProjection } from "./objects.js";
export { parseOntologyObjectSourceEvidence } from "./domains/ontology/ontology_object_source_evidence.js";
import type {
  OntologyArrayItemType,
  OntologyPropertyType
} from "./ontology_property_types.js";
import type { LocalizedText, OntologyDataSourceKind, OntologyObjectBackingMode, OntologyObjectCategory, OntologyObjectStorageVersion, OntologyObjectTypeDevelopmentStatus, OntologyObjectTypeId, OntologyStructFieldDefinition, OntologyTypeDevelopmentStatus } from "./domains/ontology/ontology_storage_contracts.js";
import { ontologyResourceBinding, ontologyScopedResourceKey, type OntologyDefinitionScope, type OntologyProjectBinding, type OntologyProjectScope, type OntologyResourceBinding } from "./domains/ontology/ontology_project_binding.js";

export {
  ontologyCanonicalPropertyTypes,
  ontologyLegacyPropertyTypes,
  ontologySupportedPropertyTypes,
  ontologyWritablePropertyTypes
} from "./ontology_property_types.js";
export type {
  OntologyArrayItemType,
  OntologyCanonicalPropertyType,
  OntologyLegacyPropertyType,
  OntologyPropertyType
} from "./ontology_property_types.js";
export { ontologyStructFieldTypes, type LocalizedText, type OntologyDataSourceKind, type OntologyObjectBackingMode, type OntologyObjectCategory, type OntologyObjectStorageVersion, type OntologyObjectTypeDevelopmentStatus, type OntologyObjectTypeId, type OntologyStructFieldDefinition, type OntologyStructFieldType, type OntologyTypeDevelopmentStatus } from "./domains/ontology/ontology_storage_contracts.js";
export {
  ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX,
  ontologyProjectDatasetDataSourceId,
  parseOntologyProjectDatasetDataSourceId,
  type PlatformOntologyDatasetDataSourceBinding
} from "./domains/ontology/ontology_storage_contracts.js";
export type { OntologyBranchObjectIndexEntry, OntologyBranchObjectIndexStatus, OntologyWorkingStatePreviewObjectTypeStatus, OntologyWorkingStatePreviewStatus, OntologyWorkingStatePreviewStatusResponse } from "./domains/ontology/ontology_working_state_contracts.js";
export { canonicalOntologySharedPropertyId, ontologySharedPropertyIdsEqual } from "./domains/ontology/ontology_shared_property_ids.js";
export {
  ontologyInterfaceContract,
  ontologyInterfaceLinkDirection,
  ontologyInterfaceLinkMatches,
  ontologyInterfaceLinkTargetIds,
  ontologyInterfacePropertyAllowsPrimaryKey,
  type OntologyInterfaceContract
} from "./domains/ontology/ontology_interface_contract.js";

export { ontologyResourceBinding, ontologyScopedResourceKey, type OntologyProjectBinding, type OntologyProjectScope, type OntologyResourceBinding };
export { ontologyDefinitionScope, ontologyLinkTypeCandidates, ontologyObjectTypeMatchesResourceBinding, ontologyObjectTypeReference, resolveOntologyLinkObjectType, type OntologyDefinitionScope, type OntologyObjectTypeReference } from "./domains/ontology/ontology_project_binding.js";

export function ontologyPropertyTypeIsTemporal(type: string): boolean {
  return type === "date" || type === "timestamp" || type === "datetime";
}

export function ontologyPropertyTypeIsNumeric(type: string): boolean {
  return ["integer", "short", "byte", "long", "float", "double", "decimal", "number"].includes(type);
}

export function ontologyPropertyTypeAcceptsSourceType(propertyType: string, sourceType: string): boolean {
  const property = normalizedOntologyPhysicalType(propertyType);
  const source = normalizedOntologyPhysicalType(sourceType);
  if (!property || !source) return true;
  if (property === source) return true;
  if (property === "string") return ["string", "uuid"].includes(source);
  if (property === "integer") return ["byte", "short", "integer", "long"].includes(source);
  if (property === "decimal") return ["byte", "short", "integer", "long", "float", "double", "decimal"].includes(source);
  if (property === "timestamp") return source === "timestamp";
  if (property === "array") return source === "array";
  return false;
}

export function normalizedOntologyPhysicalType(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "_");
  const aliases: Record<string, string> = {
    bigint: "long",
    bool: "boolean",
    char: "string",
    datetime: "timestamp",
    double_precision: "double",
    int: "integer",
    int2: "short",
    int4: "integer",
    int8: "long",
    list: "array",
    numeric: "decimal",
    real: "float",
    smallint: "short",
    text: "string",
    tinyint: "byte",
    timestamptz: "timestamp",
    varchar: "string"
  };
  return aliases[normalized] ?? normalized;
}

export type OntologyPropertyKeyEligibility = "valid" | "discouraged" | "invalid";
export type OntologyObjectIndexStatus = "ready" | "indexing" | "stale" | "unavailable";
export type OntologyTypeDisplayVisibility = "prominent" | "normal" | "hidden";
export type OntologyOperationalStatus = "ready" | "running" | "partial" | "blocked" | "failed" | "not_started" | "unknown";
export const ontologyPropertyRenderHints = [
  "disable_formatting",
  "identifier",
  "keywords",
  "long_text",
  "low_cardinality",
  "selectable",
  "sortable",
  "searchable",
  "leading_wildcards",
  "regex_queries"
] as const;
export type OntologyPropertyRenderHint = typeof ontologyPropertyRenderHints[number];
export type OntologyNumericFormattingStyle =
  | "number"
  | "currency"
  | "unit"
  | "percentage"
  | "prefix_suffix"
  | "fixed_values";
export type OntologyNumericFormattingNotation = "standard" | "compact" | "scientific" | "engineering";
export type OntologyDateTimeFormattingStyle =
  | "date"
  | "date_time_long"
  | "date_time_short"
  | "iso_instant"
  | "relative"
  | "time";

export interface OntologyNumericValueFormatting {
  kind: "numeric";
  style: OntologyNumericFormattingStyle;
  useGrouping?: boolean;
  notation?: OntologyNumericFormattingNotation;
  currencyCode?: string;
  unit?: string;
  prefix?: string;
  suffix?: string;
  fixedValues?: Array<{ value: number; label: string }>;
}

export interface OntologyDateTimeValueFormatting {
  kind: "date_time";
  style: OntologyDateTimeFormattingStyle;
  /** IANA timezone, or `viewer` to use the application user's current timezone. */
  timeZone?: string;
}

export interface OntologyIdentifierValueFormatting {
  kind: "foundry_id" | "resource_rid" | "artifact_gid";
}

export type OntologyPropertyValueFormatting =
  | OntologyNumericValueFormatting
  | OntologyDateTimeValueFormatting
  | OntologyIdentifierValueFormatting;
export type OntologyConditionalFormattingOperator =
  | "equals"
  | "not_equals"
  | "greater_than"
  | "greater_than_or_equal"
  | "less_than"
  | "less_than_or_equal"
  | "contains"
  | "is_empty";
export type OntologyConditionalFormattingIntent = "none" | "primary" | "success" | "warning" | "danger";
export type OntologyConditionalFormattingAlignment = "left" | "center" | "right";

export type OntologyConditionalFormattingOperand =
  | { kind: "constant"; value: string | number | boolean }
  | { kind: "property"; propertyId: string };

export interface OntologyConditionalFormattingStyle {
  intent?: OntologyConditionalFormattingIntent;
  color?: string;
  alignment?: OntologyConditionalFormattingAlignment;
}

export type OntologyConditionalFormattingRule =
  | {
      id: string;
      kind: "standard";
      propertyId: string;
      operator: OntologyConditionalFormattingOperator;
      operand?: OntologyConditionalFormattingOperand;
      negate?: boolean;
      formatting: OntologyConditionalFormattingStyle;
    }
  | {
      id: string;
      kind: "always";
      formatting: OntologyConditionalFormattingStyle;
    }
  | {
      id: string;
      kind: "math";
      expression: string;
      negate?: boolean;
      formatting: OntologyConditionalFormattingStyle;
    };
export interface OntologyPropertyTypeClass {
  kind: string;
  name: string;
}

const ontologyPropertyRenderHintsRequiringSearchable = new Set<OntologyPropertyRenderHint>([
  "low_cardinality",
  "selectable",
  "sortable",
  "leading_wildcards",
  "regex_queries"
]);

export function ontologyPropertyRenderHintsAreValid(
  renderHints: readonly OntologyPropertyRenderHint[] | undefined
): boolean {
  if (!renderHints?.length) return true;
  return renderHints.includes("searchable")
    || !renderHints.some((hint) => ontologyPropertyRenderHintsRequiringSearchable.has(hint));
}

const ontologyNumericPropertyTypes = new Set([
  "byte",
  "short",
  "integer",
  "long",
  "float",
  "double",
  "decimal",
  "number"
]);

export function ontologyPropertyValueFormattingKinds(
  propertyType: string
): OntologyPropertyValueFormatting["kind"][] {
  const type = propertyType.trim().toLowerCase();
  if (ontologyNumericPropertyTypes.has(type)) return ["numeric"];
  if (type === "date" || type === "timestamp" || type === "datetime") return ["date_time"];
  if (type === "string") return ["foundry_id", "resource_rid", "artifact_gid"];
  return [];
}

export function ontologyPropertyValueFormattingValidation(
  propertyType: string,
  valueFormatting: unknown
): string[] {
  if (valueFormatting === undefined || valueFormatting === null) return [];
  if (typeof valueFormatting !== "object" || Array.isArray(valueFormatting)) {
    return ["value formatting must be an object"];
  }
  const formatting = valueFormatting as Record<string, unknown>;
  const kind = typeof formatting.kind === "string" ? formatting.kind : "";
  const allowedKinds = ontologyPropertyValueFormattingKinds(propertyType);
  if (!allowedKinds.includes(kind as OntologyPropertyValueFormatting["kind"])) {
    return [`${kind || "unknown"} value formatting is not supported for ${propertyType}`];
  }
  if (kind === "numeric") {
    const supportedStyles = new Set<OntologyNumericFormattingStyle>([
      "number",
      "currency",
      "unit",
      "percentage",
      "prefix_suffix",
      "fixed_values"
    ]);
    const style = typeof formatting.style === "string" ? formatting.style : "";
    if (!supportedStyles.has(style as OntologyNumericFormattingStyle)) {
      return ["numeric value formatting requires a supported style"];
    }
    if (style === "currency" && !nonEmptyString(formatting.currencyCode)) {
      return ["currency formatting requires a currency code"];
    }
    if (style === "unit" && !nonEmptyString(formatting.unit)) {
      return ["unit formatting requires a unit"];
    }
    if (style === "prefix_suffix" && !nonEmptyString(formatting.prefix) && !nonEmptyString(formatting.suffix)) {
      return ["prefix/suffix formatting requires a prefix or suffix"];
    }
    if (
      style === "fixed_values"
      && (!Array.isArray(formatting.fixedValues)
        || !formatting.fixedValues.length
        || formatting.fixedValues.some((entry) =>
          typeof entry !== "object"
          || entry === null
          || Array.isArray(entry)
          || typeof (entry as Record<string, unknown>).value !== "number"
          || !nonEmptyString((entry as Record<string, unknown>).label)
        ))
    ) {
      return ["fixed value formatting requires numeric values with labels"];
    }
  }
  if (kind === "date_time") {
    const supportedStyles = new Set<OntologyDateTimeFormattingStyle>([
      "date",
      "date_time_long",
      "date_time_short",
      "iso_instant",
      "relative",
      "time"
    ]);
    if (!supportedStyles.has(formatting.style as OntologyDateTimeFormattingStyle)) {
      return ["date and time formatting requires a supported style"];
    }
  }
  return [];
}

export function ontologyConditionalFormattingValidation(
  conditionalFormatting: unknown,
  propertyIds: readonly string[] = []
): string[] {
  if (conditionalFormatting === undefined || conditionalFormatting === null) return [];
  if (!Array.isArray(conditionalFormatting)) return ["conditional formatting must be an array"];
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const knownPropertyIds = new Set(propertyIds);
  conditionalFormatting.forEach((candidate, index) => {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
      errors.push(`conditional formatting rule ${index + 1} must be an object`);
      return;
    }
    const rule = candidate as Record<string, unknown>;
    const id = typeof rule.id === "string" ? rule.id.trim() : "";
    if (!id) errors.push(`conditional formatting rule ${index + 1} requires an id`);
    else if (seenIds.has(id)) errors.push(`conditional formatting rule id ${id} is duplicated`);
    else seenIds.add(id);
    const kind = typeof rule.kind === "string" ? rule.kind : "";
    if (kind === "standard") {
      const propertyId = typeof rule.propertyId === "string" ? rule.propertyId.trim() : "";
      if (!propertyId) errors.push(`conditional formatting rule ${id || index + 1} requires a property`);
      else if (knownPropertyIds.size && !knownPropertyIds.has(propertyId)) {
        errors.push(`conditional formatting rule ${id || index + 1} references unknown property ${propertyId}`);
      }
      const operator = typeof rule.operator === "string" ? rule.operator : "";
      const operators = new Set<OntologyConditionalFormattingOperator>([
        "equals",
        "not_equals",
        "greater_than",
        "greater_than_or_equal",
        "less_than",
        "less_than_or_equal",
        "contains",
        "is_empty"
      ]);
      if (!operators.has(operator as OntologyConditionalFormattingOperator)) {
        errors.push(`conditional formatting rule ${id || index + 1} requires a supported operator`);
      }
      if (operator !== "is_empty") {
        const operand = rule.operand;
        if (typeof operand !== "object" || operand === null || Array.isArray(operand)) {
          errors.push(`conditional formatting rule ${id || index + 1} requires a comparison value`);
        } else {
          const value = operand as Record<string, unknown>;
          if (value.kind === "property") {
            const operandPropertyId = typeof value.propertyId === "string" ? value.propertyId.trim() : "";
            if (!operandPropertyId) {
              errors.push(`conditional formatting rule ${id || index + 1} requires a comparison property`);
            } else if (knownPropertyIds.size && !knownPropertyIds.has(operandPropertyId)) {
              errors.push(`conditional formatting rule ${id || index + 1} references unknown property ${operandPropertyId}`);
            }
          } else if (value.kind !== "constant" || !("value" in value)) {
            errors.push(`conditional formatting rule ${id || index + 1} has an invalid comparison value`);
          }
        }
      }
    } else if (kind === "math") {
      if (!nonEmptyString(rule.expression)) {
        errors.push(`conditional formatting rule ${id || index + 1} requires a math expression`);
      }
    } else if (kind !== "always") {
      errors.push(`conditional formatting rule ${id || index + 1} requires a supported rule kind`);
    }
    const formatting = rule.formatting;
    if (typeof formatting !== "object" || formatting === null || Array.isArray(formatting)) {
      errors.push(`conditional formatting rule ${id || index + 1} requires formatting`);
      return;
    }
    const style = formatting as Record<string, unknown>;
    if (
      style.color !== undefined
      && (typeof style.color !== "string" || !/^#[0-9a-f]{6}$/i.test(style.color))
    ) {
      errors.push(`conditional formatting rule ${id || index + 1} has an invalid color`);
    }
  });
  return errors;
}

export function ontologyPropertyTypeClassesValidation(typeClasses: unknown): string[] {
  if (typeClasses === undefined || typeClasses === null) return [];
  if (!Array.isArray(typeClasses)) return ["type classes must be an array"];
  const errors: string[] = [];
  const seen = new Set<string>();
  typeClasses.forEach((candidate, index) => {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
      errors.push(`type class ${index + 1} must be an object`);
      return;
    }
    const typeClass = candidate as Record<string, unknown>;
    const kind = typeof typeClass.kind === "string" ? typeClass.kind.trim() : "";
    const name = typeof typeClass.name === "string" ? typeClass.name.trim() : "";
    if (!kind || !name) {
      errors.push(`type class ${index + 1} requires kind and name`);
      return;
    }
    const key = `${kind}\u0000${name}`;
    if (seen.has(key)) errors.push(`type class ${kind}:${name} is duplicated`);
    seen.add(key);
  });
  return errors;
}

function nonEmptyString(value: unknown): boolean {
  return typeof value === "string" && Boolean(value.trim());
}

export function ontologyPropertyPrimaryKeyEligibility(type: string): OntologyPropertyKeyEligibility {
  if (type === "string" || type === "integer" || type === "short" || type === "enum") return "valid";
  if (["date", "timestamp", "datetime", "boolean", "byte", "long", "number"].includes(type)) return "discouraged";
  return "invalid";
}

export function ontologyPropertyTitleKeyEligibility(
  type: string,
  arrayItemType?: string
): OntologyPropertyKeyEligibility {
  if (type === "array") {
    return arrayItemType && ontologyPropertyTitleKeyEligibility(arrayItemType) === "valid"
      ? "valid"
      : "invalid";
  }
  if ([
    "vector",
    "object",
    "struct",
    "media_reference",
    "time_series",
    "geotemporal_series",
    "attachment",
    "geoshape",
    "marking"
  ].includes(type)) return "invalid";
  return "valid";
}

export interface OntologyObjectIndexState {
  status: OntologyObjectIndexStatus;
  activeOntologyVersionId?: string;
  snapshotId?: string;
  snapshotOntologyVersionId?: string;
  indexedAt?: string;
}

export interface OntologyPropertyDefinition {
  id: string;
  label: LocalizedText;
  type: OntologyPropertyType;
  arrayItemType?: OntologyArrayItemType;
  /** @deprecated Struct fields belong to the property itself, not to a Value Type. */
  structTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
  apiName?: string;
  rid?: string;
  displayVisibility?: OntologyTypeDisplayVisibility;
  developmentStatus?: OntologyTypeDevelopmentStatus;
  required?: boolean;
  sourceField?: string;
  description?: LocalizedText;
  enumValues?: string[];
  sharedPropertyId?: string;
  valueTypeId?: string;
  renderHints?: OntologyPropertyRenderHint[];
  valueFormatting?: OntologyPropertyValueFormatting;
  conditionalFormatting?: OntologyConditionalFormattingRule[];
  typeClasses?: OntologyPropertyTypeClass[];
  /** Object Explorer/Object View inline edit Action selected in the property Interaction tab. */
  inlineEditActionTypeId?: string;
}

/**
 * Versioned ingestion-time conversion from a projected point CRS into the
 * canonical WGS84 properties consumed by the Object Index and Map.
 */
export interface OntologyProjectedPointCoordinateTransform {
  id: string;
  kind: "projected_point";
  source: {
    srid: number;
    proj4Definition: string;
    eastingPropertyId: string;
    northingPropertyId: string;
    axisOrder: "easting_northing";
  };
  target: {
    srid: 4326;
    longitudePropertyId: string;
    latitudePropertyId: string;
    axisOrder: "longitude_latitude";
  };
}

export type OntologyCoordinateTransformDefinition = OntologyProjectedPointCoordinateTransform;

export type OntologyRelationshipCandidateConfidence = "high" | "medium" | "review";
export type OntologyRelationshipCandidateCardinality =
  | "one-to-one"
  | "one-to-many"
  | "many-to-one"
  | "many-to-many";
export type OntologyRelationshipCandidateRecommendation =
  | "direct_link"
  | "shared_dimension"
  | "review_only";

export interface OntologyRelationshipCandidateEndpoint {
  objectTypeId: OntologyObjectTypeId;
  propertyId: string;
  sourceField: string;
  populatedRows: number;
  distinctValues: number;
  uniquenessRatio: number;
}

/** Data-backed relationship suggestion; never an automatically published link. */
export interface OntologyRelationshipCandidate {
  candidateId: string;
  semanticKey: string;
  from: OntologyRelationshipCandidateEndpoint;
  to: OntologyRelationshipCandidateEndpoint;
  suggestedCardinality: OntologyRelationshipCandidateCardinality;
  recommendation: OntologyRelationshipCandidateRecommendation;
  confidence: OntologyRelationshipCandidateConfidence;
  evidence: {
    intersectingDistinctValues: number;
    fromDistinctCoverage: number;
    toDistinctCoverage: number;
    fromMatchedRows: number;
    toMatchedRows: number;
    valuesTruncated: boolean;
    reasons: string[];
  };
}

export interface OntologyRelationshipDimensionHubCandidate extends OntologyRelationshipCandidateEndpoint {
  connectedEndpoints: number;
  matchedRowsAcrossEndpoints: number;
}

export interface OntologyRelationshipDimensionPlan {
  semanticKey: string;
  candidateCount: number;
  endpointCount: number;
  memberObjectTypeIds: OntologyObjectTypeId[];
  hubCandidates: OntologyRelationshipDimensionHubCandidate[];
  diagnostics: string[];
}

export interface OntologyRelationshipCandidatesResponse {
  kind: "ontology_relationship_candidates";
  projectId: string;
  generatedAt: string;
  scannedRows: number;
  scannedObjectTypes: number;
  candidateCount: number;
  candidates: OntologyRelationshipCandidate[];
  dimensionPlans?: OntologyRelationshipDimensionPlan[];
  diagnostics: string[];
}

export interface OntologyTimeSeriesPropertyDefinition {
  propertyId: string;
  valueType: "number";
}

export interface OntologyEventMetadataDefinition {
  /** Timestamp property marking when the event starts or occurs. */
  startTimePropertyId: string;
  /** Optional timestamp property marking the end of a period event. */
  endTimePropertyId?: string;
  /** Optional Ontology property carrying the configured event intent/severity. */
  intentPropertyId?: string;
}

export type OntologyObjectSelectionPanel =
  | "properties"
  | "series"
  | "events"
  | "object_view";

export interface OntologyPanelObjectViewSection {
  id: string;
  title?: LocalizedText;
  propertyIds: string[];
  columns?: 1 | 2;
}

export interface OntologyPanelObjectViewDefinition {
  id: string;
  title?: LocalizedText;
  sections: OntologyPanelObjectViewSection[];
}

export interface OntologyObjectSecurityPolicySummary {
  id: string;
  label: LocalizedText;
  status: OntologyOperationalStatus;
  propertyIds?: string[];
  markingIds?: string[];
  organizationIds?: string[];
  classificationIds?: string[];
  principalRequirements?: OntologySecurityPrincipalRequirements;
  condition?: OntologySecurityConditionExpression;
}

export interface OntologySecurityPrincipalRequirements {
  /** A configured dimension is mandatory; any value within that dimension may match. */
  userIds?: string[];
  groupIds?: string[];
  /** @deprecated Resource roles belong to the project boundary, not row or property policy evaluation. */
  roleIds?: string[];
  /** @deprecated Account permissions are enforced before object policy evaluation, not inside it. */
  permissionIds?: string[];
}

export type OntologySecurityValueSource =
  | { kind: "literal"; value: unknown }
  | { kind: "object_property"; propertyId: string }
  | {
      kind: "principal";
      attribute:
        | "id"
        | "groups"
        | "roles"
        | "permissions"
        | "organizationIds"
        | "markingIds"
        | "classificationIds"
        | string;
    };

export type OntologySecurityConditionOperator =
  | "equals"
  | "not_equals"
  | "in"
  | "contains"
  | "overlaps"
  | "exists";

export type OntologySecurityConditionExpression =
  | {
      kind: "comparison";
      left: OntologySecurityValueSource;
      operator: OntologySecurityConditionOperator;
      right?: OntologySecurityValueSource;
    }
  | {
      kind: "group";
      operator: "all" | "any";
      clauses: OntologySecurityConditionExpression[];
    }
  | {
      kind: "not";
      clause: OntologySecurityConditionExpression;
    };

export interface OntologyObjectSecurityMetadata {
  sourceEvidence?: import("./domains/ontology/ontology_object_source_evidence.js").OntologyObjectSourceEvidence;
  inheritance: "datasource" | "override" | "unknown";
  objectPolicies: OntologyObjectSecurityPolicySummary[];
  propertyPolicies: OntologyObjectSecurityPolicySummary[];
  canTestPolicies?: boolean;
  evaluatedAt?: string;
}

export interface OntologyObjectPipelineStage {
  id: string;
  label?: LocalizedText;
  status: OntologyOperationalStatus;
  progressPercent?: number;
}

export interface OntologyObjectRuntimeMetadata {
  objectStorageStatus?: OntologyOperationalStatus;
  schemaStatus?: OntologyOperationalStatus;
  pipelineStages?: OntologyObjectPipelineStage[];
  recordsPreviewAvailable?: boolean;
  observedAt?: string;
}

export interface OntologyObjectTypeDeprecationMetadata {
  /** User-facing explanation of why consumers should migrate away from this type. */
  reason: LocalizedText;
  /** ISO-8601 deadline after which the deprecated type may be considered for cleanup. */
  deadline: string;
  /** Optional governed replacement in the same visible Ontology scope. */
  replacementObjectTypeId?: OntologyObjectTypeId;
}

/** Map/Vertex traversal behavior published from the Object Type capabilities tab. */
export interface OntologyObjectTypeSearchAroundCapability {
  /** Never expose this intermediary type directly; expose its transitive links. */
  linkMergeAlways?: boolean;
  /** First-hop link types that may enter this intermediary type. */
  incomingLinkTypeIdsToMerge?: string[];
  /** Second-hop link types that may leave this intermediary type. */
  outgoingLinkTypeIdsToMerge?: string[];
}

export interface OntologyObjectTypeDefinition extends OntologyProjectScope {
  id: OntologyObjectTypeId;
  apiName?: string;
  rid?: string;
  pluralName?: LocalizedText;
  displayVisibility?: OntologyTypeDisplayVisibility;
  developmentStatus?: OntologyObjectTypeDevelopmentStatus;
  deprecation?: OntologyObjectTypeDeprecationMetadata;
  label: LocalizedText;
  description: LocalizedText;
  /** Blueprint icon configured for this Object Type in Ontology Manager. */
  icon?: string;
  /** Optional Blueprint icon color configured for this Object Type. */
  iconColor?: string;
  category: OntologyObjectCategory;
  primaryKey: string;
  displayField: string;
  dataSources: string[];
  properties: OntologyPropertyDefinition[];
  /** Explicitly published time-series properties available to applications. */
  timeSeriesProperties?: OntologyTimeSeriesPropertyDefinition[];
  /** Event capability configured on the Object Type in Ontology Manager. */
  event?: OntologyEventMetadataDefinition;
  /** Governed Search Around behavior configured in Ontology Manager. */
  searchAround?: OntologyObjectTypeSearchAroundCapability;
  /** Configured Panel Object View consumed by applications such as Map. */
  panelObjectView?: OntologyPanelObjectViewDefinition;
  /** Preferred application selection panel for this Object Type. */
  defaultSelectionPanel?: OntologyObjectSelectionPanel;
  /** Versioned semantic bindings used to build spatial Object Index projections. */
  spatial?: PlatformObjectSpatialProjection;
  /** Versioned ingestion transforms that populate canonical semantic properties. */
  coordinateTransforms?: OntologyCoordinateTransformDefinition[];
  tools: string[];
  groups?: string[];
  interfaces?: string[];
  sampleCount?: number;
  sampleIds?: string[];
  /** Exact project-scoped count from the version-matched Object Index. */
  objectCount?: number;
  objectCountStatus?: OntologyObjectIndexStatus;
  security?: OntologyObjectSecurityMetadata;
  runtime?: OntologyObjectRuntimeMetadata;
  kernel?: PlatformDatasetKernelMetadata;
  sourceBlueprint?: Record<string, unknown> & {
    kind?: string;
    outputName?: string;
    manualEditsAllowed?: boolean;
    writeMode?: "mutable" | "append_only_governed";
    userEditPolicy?: OntologyObjectUserEditPolicy;
  };
}

export type OntologyObjectEditConflictStrategy = "apply_user_edits" | "apply_most_recent";

export interface OntologyObjectEditConflictResolution {
  dataSourceId: string;
  propertyIds: string[];
  strategy: OntologyObjectEditConflictStrategy;
  /**
   * Datasource-backed UTC datetime property used to compare source freshness
   * with the object edit time when `apply_most_recent` is selected.
   */
  sourceTimestampPropertyId?: string;
}

export interface OntologyObjectUserEditPolicy {
  historyEnabled: boolean;
  storeAllProperties: boolean;
  requireActionLogs: boolean;
  conflictResolution: OntologyObjectEditConflictResolution[];
}

export interface OntologyLinkSideDefinition {
  objectTypeId: OntologyObjectTypeId;
  displayName: LocalizedText;
  pluralDisplayName?: LocalizedText;
  apiName: string;
  visibility: OntologyTypeDisplayVisibility;
}

export type OntologyLinkJoinMethod = "foreign_key" | "property" | "dataset" | "object_type";

export interface OntologyLinkGeneratedJoinResource {
  projectId: string;
  resourceId: string;
  resourceName: string;
}

export interface OntologyLinkDatasetJoinMapping {
  dataSourceId: string;
  fromColumn: string;
  toColumn: string;
  fromProperty: string;
  toProperty: string;
  generatedResource?: OntologyLinkGeneratedJoinResource;
}

export interface OntologyLinkBackingObjectMapping {
  objectTypeId: OntologyObjectTypeId;
  fromProperty: string;
  toProperty: string;
}

export interface OntologyLinkDefinition extends OntologyProjectScope {
  id: string; apiName?: string;
  rid?: string;
  developmentStatus?: OntologyTypeDevelopmentStatus;
  label: LocalizedText;
  from: OntologyObjectTypeId;
  to: OntologyObjectTypeId;
  fromSide?: OntologyLinkSideDefinition;
  toSide?: OntologyLinkSideDefinition;
  joinMethod?: OntologyLinkJoinMethod;
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
  sourceProperty?: string;
  targetProperty?: string;
  unresolvedTargetPolicy?: "reject" | "omit";
  datasetJoin?: OntologyLinkDatasetJoinMapping;
  backingObject?: OntologyLinkBackingObjectMapping;
  description: LocalizedText;
  dataSources: string[];
  resolverTools: string[];
  typeClasses?: string[];
  implemented: boolean;
  sampleCount?: number;
  kernel?: PlatformDatasetKernelMetadata;
}

export interface OntologyDataSourceDefinition extends OntologyProjectScope {
  id: string;
  label: LocalizedText;
  kind: OntologyDataSourceKind;
  status: "ready" | "partial" | "blocked";
  description: LocalizedText;
  evidence: string[];
  objectBackingMode?: OntologyObjectBackingMode;
  objectStorageVersion?: OntologyObjectStorageVersion;
  mirrorGovernance?: OntologyMirrorGovernanceMetadata;
  kernel?: PlatformDatasetKernelMetadata;
}

export interface OntologyQueryPattern extends OntologyProjectScope {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  startTypes: OntologyObjectTypeId[];
  traverses: string[];
  tools: string[];
  scenarioIds: string[];
  status: "ready" | "partial" | "blocked";
  kernel?: PlatformDatasetKernelMetadata;
}

export interface OntologyMirrorGovernanceMetadata {
  source: "data_connection_mirror";
  sourceId: string;
  syncId?: string;
  runId?: string;
  mirrorId?: string;
  schemaDigest?: string;
  fieldFingerprint: string;
  artifactIds: string[];
  publicationMode: "auto_published_projection";
  reviewState: OntologyMirrorGovernanceReviewState;
  schemaChange?: OntologyMirrorSchemaChangeMetadata;
  evidence: string[];
}

export type OntologyMirrorGovernanceReviewState =
  | "published_without_manual_approval"
  | "schema_changed_review_approved"
  | "schema_changed_review_recommended";

export type OntologyMirrorSchemaChangeStatus = "first_seen" | "unchanged" | "changed";

export interface OntologyMirrorSchemaChangeMetadata {
  status: OntologyMirrorSchemaChangeStatus;
  changedAt: string;
  previousFieldFingerprint?: string;
  previousSchemaDigest?: string;
  addedFields: string[];
  removedFields: string[];
  changedFields: string[];
}

export type OntologySourceMappingStatus =
  | "unmapped"
  | "mapped"
  | "review_required"
  | "ready"
  | "in_review"
  | "active"
  | "rejected"
  | "stale";

export type OntologySourcePromotionState =
  | "candidate"
  | "draft"
  | "in_review"
  | "active"
  | "rejected"
  | "superseded";

export interface OntologySourcePromotionMetadata {
  state: OntologySourcePromotionState;
  targetObjectTypeId: string;
  targetObjectTypeBinding?: OntologyResourceBinding;
  workingStateId?: string;
  requestedAt?: string;
  requestedBy?: string;
  activatedAt?: string;
  activatedBy?: string;
  ontologyVersionId?: string;
  previousMappingId?: string;
}

export interface OntologySourceFieldMapping {
  sourceField: string;
  sourceType?: string;
  targetPropertyId?: string;
  nullable?: boolean;
  description?: LocalizedText;
}

/**
 * Physical source evidence that can back, or be proposed to back, a semantic
 * object type. Source mapping identity is intentionally separate from object
 * type identity so a sync artifact cannot silently become a semantic resource.
 */
export interface OntologySourceMappingDefinition extends OntologyProjectScope {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  sourceId: string;
  sourceInstanceId?: string;
  syncId?: string;
  runId?: string;
  mirrorId?: string;
  artifactId: string;
  entityId: string;
  dataSourceId: string;
  schemaVersion?: string;
  schemaDigest?: string;
  fieldFingerprint: string;
  status: OntologySourceMappingStatus;
  targetObjectTypeId?: string;
  primaryKeyField?: string;
  displayField?: string;
  fields: OntologySourceFieldMapping[];
  rowCount?: number;
  observedAt?: string;
  evidence: string[];
  mirrorGovernance?: OntologyMirrorGovernanceMetadata;
  promotion?: OntologySourcePromotionMetadata;
}

export function ontologySourceMappingMatchesTargetBinding(
  mapping: Pick<OntologySourceMappingDefinition, "projectId" | "projectBinding" | "promotion">,
  objectType: OntologyProjectScope
): boolean {
  const binding = mapping.promotion?.targetObjectTypeBinding;
  if (binding === undefined) return true;
  const scope = ontologyResourceBinding(objectType);
  return (mapping.projectId ?? mapping.projectBinding?.projectId) === (objectType.projectId ?? objectType.projectBinding?.projectId)
    && scope.resourceId === binding.resourceId
    && scope.resourceType === binding.resourceType;
}

export function ontologySourceMappingAppliesToObjectType(
  mapping: Pick<OntologySourceMappingDefinition, "status" | "targetObjectTypeId" | "dataSourceId">,
  objectTypeId: string,
  backingDataSourceIds: ReadonlySet<string>
): boolean {
  return mapping.status !== "rejected"
    && mapping.status !== "stale"
    && (!mapping.targetObjectTypeId || mapping.targetObjectTypeId === objectTypeId)
    && (backingDataSourceIds.size > 0
      ? backingDataSourceIds.has(mapping.dataSourceId)
      : mapping.targetObjectTypeId === objectTypeId);
}

export type OntologyCatalogHealthIssueCode =
  | "duplicate_semantic_id"
  | "duplicate_api_name"
  | "missing_display_field"
  | "missing_primary_key"
  | "missing_properties"
  | "invalid_property_mapping"
  | "orphan_link_endpoint"
  | "invalid_link_cardinality"
  | "incompatible_interface_contract"
  | "source_missing"
  | "source_stale"
  | "source_inaccessible"
  | "source_schema_change"
  | "source_schema_incompatible"
  | "primary_key_non_unique"
  | "primary_key_non_deterministic"
  | "working_state_stale"
  | "unreviewed_protected_change"
  | "unsafe_breaking_usage"
  | "indexing_failed"
  | "branch_registry_invalid"
  | "runtime_registry_diverged";

export interface OntologyCatalogHealthIssue {
  code: OntologyCatalogHealthIssueCode;
  detail: string;
  resourceId: string;
  resourceKind: "object_type" | "link_type" | "source_mapping" | "interface" | "action_type" | "function" | "working_state" | "runtime";
  /** Empty scope explicitly selects a global definition. Older findings may omit it. */
  resourceScope?: OntologyDefinitionScope;
  severity: "error" | "warning";
  blocksPublication: boolean;
  evidence: string[];
}

export type OntologyHealthObservationStatus = "open" | "acknowledged" | "resolved" | "waived";

export interface OntologyHealthObservation extends OntologyCatalogHealthIssue {
  issueId: string;
  status: OntologyHealthObservationStatus;
  firstObservedAt: string;
  lastObservedAt: string;
  occurrenceCount: number;
  ontologyVersionId?: string;
  owner?: string;
  remediation?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export type OntologyResourceStatus = "ready" | "partial" | "blocked" | "planned";

export type OntologyResourceVisibility = "public" | "project" | "private";
export type OntologyResourceDevelopmentStatus = "promoted" | "active" | "experimental" | "deprecated" | "example" | "unknown";

export interface OntologyResourceMetadata {
  apiName?: string;
  rid?: string;
  visibility?: OntologyResourceVisibility;
  developmentStatus?: OntologyResourceDevelopmentStatus;
  indexingIssueCount?: number;
}

export interface OntologyInterfacePropertyRequirement {
  propertyId: string;
  apiName?: string;
  label?: LocalizedText;
  description?: LocalizedText;
  type?: OntologyPropertyType | string;
  required: boolean;
  sharedPropertyId?: string;
  valueTypeId?: string;
  primaryKeyConstraint?: "allowed" | "required" | "forbidden";
  typeClasses?: string[];
  renderHints?: OntologyPropertyRenderHint[];
  visibility?: OntologyTypeDisplayVisibility;
}

export interface OntologyInterfaceLinkTypeConstraint {
  id: string;
  label?: LocalizedText;
  targetKind: "objectType" | "interface";
  targetId: string;
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
  required: boolean;
  fulfilledByLinkTypeIds: string[];
}

export interface OntologyInterfaceActionParameterConstraint {
  id: string;
  label?: LocalizedText;
  type: string;
  required: boolean;
}

export interface OntologyInterfaceActionTypeConstraint {
  id: string;
  label?: LocalizedText;
  description?: LocalizedText;
  required: boolean;
  parameterConstraints: OntologyInterfaceActionParameterConstraint[];
  fulfilledByActionTypeIds: string[];
}

export interface OntologyInterfacePropertyMapping {
  interfacePropertyId: string;
  objectPropertyId: string;
}

export interface OntologyInterfaceLinkTypeMapping {
  constraintId: string;
  linkTypeId: string;
}

export interface OntologyInterfaceActionParameterMapping {
  constraintParameterId: string;
  actionParameterId: string;
}

export interface OntologyInterfaceActionTypeMapping {
  constraintId: string;
  actionTypeId: string;
  parameterMappings: OntologyInterfaceActionParameterMapping[];
}

export interface OntologyInterfaceImplementationDefinition {
  objectTypeId: OntologyObjectTypeId;
  propertyMappings: OntologyInterfacePropertyMapping[];
  linkTypeMappings: OntologyInterfaceLinkTypeMapping[];
  actionTypeMappings: OntologyInterfaceActionTypeMapping[];
}

export type OntologyValueTypeConstraintKind =
  | "enum"
  | "range"
  | "regex"
  | "rid"
  | "uuid"
  | "array_unique"
  | "array_nested"
  | "struct_fields";

export {
  ontologyValueTypeConstraintFingerprint,
  ontologyValueTypeConstraintSummary,
  ontologyValueTypeVersionGreaterThan
} from "./domains/ontology/ontology_value_type_policy.js";

export interface OntologyValueTypeConstraintDefinition {
  id: string;
  kind: OntologyValueTypeConstraintKind;
  label?: LocalizedText;
  values?: string[];
  caseSensitive?: boolean;
  min?: string | number;
  max?: string | number;
  pattern?: string;
  fullMatch?: boolean;
  nestedValueTypeId?: string;
  fieldValueTypeIds?: Record<string, string>;
}

export interface OntologyCodeRepositoryImports {
  objectTypeIds: OntologyObjectTypeId[];
  linkTypeIds: string[];
  interfaceIds: string[];
}

export interface OntologySharedPropertyDefinition extends OntologyProjectScope, OntologyResourceMetadata {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  aliases?: string[];
  type: OntologyPropertyType | string;
  objectTypeIds: OntologyObjectTypeId[];
  propertyIds: string[];
  valueTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  required?: boolean;
  requiredCount: number;
  metadataFields?: string[];
  displayVisibility?: OntologyTypeDisplayVisibility;
  renderHints?: OntologyPropertyRenderHint[];
  typeClasses?: string[];
  status: OntologyResourceStatus;
}

export interface OntologyGroupDefinition extends OntologyProjectScope, OntologyResourceMetadata {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  objectTypeIds: OntologyObjectTypeId[];
  searchable?: boolean;
  filterable?: boolean;
  status: OntologyResourceStatus;
}

export interface OntologyInterfaceDefinition extends OntologyProjectScope, OntologyResourceMetadata {
  id: string;
  icon?: string;
  searchable?: boolean;
  label: LocalizedText;
  description: LocalizedText;
  propertyIds: string[];
  propertyRequirements?: OntologyInterfacePropertyRequirement[];
  linkTypeConstraints?: OntologyInterfaceLinkTypeConstraint[];
  actionTypeConstraints?: OntologyInterfaceActionTypeConstraint[];
  implementations?: OntologyInterfaceImplementationDefinition[];
  extendsInterfaceIds?: string[];
  actionTypeIds: string[];
  implementedBy: OntologyObjectTypeId[];
  status: OntologyResourceStatus;
}

export interface OntologyValueTypeDefinition extends OntologyProjectScope, OntologyResourceMetadata {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  version?: string;
  spaceId?: string;
  editableInProject?: boolean;
  baseType: OntologyPropertyType | string;
  constraints: string[];
  constraintDefinitions?: OntologyValueTypeConstraintDefinition[];
  previewValue?: string | number | boolean;
  usedByProperties: string[];
  status: OntologyResourceStatus;
}

export interface OntologyCodeRepositoryDefinition extends OntologyProjectScope, OntologyResourceMetadata {
  id: string;
  label: LocalizedText;
  description: LocalizedText;
  repositoryId?: string;
  branch?: string;
  source: "foundry_config" | "code_repository" | "generated";
  filePaths: string[];
  ontologyImports?: OntologyCodeRepositoryImports;
  status: OntologyResourceStatus;
}

export interface OntologyGraphSummary {
  nodeTypes: number;
  linkTypes: number;
  dataSources: number;
  queryPatterns: number;
  implementedLinks: number;
  sampleNodes: number;
  sharedProperties?: number;
  groups?: number;
  interfaces?: number;
  valueTypes?: number;
  ontologyCodeRepositories?: number;
}

export interface OntologyConfigurationFileStatus {
  path: string;
  loaded: boolean;
  bytes?: number;
  error?: string;
}

export interface OntologyConfigurationStatus {
  configured: boolean;
  root: string;
  mode: "configuration_required" | "configured_overlay";
  files: OntologyConfigurationFileStatus[];
  validation: {
    ok: boolean;
    errors: string[];
    warnings: string[];
  };
  review?: {
    owner?: string;
    approvedBy?: string;
    approvedAt?: string;
    changeTicket?: string;
    notes?: string[];
  };
}

/**
 * A project-scoped Ontology Manager branch. `main` is the protected default
 * branch; feature branches isolate saved ontology working states until they
 * are reviewed and published back to main.
 */
export type OntologyBranchStatus = "active" | "archived";

export interface OntologyBranch {
  branchId: string;
  projectId: string;
  name: string;
  title: string;
  description?: string;
  sourceBranchId?: string;
  baseVersion: string;
  status: OntologyBranchStatus;
  protected: boolean;
  isDefault: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  archivedAt?: string;
  archivedBy?: string;
}

export interface OntologyBranchesResponse {
  ok: true;
  kind: "ontology_branches";
  generatedAt: string;
  projectId: string;
  currentVersion: string;
  defaultBranchId: "main";
  branches: OntologyBranch[];
}

export interface OntologyBranchCreateRequest {
  projectId: string;
  name?: string;
  title: string;
  description?: string;
  fromBranchId?: string;
}

export interface OntologyBranchArchiveRequest {
  projectId: string;
  expectedUpdatedAt?: string;
}

export interface OntologyBranchRestoreRequest {
  projectId: string;
  expectedUpdatedAt?: string;
}

export interface OntologyRegistryResponse {
  ok: boolean;
  kind: "ontology_registry";
  generatedAt: string;
  version: string;
  summary: OntologyGraphSummary;
  objectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
  dataSources: OntologyDataSourceDefinition[];
  queryPatterns: OntologyQueryPattern[];
  sourceMappings: OntologySourceMappingDefinition[];
  objectIndex?: OntologyObjectIndexState;
  sharedProperties?: OntologySharedPropertyDefinition[];
  groups?: OntologyGroupDefinition[];
  interfaces?: OntologyInterfaceDefinition[];
  valueTypes?: OntologyValueTypeDefinition[];
  ontologyCodeRepositories?: OntologyCodeRepositoryDefinition[];
  kernel?: PlatformDatasetKernelReadModel;
  storage?: OntologyStorageKernelMetadata;
  configuration: OntologyConfigurationStatus;
  governance: {
    configurable: boolean;
    graphDatabase: boolean;
    versionedDefinitions: boolean;
    approvalRequiredForChanges: boolean;
    notes: string[];
  };
  gaps: string[];
  nextActions: string[];
}

/**
 * Project-scoped preview returned by the Ontology Manager metadata repair
 * workflow. The preview contains the exact definitions that will be placed in
 * a governed Foundry Config draft; it never mutates the active registry.
 */
export interface OntologyMetadataBackfillIssue {
  code: "missing_object_type" | "missing_plural_display_name" | "duplicate_side_api_name";
  linkId: string;
  field: "fromSide" | "toSide";
  detail: string;
}

export interface OntologyMetadataBackfillObjectPlan {
  objectType: OntologyObjectTypeDefinition;
  changedFields: string[];
}

export interface OntologyMetadataBackfillLinkPlan {
  link: OntologyLinkDefinition;
  changedFields: string[];
  issues: OntologyMetadataBackfillIssue[];
}

export interface OntologyMetadataBackfillPreviewResponse {
  ok: true;
  kind: "ontology_metadata_backfill_preview";
  generatedAt: string;
  projectId: string;
  publishable: boolean;
  objectPlans: OntologyMetadataBackfillObjectPlan[];
  linkPlans: OntologyMetadataBackfillLinkPlan[];
  issues: OntologyMetadataBackfillIssue[];
  summary: {
    objectTypes: number;
    links: number;
    changedObjectTypes: number;
    changedLinks: number;
    issues: number;
  };
}

export interface OntologySourceMappingCatalogContext {
  projectId: string;
  branchId: string;
  branchReference?: string;
  objectTypes: OntologyObjectTypeDefinition[];
  dataSources: OntologyDataSourceDefinition[];
}

export interface OntologyWorkingCatalogContext extends OntologyHealthScope {
  registry: OntologyRegistryResponse;
}

export interface OntologyCatalogResponse {
  ok: boolean;
  kind: "ontology_catalog";
  generatedAt: string;
  baseVersion: string;
  workingVersion?: string;
  canonicalObjectTypes: OntologyObjectTypeDefinition[];
  draftObjectTypes: OntologyObjectTypeDefinition[];
  draftLinks?: OntologyLinkDefinition[];
  sourceMappings: OntologySourceMappingDefinition[];
  sourceMappingContext?: OntologySourceMappingCatalogContext;
  workingContext?: OntologyWorkingCatalogContext;
  links: OntologyLinkDefinition[];
  healthIssues: OntologyCatalogHealthIssue[];
  summary: {
    canonicalObjectTypes: number;
    draftObjectTypes: number;
    draftLinks?: number;
    sourceMappings: number;
    links: number;
    healthIssues: number;
    blockingHealthIssues: number;
  };
}

export type OntologyVersionState = "active" | "superseded";

/**
 * Immutable semantic commit. The mutable catalog is only a projection of the
 * version selected by OntologyActiveVersion; callers never edit this record.
 */
export interface OntologyVersion {
  versionId: string;
  state: OntologyVersionState;
  parentVersionId?: string;
  registryBaseVersion: string;
  contentHash: string;
  workingStateId: string;
  workingStateRevision: number;
  publishedAt: string;
  publishedBy: string;
  affectedResources: OntologyVersionResource[];
  definitionCount: number;
  sourceMappingIds: string[];
  changeSet: Record<string, unknown>;
  publishReceiptId?: string;
}

export interface OntologyActiveVersion {
  versionId: string;
  activatedAt: string;
  activatedBy: string;
  previousVersionId?: string;
}

export interface OntologyVersionsResponse {
  ok: true;
  kind: "ontology_versions";
  generatedAt: string;
  activeVersion?: OntologyActiveVersion;
  versions: OntologyVersion[];
  supportsExactResourceBindingRestore?: true;
  nextCursor: string | null;
}

export interface OntologyHealthScope {
  projectId: string;
  branchId: string;
  branchReference?: string;
}

export interface OntologyHealthResponse {
  ok: true;
  kind: "ontology_health";
  generatedAt: string;
  scope?: OntologyHealthScope;
  activeVersion?: OntologyActiveVersion;
  summary: {
    total: number;
    open: number;
    acknowledged: number;
    resolved: number;
    waived: number;
    blocking: number;
    errors: number;
    warnings: number;
  };
  observations: OntologyHealthObservation[];
  nextCursor: string | null;
  updatedObservation?: OntologyHealthObservation;
}

export interface OntologySourcePromotionRequest {
  targetObjectTypeId: string;
  /** An empty binding selects the project-level definition. Omit only for a uniquely resolvable legacy target. */
  targetObjectTypeBinding?: OntologyResourceBinding;
  targetObjectType?: OntologyObjectTypeDefinition;
  title?: string;
  notes?: string[];
  primaryKeyField?: string;
  displayField?: string;
  fieldMappings?: OntologySourceFieldMapping[];
  expectedSchemaDigest?: string;
  replaceDataSourceId?: string;
}

export interface OntologySourcePromotionResponse {
  ok: true;
  kind: "ontology_source_promotion";
  generatedAt: string;
  sourceMappingId: string;
  targetObjectTypeId: string;
  workingState: OntologyWorkingState;
}

export type OntologyWorkingStateResourceKind =
  | "ontology"
  | "object_type"
  | "action_type"
  | "link_type"
  | "data_source"
  | "source_mapping"
  | "query_pattern"
  | "shared_property"
  | "group"
  | "interface"
  | "value_type"
  | "ontology_code_repository";

export interface OntologyWorkingStateResourceRef {
  kind: OntologyWorkingStateResourceKind;
  id: string;
  label?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface OntologyVersionResource extends OntologyWorkingStateResourceRef {
  deleted?: true;
}

export interface OntologyWorkingStateResourceSnapshot {
  resource: OntologyWorkingStateResourceRef;
  exists: boolean;
  value?: Record<string, unknown>;
}

export interface OntologyWorkingStateProtectionPolicy {
  policyId: string;
  resource: OntologyWorkingStateResourceRef;
  permissionModel: "project";
  protected: boolean;
  requiredApprovals: number;
  requireDistinctApprover: boolean;
}

export type OntologyWorkingStateReviewDecision = "approved" | "rejected";

export interface OntologyWorkingStateResourceReview {
  resource: OntologyWorkingStateResourceRef;
  reviewer: string;
  decision: OntologyWorkingStateReviewDecision;
  decidedAt: string;
  comment?: string;
  administrativeOverride?: boolean;
  administrativeOverrideReason?: string;
}

export type OntologyWorkingStatePolicyIssueCode =
  | "project_permissioning_required"
  | "resource_approval_required"
  | "resource_review_rejected";

export interface OntologyWorkingStatePolicyIssue {
  code: OntologyWorkingStatePolicyIssueCode;
  severity: "error";
  resource: OntologyWorkingStateResourceRef;
  policyId: string;
  detail: string;
  blocksPublication: true;
}

export interface OntologyWorkingStateMergeChecks {
  projectPermissioning: "passed" | "failed";
  conflicts: "passed" | "failed";
  validation: "passed" | "failed" | "pending";
  schemaMigrations: "passed" | "failed" | "pending";
  approvals: "passed" | "failed" | "pending";
  ready: boolean;
}

export type OntologyWorkingStateConflictCode =
  | "base_version_unavailable"
  | "base_version_stale"
  | "resource_created"
  | "resource_modified"
  | "resource_deleted";

export interface OntologyWorkingStateConflict {
  code: OntologyWorkingStateConflictCode;
  severity: "error";
  resource: OntologyWorkingStateResourceRef;
  baseVersion: string;
  currentVersion: string;
  fieldPaths: string[];
  detail: string;
  blocksPublication: true;
}

export type OntologyWorkingStateConflictResolutionStrategy = "use_main" | "keep_working" | "custom";

export interface OntologyWorkingStateFieldResolution {
  fieldPath: string;
  strategy: OntologyWorkingStateConflictResolutionStrategy;
  value?: unknown;
}

export interface OntologyWorkingStateConflictResolution {
  resource: OntologyWorkingStateResourceRef;
  strategy?: OntologyWorkingStateConflictResolutionStrategy;
  customValue?: Record<string, unknown>;
  fieldResolutions?: OntologyWorkingStateFieldResolution[];
}

export interface OntologyWorkingStateConflictResolutionRecord extends OntologyWorkingStateConflictResolution {
  resolvedAt: string;
  resolvedBy: string;
  previousBaseVersion: string;
  resolvedAgainstVersion: string;
}

export type OntologySchemaBreakingChangeCode =
  | "object_type_deleted"
  | "definition_source_retired"
  | "input_data_sources_changed"
  | "primary_key_changed"
  | "active_property_api_name_changed"
  | "active_property_removed"
  | "property_id_changed"
  | "property_removed"
  | "property_type_changed"
  | "struct_field_removed"
  | "struct_field_type_changed";

export type OntologySchemaMigrationStrategy =
  | "drop_all_edits"
  | "retain_all_edits"
  | "retain_property_edits"
  | "move_all_edits"
  | "drop_property_edits"
  | "move_property_edits"
  | "cast_property_edits"
  | "drop_struct_field_edits"
  | "move_struct_field_edits"
  | "cast_struct_field_edits";

export interface OntologySchemaBreakingChange {
  changeId: string;
  code: OntologySchemaBreakingChangeCode;
  resource: OntologyWorkingStateResourceRef;
  objectTypeId: string;
  propertyId?: string;
  targetPropertyId?: string;
  structFieldId?: string;
  before?: unknown;
  after?: unknown;
  editImpact: "unknown";
  allowedStrategies: OntologySchemaMigrationStrategy[];
  recommendedStrategy?: OntologySchemaMigrationStrategy;
  migrationSupported: boolean;
  detail: string;
  blocksPublication: true;
}

export interface OntologySchemaMigrationInstruction {
  changeId: string;
  strategy: OntologySchemaMigrationStrategy;
  targetPropertyId?: string;
  targetStructFieldId?: string;
  justification?: string;
}

export interface OntologySchemaMigrationPlan {
  planId: string;
  status: "ready";
  changeFingerprint: string;
  instructions: OntologySchemaMigrationInstruction[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface OntologyWorkingStateMetadata {
  baseVersion: string;
  branchId?: string;
  affectedResources: OntologyWorkingStateResourceRef[];
  baseSnapshots: OntologyWorkingStateResourceSnapshot[];
  protectionPolicies?: OntologyWorkingStateProtectionPolicy[];
  lastConflictResolutions?: OntologyWorkingStateConflictResolutionRecord[];
  breakingChanges?: OntologySchemaBreakingChange[];
  schemaMigrationPlan?: OntologySchemaMigrationPlan;
  checkedAgainstVersion?: string;
  conflicts?: OntologyWorkingStateConflict[];
  rebasedAt?: string;
  rebasedBy?: string;
}

export interface OntologyWorkingState {
  workingStateId: string;
  draftKind: "ontology_object_type" | "ontology" | "action_type";
  title: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  baseVersion: string;
  branchId?: string;
  currentVersion: string;
  workingVersion: string;
  revision: number;
  phase: "draft" | "validated" | "in_review" | "published" | "rejected";
  stale: boolean;
  rebaseRequired: boolean;
  affectedResources: OntologyWorkingStateResourceRef[];
  baseSnapshots?: OntologyWorkingStateResourceSnapshot[];
  changes: Record<string, unknown>;
  conflicts: OntologyWorkingStateConflict[];
  breakingChanges: OntologySchemaBreakingChange[];
  schemaMigrationPlan?: OntologySchemaMigrationPlan;
  schemaMigrationIssues: string[];
  protectionPolicies: OntologyWorkingStateProtectionPolicy[];
  resourceReviews: OntologyWorkingStateResourceReview[];
  policyIssues: OntologyWorkingStatePolicyIssue[];
  mergeChecks: OntologyWorkingStateMergeChecks;
  publicationErrors?: string[];
  validation?: {
    ok: boolean;
    checkedAt: string;
    errors: string[];
    warnings: string[];
  };
  proposal?: {
    requestedBy?: string;
    requestedAt?: string;
    reviewer?: string;
    changeTicket?: string;
    notes?: string[];
    approvedBy?: string;
    approvedAt?: string;
    rejectedBy?: string;
    rejectedAt?: string;
    resourceReviews?: OntologyWorkingStateResourceReview[];
  };
  canRequestReview: boolean;
  canPublish: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  publishedAt?: string;
  publishedBy?: string;
  publishedVersion?: string;
}

export interface OntologyWorkingStatesResponse {
  ok: true;
  kind: "ontology_working_states";
  generatedAt: string;
  currentVersion: string;
  summary: {
    total: number;
    draft: number;
    validated: number;
    inReview: number;
    conflicted: number;
    published: number;
    rejected: number;
  };
  workingStates: OntologyWorkingState[];
}

export interface OntologyWorkingStateResponse {
  ok: true;
  kind: "ontology_working_state";
  generatedAt: string;
  workingState: OntologyWorkingState;
}

export interface OntologyWorkingStateRebaseRequest {
  actor?: string;
  expectedRevision?: number;
}

export interface OntologyWorkingStateResourceReviewRequest {
  actor?: string;
  resource: OntologyWorkingStateResourceRef;
  decision: OntologyWorkingStateReviewDecision;
  comment?: string;
  administrativeOverrideReason?: string;
  expectedRevision?: number;
}

export interface OntologyWorkingStateResourceReviewBatchRequest
  extends Omit<OntologyWorkingStateResourceReviewRequest, "resource" | "expectedRevision"> {
  resources: OntologyWorkingStateResourceRef[];
  expectedRevision: number;
}

export interface OntologyWorkingStateConflictResolutionRequest {
  actor?: string;
  resolutions: OntologyWorkingStateConflictResolution[];
  expectedRevision?: number;
}

export interface OntologySchemaMigrationPlanRequest {
  actor?: string;
  instructions: OntologySchemaMigrationInstruction[];
  expectedRevision?: number;
}

export interface OntologyWorkingStateHistoryEvent {
  eventId: string;
  eventType: string;
  workingStateId: string;
  actor?: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

export interface OntologyWorkingStateHistoryResponse {
  ok: true;
  kind: "ontology_working_state_history";
  generatedAt: string;
  workingStateId: string;
  events: OntologyWorkingStateHistoryEvent[];
}

export interface OntologyOverlayRefreshResult {
  ok: boolean;
  generatedAt: string;
  overlays: number;
  errors: string[];
  warnings: string[];
  latestPublishedAt?: string;
  latestPublishedVersion?: string;
}

export interface OntologyConfigurationRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  configuration: OntologyRegistryResponse["configuration"];
  governance: OntologyRegistryResponse["governance"];
  gaps: string[];
  nextActions: string[];
}

export interface OntologyValidationRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  validation: OntologyRegistryResponse["configuration"]["validation"];
  configured: boolean;
  mode: OntologyRegistryResponse["configuration"]["mode"];
  files: OntologyRegistryResponse["configuration"]["files"];
}

export interface OntologyObjectTypesRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  objectTypes: OntologyObjectTypeDefinition[];
  kernel?: PlatformDatasetKernelReadModel;
  storage?: OntologyStorageKernelMetadata;
}

export interface OntologyObjectTypeRouteResponse {
  ok: true;
  generatedAt: string;
  version: string;
  objectType: OntologyObjectTypeDefinition;
  kernel?: PlatformDatasetKernelReadModel;
  storage?: OntologyStorageKernelMetadata;
}

export interface OntologyLinksRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  links: OntologyLinkDefinition[];
  kernel?: PlatformDatasetKernelReadModel;
  storage?: OntologyStorageKernelMetadata;
}

export type OntologyStorageReadSurfaceSource =
  | "ontology_registry_projection"
  | "ontology_object_types_projection"
  | "ontology_object_type_projection"
  | "ontology_links_projection";

export interface OntologyStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: OntologyStorageReadSurfaceSource;
}

export interface OntologyStorageKernelMetadata {
  readSurface: OntologyStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
}

export interface OntologySharedPropertiesRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  sharedProperties: OntologySharedPropertyDefinition[];
}

export interface OntologyGroupsRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  groups: OntologyGroupDefinition[];
}

export interface OntologyInterfacesRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  interfaces: OntologyInterfaceDefinition[];
}

export interface OntologyValueTypesRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  valueTypes: OntologyValueTypeDefinition[];
}

export interface OntologyCodeRepositoriesRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  repositories: OntologyCodeRepositoryDefinition[];
}

export type OntologyGeneratedActionKind = "create" | "modify" | "delete";
export type OntologyActionSubmitterScope = "organization" | "group" | "user";

export interface OntologyObjectTypeCreationProperty {
  id: string;
  apiName?: string;
  label?: string;
  type: string;
  arrayItemType?: OntologyArrayItemType;
  structTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
  required: boolean;
  sourceField?: string;
  developmentStatus?: OntologyTypeDevelopmentStatus;
  displayVisibility?: OntologyTypeDisplayVisibility;
}

export interface OntologyActionSubmitterOption {
  scope: OntologyActionSubmitterScope;
  principalId: string;
  icon: string;
}

export interface OntologyObjectTypeCreationPreviewRequest {
  backingMode?: "generated" | "existing";
  datasourceId?: string;
  backingDatasetName?: string;
  backingDatasetLocation?: string;
  permissionDatasetLocation?: string;
  name?: string;
  pluralName?: string;
  icon?: string;
  iconColor?: string;
  developmentStatus?: OntologyObjectTypeDevelopmentStatus;
  displayVisibility?: OntologyTypeDisplayVisibility;
  groupIds?: string[];
  id?: string;
  description?: string;
  properties?: OntologyObjectTypeCreationProperty[];
  primaryKey?: string;
  titleProperty?: string;
  interfaceIds?: string[];
  generatedActionKinds?: OntologyGeneratedActionKind[];
  actionSubmission?: {
    scope: OntologyActionSubmitterScope;
    principalId?: string;
  };
}

export interface OntologyGeneratedActionPreview {
  kind: OntologyGeneratedActionKind;
  id: string;
  objectTypeId: string;
  objectName: string;
  propertyIds: string[];
  primaryKey?: string;
}

export interface OntologyObjectTypeCreationPreviewResponse {
  ok: true;
  kind: "ontology_object_type_creation_preview";
  generatedAt: string;
  defaults: {
    properties: OntologyObjectTypeCreationProperty[];
    backingDatasetName: string;
    backingDatasetLocation: string;
    backingDatasetLocations: string[];
    developmentStatus: OntologyObjectTypeDevelopmentStatus;
    displayVisibility: OntologyTypeDisplayVisibility;
    groupIds: string[];
    interfaceIds: string[];
    generatedActionKinds: OntologyGeneratedActionKind[];
    submitterScopes: OntologyActionSubmitterOption[];
  };
  normalized: Required<Pick<OntologyObjectTypeCreationPreviewRequest, "backingMode" | "name" | "id" | "description">> & {
    datasourceId?: string;
    backingDatasetName?: string;
    backingDatasetLocation?: string;
    permissionDatasetLocation?: string;
    pluralName: string;
    icon: string;
    iconColor: string;
    developmentStatus: OntologyObjectTypeDevelopmentStatus;
    displayVisibility: OntologyTypeDisplayVisibility;
    groupIds: string[];
    properties: OntologyObjectTypeCreationProperty[];
    primaryKey?: string;
    titleProperty?: string;
    interfaceIds: string[];
    generatedActionKinds: OntologyGeneratedActionKind[];
    actionSubmission: {
      scope: OntologyActionSubmitterScope;
      principalId: string;
    };
    actionIds: string[];
  };
  generatedActions: OntologyGeneratedActionPreview[];
  provenance: {
    provider: "ontology_creation_policy";
    diagnostics: string[];
  };
}

export type {
  OntologyDiscoverPreferences,
  OntologyDiscoverPreferencesResponse,
  OntologyDiscoverPreferencesUpdateRequest,
  OntologyDiscoverSectionId,
  OntologyObjectUsageResponse,
  OntologyUsageBreakdown, OntologyUsageDailyPoint,
  OntologyUsageOperation,
  OntologyUsageRecordRequest,
} from "./domains/ontology/ontology_usage.js";

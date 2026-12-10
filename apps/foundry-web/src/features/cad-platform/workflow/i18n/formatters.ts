import { type Copy } from "./types";
import { messages } from "./messages";

export function displayEnum(value: string, locale: unknown, labels: Readonly<Record<string, keyof Copy>>): string {
  const code = value.trim().toLowerCase(), key = Object.hasOwn(labels, code) ? labels[code] : undefined;
  return key ? messages(locale)[key] : value || messages(locale).unknown;
}

export function displayCadUnit(value: string, locale: unknown): string {
  if (value === "m2") return "m²";
  if (value === "m3") return "m³";
  return displayEnum(value, locale, {depicted_component_candidate: "candidateGroup", cad_reference: "blockRef", count: "sourceCount",
    unknown: "unknown", unconfirmed: "unknown", source_unit: "sourceUnitUnconfirmed", unitless: "unitless"});
}

export function displayCadEntityType(value: string, locale: unknown): string {
  return displayEnum(value, locale, {line: "entityLine", arc: "entityArc", circle: "entityCircle", ellipse: "entityEllipse",
    polyline: "entityPolyline", lwpolyline: "entityLightweightPolyline", spline: "entitySpline", text: "entityText", mtext: "entityMultilineText",
    dimension: "entityDimension", insert: "entityInsert", block: "entityBlock", hatch: "entityHatch", point: "entityPoint", solid: "entitySolid",
    "3dface": "entityFace3d", leader: "entityLeader", mleader: "entityMultileader", multileader: "entityMultileader", attrib: "entityAttribute",
    attdef: "entityAttributeDefinition", viewport: "entityViewport", ray: "entityRay", xline: "entityConstructionLine", mline: "entityMultiline", trace: "entityTrace"});
}

export function displayCadDimensionType(value: string, locale: unknown): string {
  return displayEnum(value, locale, {linear: "dimensionLinear", rotated: "dimensionLinear", aligned: "dimensionAligned",
    angular: "dimensionAngular", diameter: "dimensionDiameter", radius: "dimensionRadius", angular3point: "dimensionAngular3Point",
    angular_3point: "dimensionAngular3Point", ordinate: "dimensionOrdinate",
    "0": "dimensionLinear", "1": "dimensionAligned", "2": "dimensionAngular", "3": "dimensionDiameter", "4": "dimensionRadius",
    "5": "dimensionAngular3Point", "6": "dimensionOrdinate"});
}

export function displayCadScope(value: string, locale: unknown): string {
  return displayEnum(value, locale, {placed_entity: "scopePlaced", nested_insert_instance: "scopeNested",
    block_definition_template: "scopeDefinition", definition_template: "scopeDefinition", block_definition: "scopeDefinition",
    model: "scopeModel", model_geometry: "scopeModel", model_space: "scopeModel", modelspace: "scopeModel",
    shared_radial_support_v1: "scopeSharedSupport", opposing_radial_endpoints_v1: "scopeOpposingEndpoints"});
}

export function displayBlockedReason(value: string, locale: unknown): string {
  return displayEnum(value, locale, {missing_block_definition_name: "blockedMissingDefinition",
    block_definition_template_not_placed: "blockedDefinitionNotPlaced", unsupported_reference_scope: "blockedReferenceScope",
    unsupported_nested_reference_calculation: "blockedNestedCalculation", unsupported_placed_reference_calculation: "blockedPlacedCalculation",
    overlapping_or_ambiguous_membership: "blockedAmbiguousMembership", no_shared_support_group: "blockedNoSupportGroup",
    normalized_length_unit_not_metres: "blockedLengthUnit", invalid_or_negative_normalized_length: "blockedInvalidLength",
    nested_insert_expansion_not_applied: "blockedNestedNotExpanded", block_definition_templates_directly_counted: "blockedDefinitionsCounted",
    blocked_non_monotonic_spec_sequence: "blockedNonMonotonic", source_unit_unresolved: "blockedSourceUnit"});
}

export function csvMessages(locale: unknown): {headers: Record<string, string>; values: Record<string, string>} {
  const copy = messages(locale);
  return {headers: {
    drawing: copy.csvHeaderDrawing, source_sha256: copy.csvHeaderSourceSha256, snapshot: copy.csvHeaderSnapshot,
    candidate_id: copy.csvHeaderCandidateId, source_label: copy.csvHeaderSourceLabel, specification: copy.csvHeaderSpecification,
    source_quantity: copy.csvHeaderSourceQuantity, source_unit: copy.csvHeaderSourceUnit, source_layer: copy.csvHeaderSourceLayer,
    container: copy.csvHeaderContainer, quantity_scope: copy.csvHeaderQuantityScope, source_handles: copy.csvHeaderSourceHandles,
    local_review: copy.csvHeaderLocalReview, review_note: copy.csvHeaderReviewNote, approval_status: copy.csvHeaderApprovalStatus,
    exported_rows: copy.csvHeaderExportedRows, available_rows: copy.csvHeaderAvailableRows, stored_result_id: copy.csvHeaderStoredResultId,
    task_name: copy.csvHeaderTaskName, task_review_note: copy.csvHeaderTaskReviewNote, item: copy.csvHeaderItem, unit: copy.csvHeaderUnit,
    unit_price: copy.csvHeaderUnitPrice, currency: copy.csvHeaderCurrency, price_mode: copy.csvHeaderPriceMode, amount: copy.csvHeaderAmount,
    source_note: copy.csvHeaderSourceNote, calculation_id: copy.csvHeaderCalculationId, handle: copy.csvHeaderHandle, entityType: copy.csvHeaderEntityType,
    layer: copy.csvHeaderLayer, name: copy.csvHeaderName, annotationText: copy.csvHeaderAnnotationText, plainText: copy.csvHeaderPlainText,
    text: copy.csvHeaderText, measurement: copy.csvHeaderMeasurement, actualMeasurement: copy.csvHeaderActualMeasurement,
    valuePrimary: copy.csvHeaderValuePrimary, height: copy.csvHeaderHeight, containerName: copy.csvHeaderContainerName, geometryJson: copy.csvHeaderSourceGeometry
  }, values: {
    locally_checked: copy.csvValueLocallyChecked, unreviewed: copy.csvValueUnreviewed,
    candidate_only_not_approved_boq: copy.csvValueCandidateOnly, source_evidence_not_approved_boq: copy.csvValueSourceEvidenceOnly,
    provided: copy.csvValueProvided, fictional_demo: copy.csvValueFictionalDemo
  }};
}

export function displaySourceMemberCount(count:string,locale:unknown):string{
  return locale==='zh-CN'?count+'条来源图元':locale==='zh-HK'?count+'條來源圖元':count+' source entities';
}

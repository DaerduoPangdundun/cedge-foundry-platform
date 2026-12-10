type Row = Record<string, unknown>;
export type NativeSegmentSpecKind = "diameter_nominal" | "diameter_external" | "section_size";

// Definitions describe the native contract, not a new API geometry calculation.
// The legacy area field name does not establish that a path contains only lines.
export const nativeSegmentPathDefinition = "Native station interval along the supported geometry path, including supported arcs; not an endpoint chord or proof of a straight physical component.";
export const nativeSegmentMeasurementInstruction = "DN and De quantities use native path length in m, including supported arcs. De denotes external diameter and DN denotes nominal diameter; neither length candidate is a circular surface-area quantity. Rectangular section m² is the native cross-section perimeter multiplied by the corresponding native path length, a lateral developed surface area candidate. These measurements do not establish component classification or complete inclusion or exclusion of branches, bends or fittings.";
export const cadBoqUnknownQuantitySemantics = Object.freeze({
  value: null, state: "unknown", zeroEstablished: false, nonzeroEstablished: false,
  instruction: "A null quantity is not established. Do not assert that it equals zero or that it is nonzero."
});
export const cadBoqPhysicalComponentScope = Object.freeze({
  status: "unconfirmed", includedComponentClasses: null, excludedComponentClasses: null,
  measurementMethodEstablishesComponentCoverage: false
});

/** Field roles are the API/native contract; observations come only from returned native rows. */
export function cadBoqUnitContract(rows: readonly Row[]) {
  const candidates = rows.filter(row => row.rowKind === "candidate_segment");
  const units = candidates.map(row => nativeLabel(row.unit));
  return {
    sourceSpecificationUnit: {field: "spec_segments.unit", role: "unit_of_specification_values",
      appliesTo: ["spec_segments.valuePrimary", "spec_segments.valueSecondary"], observedValues: uniqueLabels(units),
      observedCandidateRecords: candidates.length, evidenceComplete: candidates.length > 0 && units.every(unit => unit !== null)},
    normalizedLength: {field: "spec_segments.candidateLengthNormalizedM", quantityUnit: "m"},
    normalizedLateralArea: {field: "spec_segments.candidateStraightDuctSurfaceAreaM2", quantityUnit: "m²"},
    businessQuantity: {field: "lines[].quantityUnit", legacyAlias: "lines[].unit", role: "derived_quantity_unit",
      bySpecKind: {diameter_nominal: "m", diameter_external: "m", section_size: "m²"}},
    sourceUnitIsNotBusinessQuantityUnit: true
  };
}

export function cadBoqMeasurementContract(rows: readonly Row[], evidenceScope: "method_definition_only" | "returned_native_rows") {
  return {
    schema: "cad-native-measurement-contract-v1", sourceTable: "spec_segments", evidenceScope,
    observedSourceRows: rows.length, wholeTableCoverageEstablished: false,
    unitContract: cadBoqUnitContract(rows),
    measurementBases: (["diameter_nominal", "diameter_external", "section_size"] as const).map(cadBoqMeasurementBasis),
    unknownQuantitySemantics: cadBoqUnknownQuantitySemantics,
    physicalComponentScope: cadBoqPhysicalComponentScope
  };
}

export function cadBoqMeasurementBasis(specKind: NativeSegmentSpecKind) {
  const path = {
    lengthDefinition: nativeSegmentPathDefinition,
    physicalComponentScopeConfirmed: false as const
  };
  return specKind === "section_size" ? {
    specKind, unit: "m²" as const, basis: "native_duct_lateral_developed_surface_area" as const,
    quantityField: "candidateStraightDuctSurfaceAreaM2", formulaDefinition: "sum(candidateStraightDuctSurfaceAreaM2)",
    nativeSegmentFormula: "round_six(perimeter_m * segment_length_m)",
    perimeterDefinition: "perimeter_m = 2 * (width_mm + height_mm) / 1000",
    widthField: "valuePrimary", heightField: "valueSecondary", lengthField: "candidateLengthNormalizedM",
    ...path
  } : {
    specKind, unit: "m" as const, basis: "native_segment_length" as const,
    quantityField: "candidateLengthNormalizedM", formulaDefinition: "sum(candidateLengthNormalizedM)",
    ...path
  };
}

const nativeLabel = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null;
const uniqueLabels = (values: Array<string | null>) => [...new Set(values.filter((value): value is string => value !== null))].sort();
function nativeRunCount(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

/** Only reports metadata emitted by native rows; missing metadata never becomes an assertion. */
export function cadBoqQuantityInterpretation(rows: readonly Row[], specKinds: readonly NativeSegmentSpecKind[]) {
  const evidence = rows.map(row => {
    const parsed: unknown = JSON.parse(String(row.evidenceJson));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid CAD BoQ native evidence");
    return parsed as Row;
  });
  const unitSources = evidence.map(row => nativeLabel(row.unitSource));
  const relationBases = evidence.map(row => row.primaryCandidateOnly === true
    ? "native_primary_annotation_association_candidate" : null);
  const boundaryMethods = rows.map((row, index) => {
    const native = nativeLabel(evidence[index]!.boundaryMethod);
    return native && native === nativeLabel(row.boundaryMethod) ? native : null;
  });
  const runCounts = rows.filter(row => row.rowKind === "candidate_segment").map(row => nativeRunCount(row.runCount));
  return {
    unitContract: cadBoqUnitContract(rows),
    unknownQuantitySemantics: cadBoqUnknownQuantitySemantics,
    physicalComponentScope: cadBoqPhysicalComponentScope,
    unitSources: uniqueLabels(unitSources), unitCalibrationConfirmed: false,
    unitSourceEvidenceComplete: rows.length > 0 && unitSources.every(value => value !== null),
    annotationRelationBases: uniqueLabels(relationBases), annotationAssociationApproved: false,
    annotationRelationEvidenceComplete: rows.length > 0 && relationBases.every(value => value !== null),
    boundaryMethods: uniqueLabels(boundaryMethods), boundaryStatus: "candidate",
    boundaryEvidenceComplete: rows.length > 0 && boundaryMethods.every(value => value !== null),
    boundaryMethodDoesNotProveEverySegmentWasCut: true,
    boundaryDefinition: "The midpoint method label describes the native policy for adjacent different-specification annotation stations. A single specification run has no such internal cut. Counts of labelled segment records are not counts of cut points.",
    boundaryRunFacts: {
      countUnit: "candidate_segment_record", candidateSegmentRecordCount: runCounts.length,
      singleRunSegmentRecordCount: runCounts.filter(count => count === 1).length,
      multipleRunSegmentRecordCount: runCounts.filter(count => count !== null && count > 1).length,
      unknownRunCountSegmentRecordCount: runCounts.filter(count => count === null).length,
      actualMidpointCutCount: null
    },
    measurementBases: [...new Set(specKinds)].sort().map(cadBoqMeasurementBasis)
  };
}

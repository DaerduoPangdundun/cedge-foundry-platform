// CAD-only model projection. Source quantities, authorization and persistence stay upstream.
import { isDeepStrictEqual } from "node:util";
import { CAD_BOQ_SCOPE_SEMANTICS } from "../../../core/runtime/cad/cad_boq_scope_semantics.js";
import { CAD_FAILURE_SEMANTICS } from "../../../core/runtime/cad/cad_failure_semantics.js";
import {cadPartialInspectionForModel} from "./platform_agent_cad_partial_inspection.js";
import {cadCompleteSourceForModel} from "./platform_agent_cad_complete_source_projection.js";
import {cadInspectionSourceTextEvidence} from "./platform_agent_cad_source_text_evidence.js";
import {sourceBomModelPacket} from "./platform_agent_source_bom_model_packet.js";
import {sourceBomRowForModel} from "./platform_agent_bom_evidence_contract.js";
import {electricalReviewModelPacket,electricalReviewRowForModel,isElectricalReviewSchema} from "./platform_agent_electrical_review_model_packet.js";
import type { AgentToolCallPreview } from "../../agents/runtime/platform_agent_runtime_types.js";
import { cadLayerDiscoveryForModel } from "./platform_agent_cad_layer_discovery.js";
import { cadGeometryEvidenceForModel } from "./platform_agent_cad_geometry_evidence.js";
import { compactCadDirectoryForModel, compactCadTextWindowForModel, fitCadQueryRowsForModel } from "./platform_agent_cad_query_projection.js";
import { recordValue, stringValue } from "../../agents/runtime/platform_agent_runtime_values.js";
import {
  truncateModelString, compactToolResultValueForModel, recordArrayForModel, selectedRecordFields,
  jsonCharCount, fitToolCallResultToModelBudget, type ToolResultModelBudget
} from "../../agents/models/platform_agent_tool_result_model_support.js";

function compactCadRankedRows(value: unknown, limit: number, fields: string[]): Record<string, unknown>[] {
  return recordArrayForModel(value).slice(0, limit).map((row) => selectedRecordFields(row, fields));
}

function compactCadSemanticProfileForModel(value: unknown): Record<string, unknown> {
  const profile = recordValue(value);
  const relationGroups = recordArrayForModel(profile.annotationRelationGroups);
  const topologyComponents = recordArrayForModel(profile.largestTopologyComponents);
  const modelSpaceTopologyComponents = recordArrayForModel(profile.modelSpaceTopologyComponents);
  const topologyCoverage = recordValue(profile.topologyCoverage);
  const relationCoverage = recordValue(profile.relationCoverage);
  const rankedRelationSummary = (value: unknown, limit: number, name: string): string =>
    recordArrayForModel(value).slice(0, limit).map((row) => `${String(row[name] ?? "UNKNOWN")}=${String(row.count ?? "0")}`).join("; ");
  const compactRelationGroup = (row: Record<string, unknown>): Record<string, unknown> => ({
    ...selectedRecordFields(row, [
      "annotationText", "annotationPattern", "relationshipCount", "linkedAnnotationEntityCount",
      "confidenceAverage", "confidenceMax", "subjectEntityTypesTruncated", "subjectLayersTruncated"
    ]),
    subjectEntityTypeSummary: rankedRelationSummary(row.subjectEntityTypes, 5, "entityType"),
    subjectLayerSummary: rankedRelationSummary(row.subjectLayers, 5, "layer"),
    annotationLayerSummary: rankedRelationSummary(row.annotationLayers, 3, "layer")
  });
  const compactTopologyComponent = (row: Record<string, unknown>): Record<string, unknown> => ({
    ...selectedRecordFields(row, [
      "componentRank", "containerName", "entityCount", "endpointNodeCount", "openEndpointCount", "junctionNodeCount",
      "endpointToSegmentContactCount", "connectedBlockInstanceCount", "blockAnchorContactCount", "sameLayerBlockAnchorContactCount",
      "crossLayerBlockAnchorContactCount", "interiorIntersectionCandidateCount", "sameLayerInteriorIntersectionCandidateCount",
      "footprintConnectedBlockInstanceCount", "blockFootprintContactCandidateCount",
      "sameLayerBlockFootprintContactCandidateCount", "crossLayerBlockFootprintContactCandidateCount",
      "crossLayerInteriorIntersectionCandidateCount", "crossComponentInteriorIntersectionCandidateCount",
      "curveIntersectionCandidateCount", "straightCurveIntersectionCandidateCount", "curveCurveIntersectionCandidateCount",
      "collinearOverlapCandidateCount",
      "totalLength", "primaryLayer",
      "connectionTolerance"
    ]),
    entityTypeSummary: rankedRelationSummary(row.entityTypeCounts, 5, "entityType"),
    layerSummary: rankedRelationSummary(row.layerCounts, 6, "layer"),
    blockNameSummary: rankedRelationSummary(row.blockNameCounts, 8, "blockName"),
    blockFamilySummary: rankedRelationSummary(row.blockFamilyCounts, 8, "blockFamily")
  });
  const modelSpaceLargestTopologyComponent = modelSpaceTopologyComponents[0];
  return {
    ...selectedRecordFields(profile, [
      "profileId", "drawingId", "drawingSourceSha256", "profileVersion", "entitiesScanned", "drawableEntityCount",
      "structuralRecordCount", "entityTypeCount", "layerCountWithEntities", "containerCount", "textEntityCount",
      "nonEmptyAnnotationEntityCount", "uniqueAnnotationCount", "insertEntityCount", "namedInsertEntityCount",
      "uniqueBlockNameCount", "spatialRelationshipCount", "linkedAnnotationEntityCount", "unlinkedAnnotationEntityCount",
      "sameLayerRelationshipCount", "crossLayerRelationshipCount", "highConfidenceRelationshipCount", "relationCoverage",
      "coverage"
    ]),
    relationCoverage: selectedRecordFields(relationCoverage, [
      "methodVersion", "relationshipRows", "linkedAnnotationEntities", "nonEmptyAnnotationEntities",
      "maxRelationsPerAnnotation", "candidateRelationshipCountBeforeAnnotationLimit", "selectedRelationshipCount",
      "annotationsWithCandidates", "annotationsTruncatedAtRelationLimit", "relationshipsDroppedByAnnotationLimit",
      "maximumCandidateRelationshipsForAnnotation", "candidateSelectionTruncated", "crossLayerMaxDistanceRatio",
      "distanceSemantics", "arcDistanceApproximation", "exhaustiveAllPossibleAssociations",
      "professionalClassificationApplied"
    ]),
    allContainerTopologySummary: {
      scope: "all_supported_path_entities_across_all_containers",
      analyzedEntityCount: profile.topologyEntityCount,
      componentCount: profile.topologyComponentCount,
      connectedComponentCount: profile.connectedTopologyComponentCount,
      isolatedComponentCount: profile.isolatedTopologyComponentCount,
      largestComponentEntityCount: profile.largestTopologyComponentEntityCount,
      endpointNodeCount: profile.topologyEndpointNodeCount,
      openEndpointCount: profile.topologyOpenEndpointCount,
      junctionNodeCount: profile.topologyJunctionNodeCount,
      endpointToSegmentContactCount: profile.endpointToSegmentTopologyContactCount,
      connectedBlockInstanceCount: profile.connectedBlockInstanceCount,
      blockAnchorContactCount: profile.blockAnchorTopologyContactCount,
      footprintConnectedBlockInstanceCount: profile.footprintConnectedBlockInstanceCount,
      blockFootprintContactCandidateCount: profile.blockFootprintContactCandidateCount,
      sameLayerBlockFootprintContactCandidateCount: profile.sameLayerBlockFootprintContactCandidateCount,
      crossLayerBlockFootprintContactCandidateCount: profile.crossLayerBlockFootprintContactCandidateCount,
      interiorIntersectionCandidateCount: profile.interiorSegmentIntersectionCandidateCount,
      sameLayerInteriorIntersectionCandidateCount: profile.sameLayerInteriorSegmentIntersectionCandidateCount,
      crossLayerInteriorIntersectionCandidateCount: profile.crossLayerInteriorSegmentIntersectionCandidateCount,
      crossComponentInteriorIntersectionCandidateCount: profile.crossComponentInteriorSegmentIntersectionCandidateCount,
      curveIntersectionCandidateCount: profile.curveIntersectionCandidateCount,
      straightCurveIntersectionCandidateCount: profile.straightCurveIntersectionCandidateCount,
      curveCurveIntersectionCandidateCount: profile.curveCurveIntersectionCandidateCount,
      collinearOverlapCandidateCount: profile.collinearOverlapCandidateCount,
      polylineBulgeArcCount: topologyCoverage.polylineBulgeArcCount,
      polylineBulgePathEntityCount: topologyCoverage.polylineBulgePathEntityCount,
      curveSegmentPairsEvaluated: topologyCoverage.curveSegmentPairsEvaluated,
      curveCurvePairsEvaluated: topologyCoverage.curveCurvePairsEvaluated,
      curveSegmentPairBudgetExhaustedContainers: topologyCoverage.curveSegmentPairBudgetExhaustedContainers,
      curveCurvePairBudgetExhaustedContainers: topologyCoverage.curveCurvePairBudgetExhaustedContainers
    },
    modelSpaceLargestTopologyComponent: modelSpaceLargestTopologyComponent
      ? {
          scope: "single_largest_component_in_container_Model",
          ...compactTopologyComponent(modelSpaceLargestTopologyComponent)
        }
      : null,
    diameterLiteralRelationHighlights: relationGroups
      .filter((row) => row.annotationPattern === "diameter_literal")
      .slice(0, 10)
      .map(compactRelationGroup),
    relationshipTypeCounts: compactCadRankedRows(profile.relationshipTypeCounts, 8, ["relationship", "count"]),
    annotationPatternCounts: compactCadRankedRows(profile.annotationPatternCounts, 8, ["annotationPattern", "count"]),
    relationSubjectEntityTypeCounts: compactCadRankedRows(profile.relationSubjectEntityTypeCounts, 12, ["entityType", "count"]),
    topologyEntityTypeCounts: compactCadRankedRows(profile.topologyEntityTypeCounts, 8, ["entityType", "count"]),
    topologyLayerCounts: compactCadRankedRows(profile.topologyLayerCounts, 10, ["layer", "count"]),
    largestTopologyComponents: topologyComponents.slice(0, 3).map(compactTopologyComponent),
    modelSpaceTopologyComponents: modelSpaceTopologyComponents.slice(0, 4).map(compactTopologyComponent),
    topologyCoverage: selectedRecordFields(topologyCoverage, [
      "methodVersion", "endpointCoincidenceLayerPolicy", "endpointToSegmentContactsDetected", "endpointToCurvedPathContactsDetected",
      "endpointToSegmentLayerPolicy", "endpointToSegmentSearchPolicy", "endpointToSegmentCandidateSearchExhaustive",
      "interiorIntersectionsDetected",
      "interiorIntersectionSemantics", "interiorIntersectionsMergePathComponents",
      "interiorIntersectionPairBudgetExhaustedContainers",
      "curveIntersectionSemantics",
      "curveCurveIntersectionsDetected", "curveCoincidentOverlapsDetected", "curveIntersectionsMergePathComponents",
      "polylineBulgeArcsDetected", "polylineBulgeArcCount", "polylineBulgePathEntityCount", "polylineSegmentGeometry",
      "curveSegmentPairsEvaluated", "curveCurvePairsEvaluated",
      "curveSegmentPairBudgetExhaustedContainers", "curveCurvePairBudgetExhaustedContainers", "curveSampleTruncatedCount",
      "curveIntersectionCandidateSearchExhaustive",
      "collinearOverlapsDetected", "collinearOverlapSemantics", "collinearOverlapsMergePathComponents",
      "selfIntersectionsDetected", "blockContactsMergePathComponents",
      "blockFootprintContactSemantics", "blockFootprintContactsMergePathComponents"
    ]),
    structuralRecordTypeCounts: compactCadRankedRows(profile.structuralRecordTypeCounts, 8, ["entityType", "count"]),
    entityTypeCounts: compactCadRankedRows(profile.entityTypeCounts, 16, ["entityType", "count"]),
    layerProfiles: recordArrayForModel(profile.layerProfiles).slice(0, 8).map((row) => ({
      ...selectedRecordFields(row, ["layer", "entityCount", "textEntityCount", "insertEntityCount", "entityTypesTruncated"]),
      entityTypes: compactCadRankedRows(row.entityTypes, 6, ["entityType", "count"])
    })),
    containerProfiles: compactCadRankedRows(profile.containerProfiles, 8, ["container", "count"]),
    annotationVocabulary: recordArrayForModel(profile.annotationVocabulary).slice(0, 12).map((row) => ({
      ...selectedRecordFields(row, ["text", "count", "layersTruncated"]),
      layers: compactCadRankedRows(row.layers, 3, ["layer", "count"])
    })),
    blockUsage: recordArrayForModel(profile.blockUsage).slice(0, 8).map((row) => ({
      ...selectedRecordFields(row, ["blockName", "count", "layersTruncated"]),
      layers: compactCadRankedRows(row.layers, 3, ["layer", "count"])
    })),
    annotationRelationGroups: relationGroups.slice(0, 6).map(compactRelationGroup)
  };
}

function compactCadPreviewForModel(value: unknown, budget: ToolResultModelBudget): unknown {
  const result = recordValue(value);
  if (result.operation !== "inspect") {
    if (result.operation === "query_evidence") return compactCadQueryEvidenceForModel(result, budget);
    return compactToolResultValueForModel(value, budget);
  }
  const drawingProfile = recordArrayForModel(result.drawingProfile).map((row) => selectedRecordFields(row, [
    "drawingId", "fileName", "relativePath", "format", "acadVersion", "encoding", "unitsCode",
    "unitSource", "inferredScaleToMeters", "declaredScaleToMeters", "unitConflictDetected",
    "unitConflictReason", "modelSpaceSpan", "medianTextHeight", "dimensionTextScaleRatio",
    "scaleInferenceSampleCount", "scaleInferenceMethodVersion", "fileBytes",
    "sha256", "drawingSourceSha256", "parserVersion", "recovered", "entityCount", "layoutCount", "layerCount", "blockCount",
    "proxyEntityCount", "extMinJson", "extMaxJson"
  ]));
  const primaryDrawingProfile = recordValue(drawingProfile[0]);
  const drawingEvidenceReady = result.ok !== false && drawingProfile.length > 0;
  const layers = recordArrayForModel(result.layers).map((row) => selectedRecordFields(row, [
    "name", "color", "trueColor", "linetype", "lineweight", "isOff", "isFrozen", "isLocked", "plot"
  ]));
  const semanticProfile = recordArrayForModel(result.semanticProfile).slice(0, 1).map(compactCadSemanticProfileForModel);
  const measurementRows = recordArrayForModel(result.measurements);
  const measurements = measurementRows.slice(0, 12).map((row) => selectedRecordFields(row, [
    "summaryId", "itemCount",
    "containerName", "layer", "entityType", "definitionName", "quantityScope",
    "metricKind", "sourceUnitCode", "sourceValue", "normalizedUnit", "normalizedValue", "evidenceCount", "calculation"
  ]));
  const quantityCoverage = recordArrayForModel(result.quantityCoverage)[0] ?? {};
  const sceneIntegrity = selectedRecordFields(recordValue(result.sceneIntegrity), [
    "sceneId", "protocolVersion", "methodVersion", "drawingSourceSha256",
    "unitsCode", "unitScaleToMeters", "unitScaleSource",
    "modelEntityCount", "supportedRecordCount", "unsupportedRecordCount", "completenessRatio",
    "blockEntityCount", "supportedBlockRecordCount", "unsupportedBlockRecordCount", "blockCompletenessRatio",
    "overallEntityCount", "overallSupportedRecordCount", "overallUnsupportedRecordCount", "overallCompletenessRatio",
    "integrityStatus", "integrityIssues", "unsupportedTypes", "unsupportedBlockTypes", "blockIndexTruncated", "evidence"
  ]);
  const externalReferences = recordValue(result.externalReferences);
  const compactExternalReferences = {
    ...selectedRecordFields(externalReferences, [
      "status", "totalReferenceCount", "returnedReferenceCount", "foundReferenceCount",
      "missingReferenceCount", "truncated"
    ]),
    references: recordArrayForModel(externalReferences.references).slice(0, 8).map((row) => selectedRecordFields(row, [
      "blockName", "handle", "xrefPath", "flags", "fileFound"
    ]))
  };
  const compacted = compactToolResultValueForModel({
    ok: result.ok,
    kind: result.kind,
    operation: result.operation,
    projectId: result.projectId,
    drawing: result.drawing,
    inspectionFacts: {
      textEntityCount: recordArrayForModel(result.semanticProfile)[0]?.textEntityCount,
      uniqueAnnotationCount: recordArrayForModel(result.semanticProfile)[0]?.uniqueAnnotationCount,
      catalogBlockCount: primaryDrawingProfile.blockCount,
      blockDefinitionEntityCount: recordValue(result.entityScopeReconciliation).blockDefinitionEntityCount,
      blockDefinitionNamesIncluded: false,
      sceneArtifacts: recordArrayForModel(result.artifacts).slice(0, 8).map((artifact) => selectedRecordFields(artifact, ["kind", "drawingId", "fileName", "complete", "completenessScope", "reachableEntityCount", "displayOnly", "quantityEligible", "partialReasonCode", "partialReasonSha256"])),
      instruction: "Text entities and unique annotations are distinct counts; a text preview is not a total. Block-definition entities are not block definitions; query blocks for names. A scene artifact means a graphical preview was generated for the application, not proof it was rendered on screen. cad_partial_scene remains incomplete, display-only and excluded from quantities. Its completenessScope bounds the display claim; model_and_reachable_blocks covers model space and referenced definitions only. Use sceneIntegrity for the reported source census. Neither preview completeness nor that census establishes drawing-wide source coverage."
    },
    answerReadiness: {
      drawingEvidenceReady,
      drawingId: primaryDrawingProfile.drawingId,
      fileName: primaryDrawingProfile.fileName,
      relativePath: primaryDrawingProfile.relativePath,
      responseDirective: drawingEvidenceReady
        ? "The requested drawing has already been resolved and inspected. Answer directly from this evidence; do not ask the user to provide the file name or path again."
        : "Drawing evidence is not ready; state the missing evidence without inventing it."
    },
    drawingProfile,
    layers,
    semanticProfile,
    capabilityInventory: result.capabilityInventory,
    sceneIntegrity,
    externalReferences: compactExternalReferences,
    quantityCoverageFieldMeanings: result.quantityCoverageFieldMeanings,
    measurementCoverage: selectedRecordFields(quantityCoverage, [
      "quantityExpansionComplete", "quantityExpansionStatus", "quantityIncompleteReasonCount",
      "quantityIncompleteReasonsJson", "unmatchedDefinitionInstanceCount",
      "nestedInsertUnmatchedReferenceCount", "nestedInsertCycleCount", "nestedInsertDepthTruncatedCount",
      "definitionInstancesTruncated", "insertReferenceBudgetExhausted", "sourcePrimitiveBudgetExhausted",
      "primitiveBudgetExhausted",
      "scope", "methodVersion", "directQuantityPrimitiveCount",
      "insertInstanceCount",
      "expandedQuantityPrimitiveCount", "expandedSourceQuantityPrimitiveCount",
      "unsupportedAnisotropicLengthEntityCount",
      "nestedInsertReferenceCount", "nestedInsertExpandedReferenceCount",
      "nestedInsertExpansionApplied",
      "maximumNestedInsertDepth", "maximumNestedInsertDepthReached",
      "nestedQuantitySourcePrimitiveCount", "nestedQuantityRollupRowCount",
      "definitionLayerZeroInheritanceApplied", "blockDefinitionTemplatesDirectlyCounted",
      "maximumExpandedInsertReferences", "maximumExpandedSourcePrimitives", "maximumExpandedPrimitives",
      "quantityCompletenessMethodVersion"
    ]),
    measurements,
    unitEvidence: result.unitEvidence,
    entityScopeReconciliation: result.entityScopeReconciliation,
    topologyReconciliation: result.topologyReconciliation,
    measurementReconciliation: result.measurementReconciliation,
    crossReconciliation: result.crossReconciliation,
    evidence: result.evidence,
    decisionBoundary: result.decisionBoundary,
    interpretationStatus: result.interpretationStatus,
    requiresHumanReview: result.requiresHumanReview,
    modelContextTruncated: true,
    guidance: "Answer the resolved drawing question directly. Use unitEvidence for unit conflicts and the reconciliation objects for quantity, topology and entity scopes. Matching counts do not prove matching identities; disclose differences. Query capability tables before claiming derived features. Bounded previews cannot establish whole-drawing totals or absence. Never infer block names, approved specifications or final installed quantities."
  }, budget);
  if (jsonCharCount(compacted) <= budget.maxPayloadChars - 1_200) return compacted;

  const compactedRecord = recordValue(compacted);
  const slimSemanticProfile = recordArrayForModel(compactedRecord.semanticProfile).map((profile) => {
    const {
      structuralRecordTypeCounts: _structuralRecordTypeCounts,
      entityTypeCounts: _entityTypeCounts,
      layerProfiles: _layerProfiles,
      containerProfiles: _containerProfiles,
      annotationVocabulary: _annotationVocabulary,
      blockUsage: _blockUsage,
      relationshipTypeCounts: _relationshipTypeCounts,
      annotationPatternCounts: _annotationPatternCounts,
      relationSubjectEntityTypeCounts: _relationSubjectEntityTypeCounts,
      topologyEntityTypeCounts: _topologyEntityTypeCounts,
      topologyLayerCounts: _topologyLayerCounts,
      modelSpaceTopologyComponents: _modelSpaceTopologyComponents,
      annotationRelationGroups: _annotationRelationGroups,
      ...priorityEvidence
    } = profile;
    return {
      ...priorityEvidence,
      secondarySemanticInventoriesOmittedForModel: true
    };
  });
  return compactToolResultValueForModel({
    ...compactedRecord,
    semanticProfile: slimSemanticProfile,
    modelContextTruncated: true
  }, budget);
}

function compactCadQueryEvidenceForModel(
  result: Record<string, unknown>,
  budget: ToolResultModelBudget
): unknown {
  const rows = recordArrayForModel(result.rows);
  const rowLimit = Math.min(rows.length, 24);
  const table = stringValue(result.table) ?? "";
  const opaqueIdentifiersVisible = table !== "annotation_specs" || rows.length <= 8;
  const compactRows = rows.slice(0, rowLimit).map((row, index) =>
    compactCadQueryRowForModel(table, row, index, opaqueIdentifiersVisible));
  return compactToolResultValueForModel({
    ok: result.ok,
    kind: result.kind,
    operation: result.operation,
    projectId: result.projectId,
    drawing: result.drawing,
    table: result.table,
    ...(result.page ? { page: result.page } : {}),
    filters: result.filters,
    matched: result.matched,
    querySummary: result.querySummary,
    summaryMemberEvidence: result.summaryMemberEvidence,
    rows: compactRows,
    modelVisibleRowCount: compactRows.length,
    omittedRowCount: Math.max(0, rows.length - compactRows.length),
    opaqueIdentifiersVisible,
    evidence: result.evidence,
    decisionBoundary: result.decisionBoundary,
    interpretationStatus: result.interpretationStatus,
    requiresHumanReview: result.requiresHumanReview,
    guidance: opaqueIdentifiersVisible
      ? "querySummary describes the queried table and filters, not unqueried drawing content or physical duplication. When listing rows, output each rowNumber exactly once in ascending order and stop after modelVisibleRowCount. Never invent omitted rows, fields or identifiers. A zero-row result means no matching rows in this table and query scope; it does not establish absent components, specifications or zero installed quantity. Read annotation_specs/texts for source specifications."
      : "querySummary is authoritative for counts, duplicates, and deterministic distributions. Opaque identifiers were intentionally omitted from this large model-facing row window. In prose use only rowNumber and sourceHandle for row references. Do not output any token containing cad: or beginning cad-, and do not create a source or citation identifier. Output each rowNumber exactly once in ascending order and stop immediately after modelVisibleRowCount. Full opaque IDs remain in the sealed raw tool result for audit."
  }, {
    ...budget,
    maxArrayItems: Math.max(budget.maxArrayItems, rowLimit),
    maxObjectKeys: Math.min(budget.maxObjectKeys, 24),
    maxStringChars: Math.min(budget.maxStringChars, 700)
  });
}

function compactCadQueryRowForModel(
  table: string,
  row: Record<string, unknown>,
  index: number,
  opaqueIdentifiersVisible: boolean
): Record<string, unknown> {
  if (table === "annotation_specs") {
    return {
      rowNumber: index + 1,
      ...selectedRecordFields(row, [
        ...(opaqueIdentifiersVisible ? ["specId", "sourceEntityId"] : []),
        "sourceHandle", "layer", "containerName", "rawText", "specKind",
        "valuePrimary", "valueSecondary", "unit", "methodVersion"
      ])
    };
  }
  return {
    rowNumber: index + 1,
    ...cadGeometryEvidenceForModel(row),
    ...Object.fromEntries(
      Object.entries(row)
        .filter(([key]) => !/(?:evidenceJson|geometryJson|sceneData|previewDataUrl|base64)$/iu.test(key))
        .slice(0, 20)
    )
  };
}

// CAD business rows are JSON records. Share only fields present in every row;
// unlike defaults, this cannot add a field that was absent from a source row.
// Arrays (including evidence IDs), null and scalars remain atomic values.
export function commonCadBoqLineFields(rows: Array<Record<string, unknown>>): {
  commonLineFields: Record<string, unknown>;
  lines: Array<Record<string, unknown>>;
} {
  const common: Record<string, unknown> = {};
  const lines = rows.map(row => ({ ...row }));
  if (rows.length < 2) return { commonLineFields: common, lines };
  const isObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  for (const key of Object.keys(rows[0]!)) {
    if (!rows.every(row => Object.hasOwn(row, key))) continue;
    const values = rows.map(row => row[key]);
    if (values.every(value => isDeepStrictEqual(value, values[0]))) {
      common[key] = values[0];
      for (const line of lines) delete line[key];
    } else if (values.every(isObject)) {
      const nested = commonCadBoqLineFields(values);
      if (Object.keys(nested.commonLineFields).length === 0) continue;
      common[key] = nested.commonLineFields;
      for (let index = 0; index < lines.length; index++) {
        const remaining = nested.lines[index]!;
        if (Object.keys(remaining).length > 0) lines[index]![key] = remaining;
        else delete lines[index]![key];
      }
    }
  }
  return { commonLineFields: common, lines };
}

function measuredCadBoqCallerHypothesesForModel(line: Record<string, unknown>): unknown {
  // New preparations distinguish absent caller prose from server descriptions.
  // Older sealed preparations retain their original text, explicitly relabelled
  // as unverified hypotheses; replay must not invent native scope evidence.
  if (Object.hasOwn(line, "callerHypotheses")) return line.callerHypotheses;
  const values = {
    description: line.providedDescriptionCandidate,
    measurementScopeStatement: recordValue(line.scope).statement,
    priceScopeStatement: recordValue(line.pricing).scopeStatement
  };
  const supplied = Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === "string"));
  return Object.keys(supplied).length ? { authority: "caller_supplied_unverified", ...supplied } : null;
}

function preparedCadBoqForModel(
  payload: Record<string, unknown>,
  preparation: Record<string, unknown>,
  maxPayloadChars: number
): Record<string, unknown> {
  const sourceLines = recordArrayForModel(preparation.lines);
  const segmentPreparation = preparation.schema === "cad-boq-segment-preparation-v1";
  // The server verified the complete member sets, but a model-facing business
  // ledger is not a claim that the model inspected those individual records.
  // Defer whole evidence fields; never abbreviate or slice native identities.
  const lines: Array<Record<string, unknown>> = sourceLines.map((line, index) => {
    const modelLine: Record<string, unknown> = {
    ...selectedRecordFields(line, ["lineId", "itemId", "sourceSummaryId", "memberSnapshotId",
      "sourceLineId", "specification", "specKind", "unit", "quantityUnit", "sourceSpecificationUnit", "candidateQuantity", "quantityDecimal",
      "candidateLengthM", "segmentIds", "sourceEntityIds", "nativeSpecEvidence", "scope", "reviewRequired", "unresolvedItems",
      "sourceLabel", "sourceLayer", "containerType", "containerName", "quantityScope",
      "nativeReferenceCount", "sourceRecordCount", "quantityMeaning", "sourceMembersComplete",
      "providedDescriptionCandidate", "providedDescriptionAuthority", "providedPricingScope",
      "sourceMeasurementScope", "pricingScope",
      "demoMeasurement", "pricing", "status", "unresolved", "visibilityEvaluated",
      "installationScopeConfirmed", "installedQuantity", "approvedQuantity", "professionalQuantityApproval", "material"]),
    classification: selectedRecordFields(line.classification, ["status", "authority", "approved", "labelCandidate",
      "selectedSourceRecordCount", "observedSourceRecordCount", "interpretationIndependentlyVerified",
      "humanReviewPerformed", "perArrayCellObservationEstablished", "installationClassificationApproved"]),
    deferredMembers: { recordCount: Array.isArray(line.members) ? line.members.length : null,
      resultPath: `lines[${index}].members` },
    detailsResultPath: `lines[${index}]`,
    ...(segmentPreparation ? { sourceAnnotationTextsInModel: Array.isArray(recordValue(line.nativeSpecEvidence).sourceAnnotationTexts),
      modelNativeSpecEvidenceComplete: true } : {})
    };
    if (segmentPreparation) {
      modelLine.callerHypotheses = measuredCadBoqCallerHypothesesForModel(line);
      delete modelLine.providedDescriptionCandidate;
      delete modelLine.providedDescriptionAuthority;
      delete modelLine.scope;
      if (Object.hasOwn(line, "pricing")) {
        const pricing = { ...recordValue(line.pricing) };
        delete pricing.scopeStatement;
        modelLine.pricing = pricing;
      }
    }
    return modelLine;
  });
  const page = recordValue(preparation.page);
  const aggregation = recordValue(preparation.aggregation);
  const fields = selectedRecordFields(preparation, ["ok", "kind", "operation", "schema", "schemaVersion", "status",
    "projectId", "drawing", "quantityInterpretation", "blockedScope", "snapshotId", "sourceSha256", "source", "sourceSummarySnapshotId", "coverageSnapshotId",
    "sourceSnapshotId", "sourceTable", "candidateSource", "drawingBoqComplete",
    "inputBindingDigest", "nativeEvidenceAuthority", "nativeExpansionAssessment", "sourceRowsRead", "summaryRowsRead",
    "coverageRowsRead", "selectedSourceSummaryCount", "actualMemberRecordsRead", "memberEvidenceReadComplete",
    "actualSegmentRecordsRead", "selectedSegmentRecordCount", "unselectedSegmentRecordCount", "blockedTargetCount",
    "sourceReadComplete", "sourceReadScope", "coverage", "scenarioTotalMinor", "scenarioTotalMajor", "scenarioCurrency",
    "approvedTotalMinor", "projectBudget", "humanReviewerId", "humanReviewPerformed", "installedQuantity",
    "professionalQuantityApproval", "requiresHumanReview", "approvedQuantity", "automaticPromotionAllowed", "classificationApproved"]);
  if (segmentPreparation && Array.isArray(recordValue(preparation.coverage).unselectedSegmentIds)) {
    const coverage = { ...recordValue(preparation.coverage) };
    const ids = coverage.unselectedSegmentIds as unknown[];
    if (ids.length > 0) {
      delete coverage.unselectedSegmentIds;
      fields.coverage = { ...coverage, unselectedSegmentIdsInModel: false,
        deferredUnselectedSegmentIds: { itemCount: ids.length, resultPath: "coverage.unselectedSegmentIds" } };
    }
  }
  const deferredEvidence = Object.fromEntries(["memberReadPlans", "sourceScopeSummary", "excludedFromDeclaredScope", "blockedTargets"]
    .filter(field => Array.isArray(preparation[field]))
    .map(field => [field, { rowCount: (preparation[field] as unknown[]).length, resultPath: field }]));
  const compactAggregation: Record<string, unknown> = {
    ...selectedRecordFields(aggregation, ["status", "assumption", "statement", "quantityTotal", "quantityUnits", "quantityScopeAssumptionsUnverified",
      "physicalOverlapIndependentlyResolved", "componentClassificationApproved"]),
    ...(Array.isArray(aggregation.lineScopes) ? { lineScopeCount: aggregation.lineScopes.length,
      lineScopesResultPath: "aggregation.lineScopes" } : {}),
    ...(Array.isArray(aggregation.unpricedItemIds) ? { unpricedItemCount: aggregation.unpricedItemIds.length,
      unpricedItemIdsResultPath: "aggregation.unpricedItemIds" } : {})
  };
  if (segmentPreparation) {
    compactAggregation.callerHypotheses = Object.hasOwn(aggregation, "callerHypotheses")
      ? aggregation.callerHypotheses : typeof aggregation.statement === "string"
        ? { authority: "caller_supplied_unverified", statement: aggregation.statement } : null;
    delete compactAggregation.statement;
  }
  const blockedReasons = new Map<string, number>();
  if (segmentPreparation) for (const row of recordArrayForModel(preparation.blockedTargets)) {
    const reason = typeof row.reason === "string" ? row.reason : "reason_not_supplied";
    blockedReasons.set(reason, (blockedReasons.get(reason) ?? 0) + 1);
  }
  const continuationMetadata = recordValue(preparation.preparationContinuation);
  const sealedResultId = stringValue(recordValue(payload.resultRef).resultId);
  const originalRootId = stringValue(preparation.preparationRootResultId);
  const shortContinuationRoot = continuationMetadata.eligible === true
    && continuationMetadata.method === "preparationResultId" && sealedResultId
    ? originalRootId && continuationMetadata.rootResultId === originalRootId ? originalRootId
      : !originalRootId && continuationMetadata.rootResultId === null
        && continuationMetadata.rootSelection === "use_this_calls_sealed_resultRef_resultId" ? sealedResultId : undefined
    : undefined;
  const modelNextOffset = () => lines.length < sourceLines.length
    ? Number(page.offset ?? 0) + lines.length : page.nextOffset;
  const continuationFields = () => {
    const nextOffset = modelNextOffset();
    return shortContinuationRoot && Number.isSafeInteger(nextOffset) && Number(nextOffset) >= 0
      ? { continuation: { operation: "prepare_boq", preparationResultId: shortContinuationRoot,
        offset: nextOffset, ...(stringValue(page.snapshotId) ? { expectedSnapshotId: page.snapshotId } : {}) } }
      : {};
  };
  const continuationInstruction = () => shortContinuationRoot
    ? modelNextOffset() === null ? "This selection has no further business page; no continuation call is needed. Deferred member evidence remains unread by the model."
      : "For remaining requested business lines, call the exact continuation object. It retains the ORIGINAL sealed root and revalidates native evidence."
    : "Full ledger: repeat prepare_boq with the SAME candidateSource/boqItems/boqAggregation/drawing, offset=page.nextOffset, expectedSnapshotId=page.snapshotId until null; otherwise disclose subset.";
  let sharedLines: ReturnType<typeof commonCadBoqLineFields> | undefined;
  let conciseSegmentInstruction = false;
  const envelope = () => ({
    ok: payload.ok, name: payload.name,
    ...(payload.resultRef ? { resultRef: payload.resultRef } : {}),
    resultPreview: { ...fields, lines: sharedLines ? sharedLines.lines.slice(0, lines.length) : lines,
      ...(sharedLines ? { commonLineFields: sharedLines.commonLineFields,
        lineEncoding: "recursive_common_fields_with_row_overrides_v1",
        lineReconstructionInstruction: "Each complete business row is commonLineFields recursively merged with lines[i]. Missing fields inherit common; row values override common. Arrays, scalars and null are atomic. Apply shared review and pricing fields to EVERY row. Deferred evidence remains unread." } : {}),
      aggregation: compactAggregation, deferredEvidence, ...continuationFields(),
      ...(preparation.page ? { page: { ...page, returnedRows: lines.length,
        nextOffset: modelNextOffset() } } : {}),
      returnedLinesComplete: preparation.returnedLinesComplete === true && lines.length === sourceLines.length,
      modelVisibleLineCount: lines.length, modelOmittedLineCount: sourceLines.length - lines.length,
      modelPageLinesComplete: lines.length === sourceLines.length, modelContextTruncated: true,
      actualModelMemberRowsDisplayed: 0, memberEvidenceInModel: false,
      ...(segmentPreparation ? { actualModelSourceAnnotationTextsDisplayed: lines.reduce((count, line) => {
        const texts = recordValue(line.nativeSpecEvidence).sourceAnnotationTexts;
        return count + (Array.isArray(texts) ? texts.length : 0);
      }, 0), blockedTargetsSummary: { rowCount: recordArrayForModel(preparation.blockedTargets).length,
        reasonCounts: [...blockedReasons].map(([reason, rowCount]) => ({ reason, rowCount })),
        candidateQuantity: null, approvedQuantity: null, detailsResultPath: "blockedTargets" } } : {}),
      instruction: segmentPreparation
        ? (conciseSegmentInstruction
          ? "Candidate quantities and fictional prices only. callerHypotheses is unverified, not native scope. Deferred evidence is unread; cite displayed source text only. "
          : "Candidates, fictional pricing. Preserve quantityUnit, quantityDecimal (6 places), price rounding. Unit sources may be inferred; calibration/annotation associations unconfirmed. Use quantityInterpretation.unitContract to distinguish raw specification units from derived quantity units. sourceMeasurementScope refers only to selected native records; physical component scope remains unconfirmed. callerHypotheses is unverified caller text, not native inclusion/exclusion facts. Cite only sourceAnnotationTexts actually present; deferred text/members unread (resultRef+resultPath). Unknown quantities establish neither zero nor nonzero; totals are not approved/project budget. ") + continuationInstruction()
        : "Candidate ledger with fictional prices only. Native reference counts are not installed quantities; descriptions are caller hypotheses and classification remains pending. Keep Model/Paper and parent/nested scopes separate. Scenario totals use the declared scope assumptions; no approved total or project budget is established. Unmatched prices remain unknown; neither zero nor nonzero is established. The server read complete members only for the selected source summaries; the model has not inspected member records. Full members and exact read plans remain at resultRef plus resultPath. Business-line completeness differs from source completeness. Unreturned lines remain unreviewed. " + continuationInstruction()
    }
  });
  let result = envelope();
  if (segmentPreparation && jsonCharCount(result) > maxPayloadChars) {
    // Per-segment mappings duplicate the flattened annotation text. Defer that
    // mapping first so a small original label can still be quoted at 8k.
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]!, native = { ...recordValue(line.nativeSpecEvidence) };
      if (!Array.isArray(native.annotationsBySegment)) continue;
      line.deferredNativeSpecFields = { annotationsBySegment: { itemCount: native.annotationsBySegment.length,
        resultPath: `lines[${index}].nativeSpecEvidence.annotationsBySegment` } };
      delete native.annotationsBySegment;
      line.nativeSpecEvidence = native;
      line.modelNativeSpecEvidenceComplete = false;
    }
    result = envelope();
  }
  // Preserve small annotation packets for direct quotation. If oversized, defer
  // complete fields before sacrificing business lines. Association and unit
  // uncertainty remain visible even when source text itself is deferred.
  if (segmentPreparation && jsonCharCount(result) > maxPayloadChars) {
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]!, source = sourceLines[index]!;
      const native = recordValue(source.nativeSpecEvidence);
      const deferredFields: Record<string, unknown> = { ...recordValue(line.deferredNativeSpecFields) };
      for (const field of ["segmentIds", "sourceEntityIds"] as const) {
        if (!Array.isArray(source[field])) continue;
        deferredFields[field] = { itemCount: source[field].length, resultPath: `lines[${index}].${field}` };
        delete line[field];
      }
      const evidence = selectedRecordFields(native, ["unitSources", "boundaryMethods", "relationBasis", "unitCalibrationConfirmed", "sourceTextCompleteness",
        "annotationAssociationApproved", "materialConfirmed"]);
      for (const field of ["sourceAnnotationEntityIds", "sourceAnnotationTexts", "annotationsBySegment"] as const) {
        if (!Array.isArray(native[field])) continue;
        deferredFields[field] = { itemCount: native[field].length, resultPath: `lines[${index}].nativeSpecEvidence.${field}` };
      }
      line.nativeSpecEvidence = evidence;
      line.deferredNativeSpecFields = deferredFields;
      line.sourceAnnotationTextsInModel = false;
      line.modelNativeSpecEvidenceComplete = false;
    }
    result = envelope();
  }
  // All business fields in a returned line are atomic. Advance only by complete
  // lines, using the native page's offset rather than array indexes in the file.
  // Only change the row encoding when the existing representation would lose
  // business rows. Keep full rows internally for evidence-display counters.
  if (jsonCharCount(result) > maxPayloadChars && lines.length > 1 && preparation.page) {
    const before = result;
    const candidate = commonCadBoqLineFields(lines);
    if (Object.keys(candidate.commonLineFields).length > 0) {
      sharedLines = candidate;
      const shared = envelope();
      if (jsonCharCount(shared) < jsonCharCount(before)) result = shared;
      else sharedLines = undefined;
    }
  }
  // Machine facts and every business value remain intact. When the packet is
  // still oversized, remove repeated prose before sacrificing another row.
  if (jsonCharCount(result) > maxPayloadChars && segmentPreparation
    && Object.keys(recordValue(preparation.quantityInterpretation)).length > 0) {
    conciseSegmentInstruction = true;
    result = envelope();
  }
  while (jsonCharCount(result) > maxPayloadChars && lines.length > 1 && preparation.page) {
    lines.pop();
    // A single full row is smaller than a common-fields encoding plus its
    // reconstruction instructions. The internal row still contains all values.
    if (lines.length === 1) sharedLines = undefined;
    result = envelope();
  }
  if (jsonCharCount(result) <= maxPayloadChars) return result;
  const unavailable = { ok: false, name: payload.name, resultPreview: {
    operation: "prepare_boq", modelPreviewUnavailable: true,
    reason: "single_business_line_or_metadata_exceeds_model_budget",
    requiredPayloadChars: jsonCharCount(result), modelContextPayloadLimit: maxPayloadChars,
    actualModelMemberRowsDisplayed: 0, memberEvidenceInModel: false,
    instruction: "No business line was supplied to the model. Read the sealed result or increase the evidence context budget; reduce limit for a multi-line page. Do not claim that members or all ledger lines were inspected. No zero quantity, approved quantity or project budget is established."
  } };
  const referenced = { ...unavailable, ...(payload.resultRef ? { resultRef: payload.resultRef } : {}) };
  return jsonCharCount(referenced) <= maxPayloadChars ? referenced : { ...unavailable, resultRefOmitted: true };
}

export function cadToolCallResultForModel(
  call: AgentToolCallPreview,
  baseBudget: ToolResultModelBudget,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  // File selectors are server-owned. Keep the current human-readable name in
  // every model result, including query summaries; the sealed record retains
  // its full identity, authorization and integrity evidence.
  const sourcePreview=recordValue(call.resultPreview),currentDrawing=recordValue(sourcePreview.drawing);
  const currentName=typeof currentDrawing.name==='string'?currentDrawing.name:undefined;
  call={...call,resultSummary:call.ok===false?'Current drawing evidence read failed.'
    :`Read current drawing${currentName?': '+currentName:''}.`,
    resultPreview:{...sourcePreview,...(Object.hasOwn(sourcePreview,'drawing')
      ?{drawing:selectedRecordFields(currentDrawing,['name'])}:{})}};
  const limit=Math.max(1_800,Math.min(baseBudget.maxPayloadChars,sharedPayloadLimit??Number.POSITIVE_INFINITY));
  if(recordValue(recordValue(call.resultPreview).sourceNativeText).schema==='cad-native-text-evidence-v1'){
    const {sourceNativeText:_nativeText,...withoutNativeText}=recordValue(call.resultPreview);
    const other=cadToolCallResultForModel({...call,resultPreview:withoutNativeText},baseBudget,limit);
    // Preserve typed engineering facts first. A literal-text supplement must
    // not evict complete component rows to make room for repeated annotations.
    const {sourceTextEvidence:_vocabulary,...withoutVocabulary}=other;
    const sourceTextEvidence=cadInspectionSourceTextEvidence(call.resultPreview,limit-jsonCharCount(withoutVocabulary)-40);
    if(sourceTextEvidence){
      return {...withoutVocabulary,sourceTextEvidence};
    }
    return other;
  }
  const electrical=recordValue(recordValue(call.resultPreview).sourceElectricalReview);
  if(electrical.status==="read"&&isElectricalReviewSchema(electrical.schema)){
    const evidence=cadToolCallResultCoreForModel({...call,resultRef:undefined,
      resultPreview:{...electrical,drawing:recordValue(call.resultPreview).drawing}},baseBudget,Math.max(1_800,limit-2_000));
    const sourceElectricalReviewEvidence={baseResultPath:"sourceElectricalReview",...recordValue(evidence.resultPreview)};
    const reserved=jsonCharCount(sourceElectricalReviewEvidence)+40;
    if(limit-reserved>=1_800){
      const {sourceElectricalReview:_electrical,...withoutElectrical}=recordValue(call.resultPreview);
      const contract=recordValue(withoutElectrical.measurementContract);
      // An unused specification-method definition is not electrical evidence.
      // Keep actual measurements and every other contract on their existing path.
      const deferContract=call.ok===true&&withoutElectrical.ok!==false&&withoutElectrical.operation==="inspect"
        &&electrical.sourceTableReadComplete===true&&contract.schema==="cad-native-measurement-contract-v1"
        &&contract.sourceTable==="spec_segments"&&contract.evidenceScope==="method_definition_only"&&contract.observedSourceRows===0;
      const other=cadToolCallResultForModel({...call,resultPreview:withoutElectrical},baseBudget,Math.min(6_000,limit-reserved));
      if(deferContract&&Object.hasOwn(recordValue(other.resultPreview),"measurementContract")){
        // Defer after fitting: removing the method must not evict source text
        // or change which measurements the existing inspection view selected.
        const {measurementContract:_contract,...context}=recordValue(other.resultPreview);
        return {...other,resultPreview:context,sourceElectricalReviewEvidence,
          deferredMeasurementContract:{schema:contract.schema,resultPath:"measurementContract",
            evidenceScope:contract.evidenceScope,observedSourceRows:0}};
      }
      return {...other,sourceElectricalReviewEvidence};
    }
  }
  const parts=recordValue(recordValue(call.resultPreview).sourcePartsList);
  if(parts.status==="read"&&["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"].includes(String(parts.schema))){
    const bom=cadToolCallResultCoreForModel({...call,resultRef:undefined,resultPreview:{...parts,drawing:recordValue(call.resultPreview).drawing}},baseBudget,Math.min(24_000,Math.max(1_800,limit-4_000)));
    const sourcePartsListEvidence={baseResultPath:"sourcePartsList",...recordValue(bom.resultPreview)};
    const reserved=jsonCharCount(sourcePartsListEvidence)+40;
    if(limit-reserved>=1_800){
      const {sourcePartsList:_parts,...withoutParts}=recordValue(call.resultPreview);
      const result=cadToolCallResultForModel({...call,resultPreview:withoutParts},baseBudget,limit-reserved);
      return {...result,sourcePartsListEvidence};
    }
  }
  const original=cadToolCallResultCoreForModel(call,baseBudget,sharedPayloadLimit);
  let sourceTextEvidence=call.ok===false?undefined:cadInspectionSourceTextEvidence(call.resultPreview,Math.min(12_000,limit-2_000));
  if(!sourceTextEvidence)return original;
  if(jsonCharCount(original)+jsonCharCount(sourceTextEvidence)+40<=limit)return {...original,sourceTextEvidence};
  const collections=recordArrayForModel(sourceTextEvidence.collections);
  if(sourceTextEvidence.omittedCollections!==0||collections.some(collection=>collection.omittedRows!==0)){
    // A large partial text window must not evict existing measurement or layer evidence.
    sourceTextEvidence=cadInspectionSourceTextEvidence(call.resultPreview,Math.min(12_000,limit-jsonCharCount(original)-40));
    return sourceTextEvidence?{...original,sourceTextEvidence}:original;
  }
  const reserved=jsonCharCount(sourceTextEvidence)+40;
  const projected=cadToolCallResultCoreForModel(call,baseBudget,limit-reserved);
  const originalPreview=recordValue(original.resultPreview),priorityPreview={...recordValue(projected.resultPreview)};
  for(const field of ["capabilityInventory","unitEvidence","measurementCoverage","sceneIntegrity",
    "quantityCoverageFieldMeanings","measurementReconciliation","crossReconciliation","decisionBoundary",
    "entityScopeReconciliation","measurements","semanticProfile"])
    if(field in originalPreview)priorityPreview[field]=originalPreview[field];
  const complete={...projected,resultPreview:priorityPreview,sourceTextEvidence};
  if(jsonCharCount(complete)<=limit)return complete;
  sourceTextEvidence=cadInspectionSourceTextEvidence(call.resultPreview,Math.min(12_000,limit-jsonCharCount(original)-40));
  // Keep source strings outside the recursive object/array compactor.
  return sourceTextEvidence?{...original,sourceTextEvidence}:original;
}

function cadToolCallResultCoreForModel(
  call: AgentToolCallPreview,
  baseBudget: ToolResultModelBudget,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  const limit = Math.max(1_800, Math.min(baseBudget.maxPayloadChars,
    sharedPayloadLimit === undefined ? Number.POSITIVE_INFINITY : Math.floor(sharedPayloadLimit)));
  const preview = recordValue(call.resultPreview);
  if (call.ok === false || preview.ok === false) {
    const partial=cadPartialInspectionForModel(call,limit);
    if(partial)return partial;
    const failurePreview = { ...preview, ok: false, failureSemantics: CAD_FAILURE_SEMANTICS };
    const full = { ok: false, name: call.name, resultSummary: truncateModelString(call.resultSummary, 800),
      ...(call.resultRef ? { resultRef: call.resultRef } : {}), resultPreview: failurePreview };
    if (jsonCharCount(full) <= limit) return full;
    // Retain the unknown-count boundary atomically even with a large error or seal.
    const lean = { ok: false, name: call.name, resultPreview: {
      ok: false, kind: preview.kind, operation: preview.operation,
      error: truncateModelString(stringValue(preview.error) ?? call.error ?? "CAD evidence unavailable", 400),
      failureSemantics: CAD_FAILURE_SEMANTICS,
      ...(Array.isArray(preview.candidates) ? { drawingCandidatesDeferred: true } : {})
    } };
    const referenced = { ...lean, ...(call.resultRef ? { resultRef: call.resultRef } : {}) };
    return jsonCharCount(referenced) <= limit ? referenced : { ...lean, resultRefOmitted: true };
  }
  if (call.name === "agent.cad" && Object.keys(recordValue(preview.measurementContract)).length > 0) {
    // Keep field roles and unknown states intact even when individual source
    // rows are deferred. A schema description is not a fresh measurement.
    const {measurementContract, ...withoutContract} = preview;
    const reserve = jsonCharCount(measurementContract) + 40;
    if (limit - reserve >= 1_800) {
      const fitted = cadToolCallResultCoreForModel({...call, resultPreview: withoutContract}, baseBudget, limit - reserve);
      const complete = {...fitted, resultPreview: {...recordValue(fitted.resultPreview), measurementContract}};
      if (jsonCharCount(complete) <= limit) return complete;
    }
    const unavailable = {ok: false, name: call.name, resultPreview: {
      operation: preview.operation, modelPreviewUnavailable: true, reason: "measurement_contract_exceeds_model_budget",
      ...(preview.operation === "boq_candidates" ? {scopeSemantics: CAD_BOQ_SCOPE_SEMANTICS} : {}),
      requiredPayloadChars: reserve + 1_800, modelContextPayloadLimit: limit,
      instruction: "Increase the evidence budget or read the sealed result. No source quantity or absence is established by this unavailable preview."
    }};
    const referenced = {...unavailable, ...(call.resultRef ? {resultRef: call.resultRef} : {})};
    return jsonCharCount(referenced) <= limit ? referenced : {...unavailable, resultRefOmitted: true};
  }
  if (call.name === "agent.cad" && preview.operation === "inspect" && limit >= 4_000
    && recordValue(preview.smallDrawingEvidence).complete !== true) {
    const discovery = cadLayerDiscoveryForModel(preview);
    if (discovery.includedNames > 0) {
      const original = compactCadToolCallResultForModel(call, baseBudget, sharedPayloadLimit);
      const augmented = { ...original, layerDiscovery: discovery };
      if (jsonCharCount(augmented) <= limit) return augmented;
      // Reserve room before recursive compaction: never cut a source layer name
      // or its JSON encoding in half while still reporting it as included.
      const reserved = jsonCharCount(discovery) + 100;
      const fitted = compactCadToolCallResultForModel(call, baseBudget, limit - reserved);
      const before = recordValue(original.resultPreview), after = recordValue(fitted.resultPreview);
      for (const field of ["capabilityInventory", "unitEvidence", "measurementCoverage", "sceneIntegrity",
        "quantityCoverageFieldMeanings", "measurementReconciliation", "crossReconciliation", "decisionBoundary"]) {
        if (field in before && jsonCharCount(before[field]) > 0
          && JSON.stringify(before[field]) !== JSON.stringify(after[field])) return original;
      }
      return { ...fitted, layerDiscovery: discovery };
    }
  }
  return compactCadToolCallResultForModel(call, baseBudget, sharedPayloadLimit);
}

function compactCadToolCallResultForModel(
  call: AgentToolCallPreview,
  baseBudget: ToolResultModelBudget,
  sharedPayloadLimit?: number
): Record<string, unknown> {
  const payloadCeiling=call.name==="agent.cad"&&recordValue(call.resultPreview).schema==="cad-electrical-terminal-fields-review-v1"
    ?Math.min(baseBudget.maxPayloadChars,6000):baseBudget.maxPayloadChars;
  const budget = {
    ...baseBudget,
    maxPayloadChars: sharedPayloadLimit === undefined
      ? payloadCeiling
      : Math.max(1_800, Math.min(payloadCeiling, Math.floor(sharedPayloadLimit)))
  };
  const completeSource=cadCompleteSourceForModel(call,budget.maxPayloadChars);
  if(completeSource)return completeSource;
  const resultPreview = compactCadPreviewForModel(call.resultPreview, budget);
  const payload = {
    ok: call.ok !== false,
    name: call.name,
    resultSummary: truncateModelString(call.resultSummary, 800),
    ...(call.resultRef ? { resultRef: call.resultRef } : {}),
    resultPreview,
    error: call.error ? truncateModelString(call.error, 1_000) : call.error
  };
  const cadResult = call.name === "agent.cad" ? recordValue(call.resultPreview) : {};
  const directory=compactCadDirectoryForModel(payload,cadResult,budget.maxPayloadChars);
  if(directory)return directory;
  const textWindow=compactCadTextWindowForModel(payload,cadResult,budget.maxPayloadChars);
  if(textWindow)return textWindow;
  const sourcePartsList = cadResult.schema === "eplan-source-parts-list-draft-v1"
    || cadResult.schema === "cad-text-source-parts-list-draft-v1";
  const sourceElectricalReview=isElectricalReviewSchema(cadResult.schema);
  if (cadResult.operation === "prepare_boq" && Array.isArray(cadResult.lines)) {
    return preparedCadBoqForModel(payload, cadResult, budget.maxPayloadChars);
  }
  if (cadResult.operation === "inspect" && recordValue(cadResult.smallDrawingEvidence).complete === true) {
    const direct = { ...payload, resultPreview: {
      ...selectedRecordFields(cadResult, ["ok", "kind", "operation", "projectId", "drawing", "drawingProfile",
        "unitEvidence", "smallDrawingEvidence", "measurements", "measurementReconciliation",
        "sceneIntegrity", "entityScopeReconciliation", "decisionBoundary", "requiresHumanReview"]),
      sceneArtifacts: recordArrayForModel(cadResult.artifacts).slice(0, 8).map((artifact) => selectedRecordFields(artifact, ["kind", "drawingId", "fileName", "complete", "completenessScope", "reachableEntityCount", "displayOnly", "quantityEligible", "partialReasonCode", "partialReasonSha256"])),
      deferredEvidence: "Other inspection inventories remain in the sealed result and can be queried when needed."
    } };
    if (!sourcePartsList && !sourceElectricalReview && jsonCharCount(direct) <= budget.maxPayloadChars) return direct;
  }
  // Small table results already fit the context. Preserve their exact fields,
  // including geometry and identifiers, instead of projecting them a second time.
  if (cadResult.operation === "query_evidence" || cadResult.operation === "measure" || cadResult.operation === "boq_candidates") {
    const direct = { ...payload, resultPreview: cadResult.operation === "boq_candidates"
      ? {...cadResult, scopeSemantics: CAD_BOQ_SCOPE_SEMANTICS} : call.resultPreview };
    if (!sourcePartsList && !sourceElectricalReview && jsonCharCount(direct) <= budget.maxPayloadChars) return direct;
  }
  if (cadResult.operation === "boq_candidates") {
    // Keep source identities intact, and paginate both lists independently.
    // A grouped line can contain thousands of evidence IDs: defer that complete
    // field instead of dropping the line forever at an unchanged page offset.
    const lines = recordArrayForModel(cadResult.lines).slice();
    const blocked = recordArrayForModel(cadResult.blocked).slice();
    const lineCount = lines.length, blockedCount = blocked.length;
    const symbolChecklist = cadResult.sourceTable === "takeoff_summary"
      || lines.some(row => row.unit === "cad_reference_count");
    const page = recordValue(cadResult.page), blockedPage = recordValue(cadResult.blockedPage);
    const fields = selectedRecordFields(cadResult, ["ok", "kind", "operation", "schema", "quantityInterpretation", "blockedScope", "snapshotId", "sourceSha256",
      "sourceTable", "sourceTables", "familySummaries", "sourceRowsRead", "sourceTableReadComplete", "candidateGroupSubtotal",
      "scopeSummaries", "nativeExpansionAssessment", "candidateFilter", "selectedSourceRowCount",
      "assignedSourceCandidateCount", "unassignedSourceCandidateCount", "candidateAllocationComplete",
      "approvedQuantity", "drawingBoqComplete", "automaticPromotionAllowed", "coverageAssessment",
      "scope", "partsListRowCount", "unresolvedLineCount", "requiresHumanReview", "resolvedCandidateSource",
      "configurationNoteCount", "configurationNotesTruncated", "sourceSnapshots"]);
    const deferEvidence = (row: Record<string, unknown>, field: string, index: number) => {
      if (cadResult.schema === "eplan-source-parts-list-draft-v1"||cadResult.schema === "cad-text-source-parts-list-draft-v1") {
        return sourceBomRowForModel(row,field,index);
      }
      if(sourceElectricalReview)return electricalReviewRowForModel(row,field,index,
        payload.resultRef ? budget.maxPayloadChars / 2 : undefined);
      if (row.unit === "cad_reference_count" && typeof row.sourceSummaryId === "string") {
        // Keep the complete source identity and count; move repeated policy text,
        // full query and member evidence to the addressable sealed row.
        return {...selectedRecordFields(row, ["lineId", "sourceTable", "sourceSummaryId", "definitionName",
          "containerName", "sourceLayer", "quantityScope", "unit", "candidateQuantity", ...(!lean ? ["sourceRecordCount"] : []),
          "quantityStatus", "approvedQuantity", "nativeExpansionStatus", "electricalEvidenceRole", "procurementEligible"]),
          detailsResultPath: `${field}[${index}]`};
      }
      const compact = { ...row }, deferred = { ...recordValue(row.deferredEvidenceFields) };
      for (const key of ["segmentIds", "sourceCandidateIds", "sourceHandles", "evidenceEntityIds", "evidenceInstruction", "details", "evidenceJson"]) {
        const value = row[key];
        if (!Array.isArray(value) && typeof value !== "string") continue;
        deferred[key] = { ...(Array.isArray(value) ? { itemCount: value.length } : { characterCount: value.length }),
          resultPath: `${field}[${index}].${key}` };
        delete compact[key];
      }
      if (Object.keys(deferred).length) compact.deferredEvidenceFields = deferred;
      return compact;
    };
    let lean = budget.maxPayloadChars < 4_000;
    const rawEnvelope = () => ({ ...(lean
      ? { ok: payload.ok, name: payload.name, ...(payload.resultRef ? { resultRef: payload.resultRef } : {}) }
      : payload), resultPreview: {
      // These facts describe the upstream native candidate scope, not the
      // current display page. Preserve them atomically even in the lean view.
      ...(lean ? selectedRecordFields(fields, ["operation", "schema", "sourceTable", "scope", "quantityInterpretation", "blockedScope", "sourceSha256", "sourceTables",
        "approvedQuantity", "drawingBoqComplete", "automaticPromotionAllowed"]) : fields),
      ...(lean && Array.isArray(fields.familySummaries) ? {familySummaries: recordArrayForModel(fields.familySummaries)
        .map(family => selectedRecordFields(family, ["sourceTable", "quantityInterpretation", "blockedScope"]))} : {}), lines, blocked,
      // Keep interpretation limits outside recursive truncation, even when
      // coverage, repeated row policy and scope summaries must be deferred.
      scopeSemantics: sourcePartsList ? {
        interpretation: "source_authored_parts_list_not_approved_installation_or_procurement_bom",
        repeatedReferencesAreNotUniqueDeviceIdentities: true,
        catalogueValidation: "source_text_only_not_manufacturer_validated",
        unknownQuantityAndCatalogueRemainNull: true,
        crossScopeQuantitiesAdditive: false
      } : CAD_BOQ_SCOPE_SEMANTICS,
      ...(sourcePartsList ? {drawing: selectedRecordFields(recordValue(cadResult.drawing), ["id", "name", "fileId", "sourceScope"]),
        ...(Array.isArray(cadResult.sourceTablesEvidence) && cadResult.sourceTablesEvidence.length ? {tableEvidence: {
          recordCount: cadResult.sourceTablesEvidence.length, resultPath: "sourceTablesEvidence"
        }} : {}),
        ...(Array.isArray(cadResult.configurationNotes) ? {configurationNotesEvidence: {
          recordCount: cadResult.configurationNotes.length, resultPath: "configurationNotes", rowBindingEstablished: false
        }} : {})} : {}),
      page: { ...(lean ? selectedRecordFields(page, ["offset", "totalRows", "snapshotId"]) : page), returnedRows: lines.length,
        nextOffset: lines.length < lineCount ? Number(page.offset ?? 0) + lines.length : page.nextOffset },
      ...(cadResult.blockedPage ? { blockedPage: { ...(lean ? selectedRecordFields(blockedPage, ["offset", "totalRows",
        // Both lists resume with page.snapshotId. Retain a distinct blocked
        // seal, but do not repeat the identical seal in a constrained view.
        ...(blockedPage.snapshotId !== page.snapshotId ? ["snapshotId"] : [])]) : blockedPage), returnedRows: blocked.length,
        nextOffset: blocked.length < blockedCount ? Number(blockedPage.offset ?? 0) + blocked.length : blockedPage.nextOffset } } : {}),
      returnedChecklistComplete: cadResult.returnedChecklistComplete === true && lines.length === lineCount && blocked.length === blockedCount,
      modelContextTruncated: true,
      ...(lean && symbolChecklist ? (budget.maxPayloadChars < 2_200 ? {} : {
        deferredMetadataPaths: ["scopeSummaries", "nativeExpansionAssessment"]
          .filter(key => Object.hasOwn(cadResult, key))}) : {
        modelVisibleLineCount: lines.length, modelOmittedLineCount: lineCount - lines.length,
        modelVisibleBlockedCount: blocked.length, modelOmittedBlockedCount: blockedCount - blocked.length}),
      instruction: cadResult.schema === "eplan-source-parts-list-draft-v1"||cadResult.schema === "cad-text-source-parts-list-draft-v1"
        ? "Source-authored electrical parts-list drafts, not inferred equipment counts or an approved procurement BOM. Preserve separate source rows with the same tag; unknown catalogue fields stay null. Full list: follow both nextOffset cursors with expectedSnapshotId=page.snapshotId. Field witnesses: fieldEvidenceResultPath in the sealed result."
        : cadResult.schema === "cad-electrical-terminal-fields-review-v1"
        ? "Source terminal-property records only. Each row binds fields to its own native entity. A displayed tag does not prove full device identity. Keep level zero, blank identity and unsplit multi-point text as source values, never quantities or connectivity. Locations and property witnesses remain in the sealed row. Follow page.nextOffset with expectedSnapshotId for the requested record scope."
        : cadResult.schema === "cad-electrical-schematic-review-v1"
        ? "Electrical schematic reference review only. nativeReferenceCount counts authored appearances, never physical devices. candidateQuantity and deviceTag are unresolved. sourceDisplayedTag is a source display label, not full device identity. Technical characteristics are not short device tags. Preserve exported full/identifying DT fields separately. Terminals, field witnesses and raw cross references remain in referencesResultPath. sourceTitleBlocks/configurationNotes in the sealed result are source declarations, not proven cabinet identities or selected options. Follow both nextOffset cursors with expectedSnapshotId=page.snapshotId."
        : cadResult.schema === "cad-electrical-symbol-properties-review-v1"
        ? "Non-EPLAN source properties only. SYMBOL/COIL, FA/FB/FC and sourceInstrumentProperties are authored labels, not verified device tags or counts. I_IDNO can be a function designation; empty I_TAG stays unknown. Keep source rows separate; null quantities, blank ratings and placeholders stay unresolved. Do not merge COLOR=R with SYMBOL=R. Field witnesses: fieldEvidenceResultPath. Document notes are unbound context. Follow both paging cursors for a full checklist."
        : cadResult.schema === "cad-electrical-unit-text-review-v1"
        ? "Source cell/type text review only. Cell numbers and type labels are not physical quantities or full cabinet identities. Do not count duplicate type text, choose spares/reserves, correct mixed Latin/Cyrillic glyphs or bind product-header ratings to a unit. Keep source positions/regions separate. Raw text: fieldEvidenceResultPath; unbound product declarations: sourceProductDeclarations in the sealed result. Follow both paging cursors for a full checklist."
        : cadResult.schema === "cad-electrical-text-annotation-review-v1"
        ? "Literal source annotations in an MCC diagram only. Parenthesized numbers have no established role: never promote sourceNumberText or text appearance counts to quantities. Product labels do not establish manufacturer, catalogue, full device tag or cabinet/circuit membership. Keep repeated labels at separate positions distinct. Exact raw text: fieldEvidenceResultPath. Diagram headings are unbound document context. Follow both paging cursors for a full checklist."
        : cadResult.schema === "cad-electrical-panel-schedule-review-v1"
        ? "Source circuit schedule only. Circuit numbers and circuitSlotCount identify source positions, not device or breaker quantities. Keep X/XX/XXXX placeholders and blank load cells unresolved. sourceBreakerTexts are unsplit source text, not established ratings or poles. Load-column labels do not prove wiring or selected configuration. Preserve title and labeled voltage order separately. Source cells: sourceCellsResultPath; header witnesses: sourcePanelDeclarations. Follow both paging cursors for a full checklist."
        : lean && symbolChecklist
        ? "Full list: use both nextOffset cursors; expectedSnapshotId=page.snapshotId. References are not visible or installed quantity; scopes not additive."
        : lean ? "Full list only: offset=page.nextOffset??page.totalRows; blockedOffset=blockedPage.nextOffset??blockedPage.totalRows; expectedSnapshotId=page.snapshotId. Stop at both null. Details: resultRef/resultPath. Candidates only."
        : "For a summary or first N items, answer the requested subset in returned source order using tool-calculated scopeSummaries; state that it is a subset, without claiming a name sort. Names and layers are source identifiers: they do not establish component type, discipline, physical region or parent-child membership. Parent/nested counts are not additive until physical identities are resolved. Do not enumerate unrelated blocked entries to answer a scoped question. Only for a complete checklist: Continue offset=page.nextOffset??page.totalRows; blockedOffset=blockedPage.nextOffset??blockedPage.totalRows; expectedSnapshotId=page.snapshotId. Stop at both null. Full fields: resultRef/resultPath or detailsResultPath. CAD references are not visible or installed quantity. Unreturned entries remain unreviewed."
    } });
    const envelope = () => {
      const packet = rawEnvelope();
      return sourcePartsList ? {...packet, resultPreview: sourceBomModelPacket(packet.resultPreview,cadResult)}
        :sourceElectricalReview?{...packet,resultPreview:electricalReviewModelPacket(packet.resultPreview,cadResult)}:packet;
    };
    const shrinkRows = () => {
      for (const [field, rows] of [["lines", lines], ["blocked", blocked]] as const)
        for (let index = 0; index < rows.length; index += 1)
          rows[index] = deferEvidence(rows[index]!, field, index);
    };
    // BOM business fields are sufficient for answering. Keep full cell witnesses,
    // repeated headers and coordinates in the immutable, addressable result.
    if (sourcePartsList || sourceElectricalReview) shrinkRows();
    // When the complete packet is oversized, compact every symbol summary
    // before discarding rows. Their repeated query, policy and member fields
    // otherwise consume the budget before a model can see even ten blocks.
    if (symbolChecklist) for (let index = 0; index < lines.length; index += 1)
      if (lines[index]!.unit === "cad_reference_count") lines[index] = deferEvidence(lines[index]!, "lines", index);
    // Individual oversized rows must become addressable summaries before the
    // ordinary page fitting loop; otherwise limit=1 cannot ever make progress.
    for (const [field, rows] of [["lines", lines], ["blocked", blocked]] as const)
      for (let index = 0; index < rows.length; index += 1)
        if (jsonCharCount(rows[index]) > budget.maxPayloadChars / 2)
          rows[index] = deferEvidence(rows[index]!, field, index);
    let fitted = envelope();
    while (jsonCharCount(fitted) > budget.maxPayloadChars && (lines.length || blocked.length)) {
      if (lines.length <= 1 && blocked.length <= 1 && !lean) {
        lean = true; shrinkRows();
      } else if (symbolChecklist && lines.length > 0 && blocked.length > 1) {
        // Keep blocked totals, provenance and an example; unrelated exception
        // detail must not crowd the requested reference checklist out.
        blocked.pop();
      } else if (blocked.length && (lines.length <= 1 || (blocked.length > 1 && jsonCharCount(blocked) > jsonCharCount(lines)))) blocked.pop();
      else lines.pop();
      fitted = envelope();
    }
    if (jsonCharCount(fitted) > budget.maxPayloadChars && !lean) {
      lean = true; fitted = envelope();
    }
    if (jsonCharCount(fitted) > budget.maxPayloadChars ||
      (lineCount + blockedCount > 0 && lines.length + blocked.length === 0)) {
      // Unexpected external metadata or a non-deferrable field may itself
      // exceed the budget. Report an unavailable preview, never an empty BoQ
      // page with an unchanged cursor that would make the agent loop forever.
      const unavailable = { ok: false, name: payload.name, resultPreview: {
        operation: "boq_candidates", modelPreviewUnavailable: true,
        scopeSemantics: CAD_BOQ_SCOPE_SEMANTICS,
        reason: "single_row_or_metadata_exceeds_model_budget",
        instruction: "Read the sealed result or increase the evidence context budget. No empty-list or zero-quantity conclusion is established."
      } };
      const referenced = { ...unavailable, ...(payload.resultRef ? { resultRef: payload.resultRef } : {}) };
      return jsonCharCount(referenced) <= budget.maxPayloadChars ? referenced
        : { ...unavailable, resultRefOmitted: true };
    }
    return fitted;
  }
  if (cadResult.operation === "query_evidence"
    && !["radial_geometry_candidates", "annotation_specs"].includes(String(cadResult.table))) {
    return fitCadQueryRowsForModel(payload, cadResult, budget.maxPayloadChars);
  }
  if (cadResult.operation === "query_evidence" && cadResult.table === "radial_geometry_candidates") {
    const rows = recordArrayForModel(cadResult.rows);
    const summaries = { ...payload, resultPreview: {
      ...cadResult,
      rows: rows.map(row => { const compact=selectedRecordFields(row, ["candidateId", "handle", "layer", "containerName",
        "candidateKind", "centerX", "centerY", "radiusRaw", "maximumRadialCoverage", "largerNearbyCandidateCount",
        "componentClassification", "installedQuantity"]);
        try{const e=JSON.parse(String(row.evidenceJson??""));if(Array.isArray(e.insertPathRootToLeaf)){compact.rootInsertHandle=e.rootInsertHandle;compact.insertPathRootToLeaf=e.insertPathRootToLeaf;compact.circularAfterTransform=e.circularAfterTransform;compact.visibilityConfirmed=e.visibilityConfirmed;}}catch{}
        return compact;
      }),
      modelVisibleRowCount: rows.length, omittedRowCount: 0, modelRowsComplete: true, modelContextTruncated: true,
      deferredEvidence: "All candidate summaries from this page are visible. Detailed support intervals remain in the sealed result. Query radial_geometry_candidates by the exact handle or evidenceId with fieldNames [candidateId, handle, evidenceJson] to examine supporting lines. These summaries are not confirmed components or quantities."
    } };
    if (jsonCharCount(summaries) <= budget.maxPayloadChars) return summaries;
  }
  if (cadResult.operation === "query_evidence" && cadResult.table === "annotation_specs") {
    // Evidence JSON duplicates source text and identifiers. Try retaining every
    // specification row before applying a row cap to a large native response.
    const rows = recordArrayForModel(cadResult.rows);
    const completeRows = { ...payload, resultPreview: {
      ...cadResult,
      rows: rows.map((row, index) => {
        const compact = compactCadQueryRowForModel("annotation_specs", row, index, true);
        delete compact.methodVersion;
        return compact;
      }),
      modelVisibleRowCount: rows.length, omittedRowCount: 0,
      modelRowsComplete: true, modelContextTruncated: true,
      deferredEvidence: "Per-row evidenceJson is retained in the sealed result. All returned specification rows, numeric values, raw text and source identifiers are present in this model view."
    } };
    if (jsonCharCount(completeRows) <= budget.maxPayloadChars) return completeRows;
  }
  const cadRowsField = cadResult.operation === "inspect" ? "measurements" : cadResult.operation === "boq_candidates" ? "lines" : "rows";
  if (Array.isArray(cadResult[cadRowsField])) {
    const initial = fitToolCallResultToModelBudget(payload, budget);
    const sealedRows = recordArrayForModel(cadResult[cadRowsField]).length;
    if (recordArrayForModel(recordValue(initial.resultPreview)[cadRowsField]).length === sealedRows) return initial;
    if (cadResult.operation === "inspect") {
      const prioritized = { ...recordValue(payload.resultPreview) };
      const deferred: string[] = [];
      for (const field of ["evidence", "capabilityInventory", "semanticProfile", "layers", "topologyReconciliation", "crossReconciliation"]) {
        if (!(field in prioritized)) continue;
        delete prioritized[field];
        deferred.push(field);
        const candidate = { ...payload, resultPreview: { ...prioritized,
          deferredEvidence: deferred.join(", ") + ": omitted for context space; detailed semantic evidence is available via query_evidence. Omission is not absence." } };
        if (jsonCharCount(candidate) <= budget.maxPayloadChars
          && recordArrayForModel(prioritized.measurements).length === sealedRows) return candidate;
      }
    }
    // Reserve a small envelope outside recursive preview compaction so an
    // omitted row window cannot silently look like the complete evidence.
    const fitted = fitToolCallResultToModelBudget(payload, { ...budget, maxPayloadChars: budget.maxPayloadChars - 500 });
    const visibleRows = recordArrayForModel(recordValue(fitted.resultPreview)[cadRowsField]).length;
    if (cadResult.operation === "boq_candidates") {
      const originalPage = recordValue(cadResult.page), fittedPreview = recordValue(fitted.resultPreview);
      const resumeOffset = Number(originalPage.offset ?? 0) + visibleRows;
      return { ...fitted, resultPreview: { ...fittedPreview,
        page: { ...originalPage, returnedRows: visibleRows,
          nextOffset: visibleRows < sealedRows ? resumeOffset : originalPage.nextOffset },
        modelContextTruncated: visibleRows < sealedRows,
        modelVisibleLineCount: visibleRows, modelOmittedLineCount: sealedRows - visibleRows,
        instruction: "This model view omits checklist lines. Continue boq_candidates with page.nextOffset and expectedSnapshotId=page.snapshotId before claiming all items were inspected. Missing lines are not absent items. Approved quantities remain unknown; neither zero nor nonzero is established."
      } };
    }
    return {
      ...fitted,
      evidenceCompleteness: {
        sourceField: cadRowsField,
        sealedResultRows: sealedRows,
        modelVisibleRows: visibleRows,
        modelOmittedRows: Math.max(0, sealedRows - visibleRows),
        drawingWideCompletenessEstablished: false,
        instruction: "Bounded result, not whole-drawing coverage. Query omitted rows before a full breakdown; otherwise disclose omissions. A visible-row subtotal is not a complete quantity."
      }
    };
  }
  return fitToolCallResultToModelBudget(payload, budget);
}

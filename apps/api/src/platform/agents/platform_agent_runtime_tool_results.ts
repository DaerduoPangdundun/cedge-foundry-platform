import type { AgentToolCallPreview } from "./platform_agent_runtime_types.js";
import {
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import { recordValue, stringValue } from "./platform_agent_runtime_tools.js";

function toolResultModelBudget(toolName: string): {
  maxPayloadChars: number;
  maxStringChars: number;
  maxArrayItems: number;
  maxObjectKeys: number;
  maxDepth: number;
} {
  if (toolName === "agent.query_objects") {
    return {
      maxPayloadChars: 30_000,
      maxStringChars: 1_200,
      maxArrayItems: 100,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === "agent.cad") {
    return {
      maxPayloadChars: 16_000,
      maxStringChars: 1_500,
      maxArrayItems: 16,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL_NAME) {
    return {
      // The core runtime already produces an agent-facing, governed preview
      // bounded to 18,000 characters. Keep the message envelope above that
      // bound so the final serializer does not replace the whole preview with
      // an omission marker after the rows have already been compacted.
      maxPayloadChars: 24_000,
      maxStringChars: 1_500,
      maxArrayItems: 24,
      maxObjectKeys: 32,
      maxDepth: 5
    };
  }
  if (toolName === PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME) {
    return {
      maxPayloadChars: 6_000,
      maxStringChars: 500,
      maxArrayItems: 24,
      maxObjectKeys: 20,
      maxDepth: 4
    };
  }
  if (toolName === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME || toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME) {
    return {
      maxPayloadChars: toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ? 4_000 : 2_500,
      maxStringChars: toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ? 1_200 : 350,
      maxArrayItems: 6,
      maxObjectKeys: 16,
      maxDepth: 3
    };
  }
  if (toolName === PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME || toolName === PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME) {
    return {
      maxPayloadChars: 4_000,
      maxStringChars: 900,
      maxArrayItems: 12,
      maxObjectKeys: 16,
      maxDepth: 3
    };
  }
  if (toolName === "agent.call_function") {
    return {
      maxPayloadChars: 3_000,
      maxStringChars: 700,
      maxArrayItems: 6,
      maxObjectKeys: 12,
      maxDepth: 3
    };
  }
  if (
    toolName === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
  ) {
    return {
      maxPayloadChars: 30_000,
      maxStringChars: 4_000,
      maxArrayItems: 80,
      maxObjectKeys: 36,
      maxDepth: 6
    };
  }
  if (
    toolName === PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME
  ) {
    return {
      maxPayloadChars: 4_000,
      maxStringChars: 700,
      maxArrayItems: 12,
      maxObjectKeys: 18,
      maxDepth: 4
    };
  }
  return {
    maxPayloadChars: 3_000,
    maxStringChars: 800,
    maxArrayItems: 8,
    maxObjectKeys: 16,
    maxDepth: 3
  };
}

function truncateModelString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from tool result preview]`;
}

function compactToolResultValueForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncateModelString(value, budget.maxStringChars);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= budget.maxDepth) return "[nested tool result preview truncated]";
  if (Array.isArray(value)) {
    const items = value.slice(0, budget.maxArrayItems)
      .map((item) => compactToolResultValueForModel(item, budget, depth + 1));
    if (value.length > budget.maxArrayItems) {
      items.push(`[${value.length - budget.maxArrayItems} more item(s) omitted from tool result preview]`);
    }
    return items;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const compacted: Record<string, unknown> = {};
    for (const [key, entryValue] of entries.slice(0, budget.maxObjectKeys)) {
      compacted[key] = compactToolResultValueForModel(entryValue, budget, depth + 1);
    }
    if (entries.length > budget.maxObjectKeys) {
      compacted.__omittedKeys = entries.length - budget.maxObjectKeys;
    }
    return compacted;
  }
  return String(value);
}

function recordArrayForModel(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(recordValue).filter((item) => Object.keys(item).length > 0)
    : [];
}

function rowWindowMetaForModel(value: unknown): Record<string, unknown> {
  const rowWindow = recordValue(value);
  const { rows: _rows, ...metadata } = rowWindow;
  return metadata;
}

function spreadsheetSheetMetaForModel(value: unknown): Record<string, unknown> {
  const sheet = recordValue(value);
  return {
    name: sheet.name,
    source: sheet.source,
    headerCount: sheet.headerCount,
    headers: sheet.headers,
    rowCountEstimate: sheet.rowCountEstimate,
    keyValuePairCount: sheet.keyValuePairCount,
    rowWindow: rowWindowMetaForModel(sheet.rowWindow),
    focusFields: sheet.focusFields
  };
}

function compactSessionDocumentInspectionPreviewForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>): unknown {
  const result = recordValue(value);
  const inspection = recordValue(result.inspection);
  const structuredEvidence = recordValue(result.structuredEvidence);
  if (structuredEvidence.kind === "spreadsheet" || result.kind === "agent_session_excel_inspection") {
    const rowWindowRows = recordArrayForModel(structuredEvidence.rowWindowRows).length
      ? structuredEvidence.rowWindowRows
      : result.rowWindowRows;
    return compactToolResultValueForModel({
      ok: result.ok,
      kind: result.kind,
      sessionId: result.sessionId,
      file: result.file,
      extraction: result.extraction,
      structuredEvidence: {
        kind: stringValue(structuredEvidence.kind) ?? "spreadsheet",
        file: structuredEvidence.file ?? result.file,
        extraction: structuredEvidence.extraction ?? result.extraction,
        sheetCount: structuredEvidence.sheetCount ?? inspection.sheetCount,
        requestedRowWindow: structuredEvidence.requestedRowWindow ?? inspection.requestedRowWindow,
        sheets: recordArrayForModel(structuredEvidence.sheets ?? inspection.sheets).map(spreadsheetSheetMetaForModel),
        rowWindowRows
      },
      guidance: "Use structuredEvidence.rowWindowRows as the canonical spreadsheet evidence. Sheet rowWindow entries only describe the requested window and intentionally omit duplicate row payloads."
    }, budget);
  }
  if (structuredEvidence.kind === "pdf" || result.kind === "agent_session_pdf_inspection") {
    return compactToolResultValueForModel({
      ok: result.ok,
      kind: result.kind,
      sessionId: result.sessionId,
      file: result.file,
      extraction: result.extraction,
      structuredEvidence: {
        kind: stringValue(structuredEvidence.kind) ?? "pdf",
        file: structuredEvidence.file ?? result.file,
        extraction: structuredEvidence.extraction ?? result.extraction,
        pageCount: structuredEvidence.pageCount ?? inspection.pageCount,
        totalChars: structuredEvidence.totalChars ?? inspection.totalChars,
        pages: structuredEvidence.pages ?? inspection.pages,
        focusFields: structuredEvidence.focusFields ?? inspection.focusFields,
        fieldCoverage: structuredEvidence.fieldCoverage ?? inspection.fieldCoverage,
        queryMatches: structuredEvidence.queryMatches ?? result.queryMatches
      },
      guidance: "Use structuredEvidence pages and queryMatches as the canonical PDF evidence. Project files were not read."
    }, budget);
  }
  return compactToolResultValueForModel(value, budget);
}

function selectedRecordFields(value: unknown, fields: string[]): Record<string, unknown> {
  const record = recordValue(value);
  return Object.fromEntries(fields.filter((field) => record[field] !== undefined).map((field) => [field, record[field]]));
}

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

function compactCadPreviewForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>): unknown {
  const result = recordValue(value);
  if (result.operation !== "inspect") return compactToolResultValueForModel(value, budget);
  const drawingProfile = recordArrayForModel(result.drawingProfile).map((row) => selectedRecordFields(row, [
    "drawingId", "fileName", "relativePath", "format", "acadVersion", "encoding", "unitsCode", "fileBytes",
    "sha256", "drawingSourceSha256", "parserVersion", "recovered", "entityCount", "layoutCount", "layerCount", "blockCount",
    "proxyEntityCount", "extMinJson", "extMaxJson"
  ]));
  const layers = recordArrayForModel(result.layers).map((row) => selectedRecordFields(row, [
    "name", "color", "trueColor", "linetype", "lineweight", "isOff", "isFrozen", "isLocked", "plot"
  ]));
  const semanticProfile = recordArrayForModel(result.semanticProfile).slice(0, 1).map(compactCadSemanticProfileForModel);
  const measurementRows = recordArrayForModel(result.measurements);
  const measurements = measurementRows.slice(0, 8).map((row) => selectedRecordFields(row, [
    "containerName", "layer", "entityType", "definitionName", "quantityScope",
    "metricKind", "normalizedUnit", "normalizedValue", "evidenceCount", "calculation"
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
    drawingProfile,
    layers,
    semanticProfile,
    sceneIntegrity,
    externalReferences: compactExternalReferences,
    measurementCoverage: selectedRecordFields(quantityCoverage, [
      "scope", "methodVersion", "directQuantityPrimitiveCount",
      "insertInstanceCount", "unmatchedDefinitionInstanceCount",
      "expandedQuantityPrimitiveCount", "expandedSourceQuantityPrimitiveCount",
      "unsupportedAnisotropicLengthEntityCount",
      "nestedInsertReferenceCount", "nestedInsertExpandedReferenceCount",
      "nestedInsertUnmatchedReferenceCount", "nestedInsertCycleCount",
      "nestedInsertDepthTruncatedCount", "nestedInsertExpansionApplied",
      "maximumNestedInsertDepth", "maximumNestedInsertDepthReached",
      "nestedQuantitySourcePrimitiveCount", "nestedQuantityRollupRowCount",
      "definitionLayerZeroInheritanceApplied", "blockDefinitionTemplatesDirectlyCounted",
      "definitionInstancesTruncated", "maximumExpandedInsertReferences",
      "maximumExpandedSourcePrimitives", "maximumExpandedPrimitives", "insertReferenceBudgetExhausted",
      "sourcePrimitiveBudgetExhausted", "primitiveBudgetExhausted",
      "quantityExpansionComplete", "quantityExpansionStatus", "quantityIncompleteReasonCount",
      "quantityIncompleteReasonsJson", "quantityCompletenessMethodVersion"
    ]),
    measurements,
    evidence: result.evidence,
    decisionBoundary: result.decisionBoundary,
    interpretationStatus: result.interpretationStatus,
    requiresHumanReview: result.requiresHumanReview,
    modelContextTruncated: true,
    guidance: "Semantic and relation evidence is bounded; check truncation fields and use Model-space topology for Model claims. Check sceneIntegrity.integrityStatus before visual or geometry claims, and externalReferences.status before treating the host drawing as self-contained. Measurements include placed entities plus recursive INSERT counts and compact nested definition rollups. Affine transforms preserve rotation, nonuniform scale, arrays, and layer-0 inheritance. quantityExpansionComplete is the authoritative recursive quantity-expansion gate; inspect quantityIncompleteReasonsJson when it is false. Professional classification remains a separate acceptance gate."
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

function jsonCharCount(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return String(value).length;
  }
}

function logicValueKind(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function logicValueShape(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { kind: "array", itemCount: value.length, rawChars: jsonCharCount(value) };
  if (value && typeof value === "object") return {
    kind: "object",
    keyCount: Object.keys(value as Record<string, unknown>).length,
    rawChars: jsonCharCount(value)
  };
  if (typeof value === "string") return { kind: "string", rawChars: value.length };
  return { kind: logicValueKind(value), rawChars: jsonCharCount(value) };
}

function compactLogicValueForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>): Record<string, unknown> {
  const valueBudget = {
    ...budget,
    maxStringChars: Math.min(budget.maxStringChars, 900),
    maxArrayItems: Math.min(budget.maxArrayItems, 6),
    maxObjectKeys: Math.min(budget.maxObjectKeys, 12),
    maxDepth: Math.min(budget.maxDepth, 3)
  };
  const preview = compactToolResultValueForModel(value, valueBudget);
  const rawChars = jsonCharCount(value);
  const previewChars = jsonCharCount(preview);
  return {
    ...logicValueShape(value),
    preview,
    previewChars,
    ...(previewChars < rawChars || rawChars > valueBudget.maxStringChars
      ? {
          truncated: true,
          guidance: "Bounded Logic output preview only. Use the stored raw tool result for audit; do not infer omitted values."
        }
      : {})
  };
}

function compactLogicOutputsForModel(outputs: unknown, budget: ReturnType<typeof toolResultModelBudget>): unknown {
  const outputRecord = recordValue(outputs);
  if (!Object.keys(outputRecord).length) return compactLogicValueForModel(outputs, budget);
  const entries = Object.entries(outputRecord);
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of entries.slice(0, 8)) {
    compacted[key] = compactLogicValueForModel(value, budget);
  }
  if (entries.length > 8) compacted.__omittedOutputs = entries.length - 8;
  return compacted;
}

function scalarLogicOutputsForModel(outputs: unknown): Record<string, string | number | boolean | null> {
  const outputRecord = recordValue(outputs);
  const scalarOutputs: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(outputRecord).slice(0, 8)) {
    if (value === null || typeof value === "number" || typeof value === "boolean") scalarOutputs[key] = value;
    if (typeof value === "string" && value.length <= 200) scalarOutputs[key] = value;
  }
  return scalarOutputs;
}

function compactLogicProblemForModel(value: unknown): Record<string, unknown> {
  const problem = recordValue(value);
  return {
    code: problem.code,
    message: typeof problem.message === "string" ? truncateModelString(problem.message, 500) : problem.message,
    blockId: problem.blockId,
    severity: problem.severity
  };
}

function compactLogicBlockForModel(value: unknown): Record<string, unknown> {
  const block = recordValue(value);
  return {
    blockId: block.blockId,
    kind: block.kind,
    status: block.status,
    label: block.label,
    outputKey: block.outputKey,
    durationMs: block.durationMs,
    summary: typeof block.summary === "string" ? truncateModelString(block.summary, 500) : block.summary,
    ...(block.tokenUsage ? { tokenUsage: block.tokenUsage } : {}),
    ...(Array.isArray(block.diagnostics)
      ? { diagnostics: block.diagnostics.slice(0, 3).map(compactLogicProblemForModel) }
      : {}),
    ...(block.outputPreview !== undefined
      ? { outputPreviewShape: logicValueShape(block.outputPreview) }
      : {})
  };
}

function compactLogicPreviewForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>): unknown {
  const result = recordValue(value);
  if (result.reused === true || result.preview === undefined) {
    return compactToolResultValueForModel(value, budget);
  }
  if (result.agentFacingPreview === true) {
    return compactToolResultValueForModel(value, budget);
  }
  const preview = recordValue(result.preview);
  const run = recordValue(preview.run);
  const functionMeta = recordValue(result.function);
  const previewProblems = Array.isArray(preview.problems) ? preview.problems : [];
  const runProblems = Array.isArray(run.problems) ? run.problems : [];
  const runBlocks = Array.isArray(run.blocks) ? run.blocks : [];
  const outputs = Object.keys(run).length && run.outputs !== undefined
    ? run.outputs
    : preview.outputs !== undefined
      ? preview.outputs
      : preview.output;
  const outputValues = scalarLogicOutputsForModel(outputs);

  return {
    ok: result.ok,
    functionId: result.functionId,
    function: {
      id: functionMeta.id,
      title: functionMeta.title,
      status: functionMeta.status,
      version: functionMeta.version,
      inputCount: functionMeta.inputCount,
      outputCount: functionMeta.outputCount,
      objectTypeIds: Array.isArray(functionMeta.objectTypeIds) ? functionMeta.objectTypeIds.slice(0, 8) : functionMeta.objectTypeIds
    },
    preview: {
      kind: preview.kind,
      generatedAt: preview.generatedAt,
      status: run.status ?? preview.status,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(run.mode ? { mode: run.mode } : {}),
      ...(run.startedAt ? { startedAt: run.startedAt } : {}),
      ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      ...(outputs !== undefined ? { outputs: compactLogicOutputsForModel(outputs, budget) } : {}),
      ...(Object.keys(outputValues).length ? { outputValues } : {}),
      ...(runBlocks.length
        ? {
            blockCount: runBlocks.length,
            blocks: runBlocks.slice(0, 8).map(compactLogicBlockForModel),
            ...(runBlocks.length > 8 ? { omittedBlocks: runBlocks.length - 8 } : {})
          }
        : {}),
      problems: [...previewProblems, ...runProblems].slice(0, 6).map(compactLogicProblemForModel),
      ...(preview.metrics ? { metrics: compactToolResultValueForModel(preview.metrics, budget) } : {}),
      ...(run.audit ? { audit: run.audit } : {}),
      ...(Array.isArray(run.trace) ? { traceEventCount: run.trace.length } : {})
    },
    modelContextTruncated: true,
    guidance: "AIP Logic returned a bounded preview to the agent model. The full raw Logic result is stored as the tool result for audit and manual inspection."
  };
}

function compactResourceFileExtractionForModel(value: unknown): Record<string, unknown> {
  const extraction = recordValue(value);
  return {
    format: extraction.format,
    quality: extraction.quality,
    parser: extraction.parser,
    pages: extraction.pages,
    itemCount: extraction.itemCount,
    tableCount: extraction.tableCount,
    tableRowCount: extraction.tableRowCount,
    derivedTableCount: extraction.derivedTableCount,
    derivedColumnCount: extraction.derivedColumnCount,
    sourceEncoding: extraction.sourceEncoding,
    rawPreviewBytes: extraction.rawPreviewBytes,
    ...(Array.isArray(extraction.notes)
      ? { notes: extraction.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateModelString(note, 300) : note) }
      : {})
  };
}

function compactResourceFilePreviewForModel(value: unknown, budget: ReturnType<typeof toolResultModelBudget>): Record<string, unknown> {
  const preview = recordValue(value);
  const file = recordValue(preview.file);
  const textPreview = typeof preview.textPreview === "string" ? preview.textPreview : undefined;
  const compactTextPreview = textPreview === undefined
    ? undefined
    : truncateModelString(textPreview, Math.min(budget.maxStringChars, 600));
  const textModelTruncated = textPreview !== undefined && compactTextPreview !== textPreview;
  const fileReaderTruncated = preview.truncated === true;
  const modelContextTruncated = fileReaderTruncated || textModelTruncated;
  return {
    ok: preview.ok !== false,
    projectId: preview.projectId,
    resourceId: preview.resourceId,
    resourceType: preview.resourceType,
    file: {
      projectId: file.projectId,
      resourceId: file.resourceId,
      fileId: file.fileId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes
    },
    sizeBytes: preview.sizeBytes,
    previewBytes: preview.previewBytes,
    encoding: preview.encoding,
    fileReaderTruncated,
    ...(preview.extraction ? { extraction: compactResourceFileExtractionForModel(preview.extraction) } : {}),
    ...(compactTextPreview !== undefined
      ? {
          textPreview: compactTextPreview,
          rawTextPreviewChars: textPreview?.length,
          textPreviewChars: compactTextPreview.length
        }
      : {}),
    ...(Array.isArray(preview.notes)
      ? { notes: preview.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateModelString(note, 300) : note) }
      : {}),
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Bounded file evidence preview only. Use AIP Logic or structured extraction for row-level comparison; do not infer omitted values."
      : "Bounded file evidence packet supplied. Avoid row-level claims unless the value is present in this preview or returned by a structured tool."
  };
}

function compactProjectResourcePreviewForModel(value: unknown): unknown {
  const preview = recordValue(value);
  const projects = Array.isArray(preview.projects) ? preview.projects : [];
  return {
    scope: preview.scope,
    projectId: preview.projectId,
    projectCount: preview.projectCount,
    resourceCount: preview.resourceCount,
    filePreviewCount: preview.filePreviewCount,
    filterResourceType: preview.filterResourceType,
    projects: projects.slice(0, 2).map((projectValue) => {
      const project = recordValue(projectValue);
      const resources = Array.isArray(project.resources) ? project.resources : [];
      return {
        projectId: project.projectId,
        name: project.name,
        resourceCount: project.resourceCount,
        omittedResourceCount: Math.max(0, resources.length - 20),
        resources: resources.slice(0, 20).map((resourceValue) => {
          const resource = recordValue(resourceValue);
          const files = Array.isArray(resource.files) ? resource.files : [];
          return {
            projectId: resource.projectId,
            resourceId: resource.resourceId,
            name: resource.name,
            resourceType: resource.resourceType,
            status: resource.status,
            fileTotal: resource.fileTotal,
            omittedFileCount: Math.max(0, files.length - 8),
            files: files.slice(0, 8).map((fileValue) => {
              const file = recordValue(fileValue);
              return {
                projectId: file.projectId,
                resourceId: file.resourceId,
                fileId: file.fileId,
                fileName: file.fileName,
                mimeType: file.mimeType,
                sizeBytes: file.sizeBytes
              };
            })
          };
        })
      };
    }),
    omittedProjectCount: Math.max(0, projects.length - 2),
    notes: preview.notes
  };
}

function fileEvidenceCompletenessForModel(value: unknown): Record<string, unknown> | undefined {
  const preview = recordValue(value);
  const file = recordValue(preview.file);
  if (!Object.keys(preview).length && !Object.keys(file).length) return undefined;
  const truncatedForModel = preview.modelContextTruncated === true || preview.fileReaderTruncated === true || preview.truncated === true;
  return {
    fileName: file.fileName,
    sizeBytes: preview.sizeBytes,
    previewBytes: preview.previewBytes,
    rawTextPreviewChars: preview.rawTextPreviewChars,
    textPreviewChars: preview.textPreviewChars,
    truncated: truncatedForModel,
    guidance: truncatedForModel
      ? "Only a bounded file evidence preview was supplied to the model. Do not claim omitted file values were inspected."
      : "The supplied model evidence packet was not truncated."
  };
}

export function toolCallResultForModel(call: AgentToolCallPreview): Record<string, unknown> {
  const budget = toolResultModelBudget(call.name);
  const resultPreview = call.name === PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME
    ? compactProjectResourcePreviewForModel(call.resultPreview)
    : call.name === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME
      ? compactResourceFilePreviewForModel(call.resultPreview, budget)
    : call.name === "agent.call_function"
      ? compactLogicPreviewForModel(call.resultPreview, budget)
    : call.name === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
      call.name === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
      ? compactSessionDocumentInspectionPreviewForModel(call.resultPreview, budget)
    : call.name === "agent.cad"
      ? compactCadPreviewForModel(call.resultPreview, budget)
    : compactToolResultValueForModel(call.resultPreview, budget);
  return {
    ok: call.ok !== false,
    name: call.name,
    resultSummary: truncateModelString(call.resultSummary, 800),
    ...(call.name === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME
      ? { evidenceCompleteness: fileEvidenceCompletenessForModel(resultPreview) }
      : {}),
    resultPreview,
    error: call.error ? truncateModelString(call.error, 1_000) : call.error
  };
}

export function toolResultMessagePayload(call: AgentToolCallPreview): string {
  const budget = toolResultModelBudget(call.name);
  const payload = toolCallResultForModel(call);
  const rendered = JSON.stringify(payload);
  if (rendered.length <= budget.maxPayloadChars) return rendered;
  return JSON.stringify({
    ok: payload.ok,
    name: payload.name,
    resultSummary: payload.resultSummary,
    resultPreview: "[tool result preview omitted after model context budget cap]",
    resultPreviewTruncated: true,
    modelContextBudget: {
      maxPayloadChars: budget.maxPayloadChars
    },
    error: payload.error
  });
}

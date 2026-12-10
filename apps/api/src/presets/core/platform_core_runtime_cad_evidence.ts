import { cadCoverageTransport } from "./platform_core_runtime_cad_coverage_transport.js";
export function rowsAsRecords(response: {
  fields: Array<{ name: string }>;
  rows: string[][];
}): Array<Record<string, string>> {
  const names = response.fields.map((field) => field.name);
  return response.rows.map((row) => Object.fromEntries(names.map((name, index) => [name, row[index] ?? ""])));
}

export function semanticProfiles(response: {
  fields: Array<{ name: string }>;
  rows: string[][];
}): Array<Record<string, unknown>> {
  return rowsAsRecords(response).map((row) => ({
    ...Object.fromEntries(Object.entries(row).filter(([key]) => !key.endsWith("Json"))),
    structuralRecordTypeCounts: parseJsonEvidence(row.structuralRecordTypeCountsJson),
    entityTypeCounts: parseJsonEvidence(row.entityTypeCountsJson),
    layerProfiles: parseJsonEvidence(row.layerProfilesJson),
    containerProfiles: parseJsonEvidence(row.containerProfilesJson),
    annotationVocabulary: parseJsonEvidence(row.annotationVocabularyJson),
    blockUsage: parseJsonEvidence(row.blockUsageJson),
    relationshipTypeCounts: parseJsonEvidence(row.relationshipTypeCountsJson),
    annotationPatternCounts: parseJsonEvidence(row.annotationPatternCountsJson),
    relationSubjectEntityTypeCounts: parseJsonEvidence(row.relationSubjectEntityTypeCountsJson),
    annotationRelationGroups: parseJsonEvidence(row.annotationRelationGroupsJson),
    relationCoverage: parseJsonEvidence(row.relationCoverageJson),
    topologyEntityTypeCounts: parseJsonEvidence(row.topologyEntityTypeCountsJson),
    topologyLayerCounts: parseJsonEvidence(row.topologyLayerCountsJson),
    largestTopologyComponents: parseJsonEvidence(row.largestTopologyComponentsJson),
    modelSpaceTopologyComponents: parseJsonEvidence(row.modelSpaceTopologyComponentsJson),
    topologyCoverage: cadCoverageTransport(parseJsonEvidence(row.topologyCoverageJson)),
    coverage: cadCoverageTransport(parseJsonEvidence(row.coverageJson))
  }));
}

export function sceneIntegrity(response: {
  fields: Array<{ name: string }>;
  rows: string[][];
}): Record<string, unknown> {
  const row = rowsAsRecords(response)[0] ?? {};
  const {
    layersJson: _layers,
    blockIndexJson: _blockIndex,
    chunkIndexJson: _chunkIndex,
    integrityIssuesJson,
    unsupportedTypeCountsJson,
    unsupportedBlockTypeCountsJson,
    evidenceJson,
    ...compact
  } = row;
  return {
    ...compact,
    integrityIssues: parseJsonEvidence(integrityIssuesJson),
    unsupportedTypes: parseJsonEvidence(unsupportedTypeCountsJson),
    unsupportedBlockTypes: parseJsonEvidence(unsupportedBlockTypeCountsJson),
    evidence: parseJsonEvidence(evidenceJson)
  };
}

export function externalReferenceCoverage(response: {
  rowCount: number;
  fields: Array<{ name: string }>;
  rows: string[][];
}): Record<string, unknown> {
  const references = rowsAsRecords(response);
  const missing = references.filter((row) => row.fileFound !== "true");
  const truncated = response.rowCount > references.length;
  return {
    status: truncated ? "indeterminate" : missing.length ? "partial" : "complete",
    totalReferenceCount: response.rowCount,
    returnedReferenceCount: references.length,
    foundReferenceCount: references.length - missing.length,
    missingReferenceCount: missing.length,
    truncated,
    references
  };
}

export function parseJsonEvidence(value: string | undefined): unknown {
  if (!value) return [];
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return { malformed: true, raw: value };
  }
}

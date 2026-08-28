import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_AGENT_CAD_TOOL } from "./platform_core_runtime_seed.js";
import type {
  PlatformCoreDataConnectionOperations,
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies
} from "./platform_core_runtime_tool_types.js";
import {
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  recordValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

const CAD_SOURCE_TYPE_ID = "cad-drawing-open-source";
const CAD_SOURCE_ID = "source-cad-takeoff-open-source";
const CAD_TABLES = new Set([
  "drawings",
  "layers",
  "blocks",
  "entities",
  "native_entity_index",
  "texts",
  "dimensions",
  "inserts",
  "xrefs",
  "spaces",
  "title_blocks",
  "annotation_specs",
  "leader_associations",
  "walls",
  "spec_takeoff",
  "raster_references",
  "raster_texts",
  "grid_axes",
  "openings",
  "opening_types",
  "scene_manifest",
  "semantic_profile",
  "spatial_evidence",
  "topology_evidence",
  "symbol_candidates",
  "quantity_coverage",
  "quantity_primitives",
  "takeoff_summary"
]);
export const QUERY_TABLES = new Set([
  "blocks",
  "entities",
  "native_entity_index",
  "texts",
  "dimensions",
  "inserts",
  "xrefs",
  "spaces",
  "title_blocks",
  "annotation_specs",
  "leader_associations",
  "walls",
  "spec_takeoff",
  "raster_references",
  "raster_texts",
  "grid_axes",
  "openings",
  "opening_types",
  "scene_manifest",
  "semantic_profile",
  "spatial_evidence",
  "topology_evidence",
  "symbol_candidates",
  "quantity_coverage",
  "quantity_primitives",
  "takeoff_summary"
]);

interface CadDrawingBinding {
  id: string;
  name: string;
  objectRef: string;
  path?: string;
}

export async function createCadToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const rawRecord = recordValue(input);
  const inferred = cadEvidenceArgumentsFromMessage(
    stringValue(rawRecord.query) ?? stringValue(rawRecord.message)
  );
  const record = { ...inferred, ...rawRecord };
  const config = recordValue(record.toolConfig);
  const operation = stringValue(record.operation)
    ?? stringValue(inferred.operation)
    ?? stringValue(config.defaultOperation)
    ?? "inspect";
  if (operation !== "list_drawings" && operation !== "inspect" && operation !== "query_evidence" && operation !== "measure") {
    return failed(input, "CAD operation must be list_drawings, inspect, query_evidence, or measure.");
  }

  const projectId = projectIdFromAgentInput(input);
  if (!projectId) return failed(input, "A project-bound CAD tool requires projectId.");
  const sourceTypeId = firstStringValue(config.sourceTypeId, CAD_SOURCE_TYPE_ID);
  const sourceId = firstStringValue(config.sourceId, CAD_SOURCE_ID);
  if (sourceTypeId !== CAD_SOURCE_TYPE_ID || sourceId !== CAD_SOURCE_ID) {
    return failed(input, "The CAD tool binding must use the governed open-source CAD connector.");
  }

  const dataConnection = dependencies.dataConnection?.();
  const access = { ...projectAccessFromAgentInput(input), projectId };
  if (operation === "list_drawings") {
    const discovered = await discoverDrawings(
      dataConnection,
      config,
      sourceTypeId,
      sourceId,
      stringValue(record.drawingQuery),
      numberLimit(record.limit, numberLimit(config.maxDiscoveryRows, 100, 200), 200),
      access,
      runOptions.signal
    );
    if (!discovered.ok) return failed(input, discovered.error);
    return completed(input, {
      ok: true,
      kind: "agent_cad",
      operation,
      projectId,
      drawings: discovered.drawings.map(publicDrawing),
      matched: discovered.drawings.length,
      decisionBoundary: cadDecisionBoundary(),
      interpretationStatus: "governed_cad_discovery",
      requiresHumanReview: true
    }, `Listed ${discovered.drawings.length} governed CAD drawing(s).`);
  }
  if (!dataConnection?.connectorObjectPreview) {
    return failed(input, "The governed CAD connector preview service is unavailable.");
  }
  const drawingQuery = cadDrawingSelector(stringValue(record.drawingQuery))
    ?? cadDrawingSelectorFromMessage(stringValue(record.query) ?? stringValue(record.message));
  const selected = await selectDrawing(
    config,
    stringValue(record.drawingId),
    drawingQuery,
    dataConnection,
    sourceTypeId,
    sourceId,
    access,
    runOptions.signal
  );
  if (!selected.ok) return failed(input, selected.error, selected.candidates);
  const drawing = selected.drawing;

  try {
    if (operation === "inspect") {
      const inspectLimit = numberLimit(record.limit, numberLimit(config.maxRows, 50, 200), 200);
      const [
        drawingPreview,
        layerPreview,
        sceneManifestPreview,
        xrefPreview,
        semanticProfilePreview,
        quantityCoveragePreview,
        summaryPreview
      ] = await Promise.all([
        preview("drawings", 1),
        preview("layers", inspectLimit),
        preview("scene_manifest", 1),
        preview("xrefs", inspectLimit),
        preview("semantic_profile", 1),
        preview("quantity_coverage", 1),
        preview("takeoff_summary", inspectLimit)
      ]);
      const drawingRows = rowsAsRecords(drawingPreview);
      const previewArtifact = cadSceneArtifact(drawingRows[0]);
      const result = {
        ok: drawingPreview.ok && layerPreview.ok && sceneManifestPreview.ok && xrefPreview.ok
          && semanticProfilePreview.ok && quantityCoveragePreview.ok && summaryPreview.ok,
        kind: "agent_cad",
        operation,
        projectId,
        drawing: publicDrawing(drawing),
        drawingProfile: drawingRows.map(cadDrawingProfileWithoutSceneTransport),
        layers: rowsAsRecords(layerPreview),
        sceneIntegrity: sceneIntegrity(sceneManifestPreview),
        externalReferences: externalReferenceCoverage(xrefPreview),
        semanticProfile: semanticProfiles(semanticProfilePreview),
        quantityCoverage: rowsAsRecords(quantityCoveragePreview),
        measurements: rowsAsRecords(summaryPreview),
        evidence: evidenceMetadata([
          drawingPreview,
          layerPreview,
          sceneManifestPreview,
          xrefPreview,
          semanticProfilePreview,
          quantityCoveragePreview,
          summaryPreview
        ]),
        decisionBoundary: cadDecisionBoundary(),
        interpretationStatus: "observable_cad_evidence",
        requiresHumanReview: true,
        ...(previewArtifact ? { artifact: previewArtifact } : {})
      };
      return completed(input, result, `Inspected governed CAD drawing ${drawing.id}.`);
    }

    const table = operation === "measure"
      ? "takeoff_summary"
      : firstStringValue(record.table, "takeoff_summary")!;
    if (!CAD_TABLES.has(table) || (operation === "query_evidence" && !QUERY_TABLES.has(table))) {
      return failed(input, `CAD evidence table ${table} is not allowed for ${operation}.`);
    }
    const requestedLimit = numberLimit(record.limit, numberLimit(config.maxRows, 50, 200), 200);
    const fetchLimit = Math.max(requestedLimit, operation === "measure" ? 200 : requestedLimit);
    const response = await preview(table, fetchLimit);
    const allRows = rowsAsRecords(response);
    const filteredRows = allRows.filter((row) => matchesFilters(row, record)).slice(0, requestedLimit);
    const result = {
      ok: response.ok,
      kind: "agent_cad",
      operation,
      projectId,
      drawing: publicDrawing(drawing),
      table,
      filters: selectedFilters(record),
      rows: filteredRows,
      matched: filteredRows.length,
      evidence: evidenceMetadata([response]),
      decisionBoundary: cadDecisionBoundary(),
      interpretationStatus: operation === "measure" ? "measurement_candidate" : "observable_cad_evidence",
      requiresHumanReview: true,
      ...(operation === "measure"
        ? { approvalStatus: "candidate_only", note: "Connector-derived measurements are not approved takeoff or BOQ quantities." }
        : {})
    };
    return completed(input, result, operation === "measure"
      ? `Returned ${filteredRows.length} governed CAD measurement candidate(s) for ${drawing.id}.`
      : `Returned ${filteredRows.length} governed CAD evidence row(s) from ${table} for ${drawing.id}.`);
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    return failed(input, error instanceof Error ? error.message : String(error));
  }

  async function preview(table: string, limit: number) {
    throwIfAborted(runOptions.signal);
    const response = await dataConnection!.connectorObjectPreview!(
      tableObjectRef(drawing.objectRef, table),
      sourceTypeId!,
      { limit },
      access,
      sourceId
    );
    throwIfAborted(runOptions.signal);
    if (!response) throw new Error(`CAD connector returned no ${table} preview.`);
    return response;
  }
}

function cadSceneArtifact(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  const row = value ?? {};
  const data = stringValue(row.sceneData);
  if (row.sceneComplete !== true && row.sceneComplete !== "true") return undefined;
  if (!data || stringValue(row.sceneEncoding) !== "gzip+base64") return undefined;
  return {
    kind: "cad_scene",
    version: stringValue(row.sceneVersion) ?? "cad-scene.v1",
    encoding: "gzip+base64",
    data,
    drawingId: stringValue(row.drawingId),
    drawingSourceSha256: stringValue(row.sha256) ?? stringValue(row.drawingSourceSha256),
    fileName: stringValue(row.fileName),
    relativePath: stringValue(row.relativePath),
    modelEntityCount: Number(row.sceneModelEntityCount) || 0,
    reachableEntityCount: Number(row.sceneReachableEntityCount) || 0,
    layerCount: Number(row.sceneLayerCount) || 0,
    blockCount: Number(row.sceneBlockCount) || 0,
    compressedBytes: Number(row.sceneCompressedBytes) || 0,
    uncompressedBytes: Number(row.sceneUncompressedBytes) || 0,
    complete: true
  };
}

function cadDrawingProfileWithoutSceneTransport(value: Record<string, unknown>): Record<string, unknown> {
  const {
    previewDataUrl: _discardedLegacyPreview,
    sceneKind: _sceneKind,
    sceneVersion: _sceneVersion,
    sceneEncoding: _sceneEncoding,
    sceneData: _sceneData,
    sceneModelEntityCount: _sceneModelEntityCount,
    sceneReachableEntityCount: _sceneReachableEntityCount,
    sceneLayerCount: _sceneLayerCount,
    sceneBlockCount: _sceneBlockCount,
    sceneCompressedBytes: _sceneCompressedBytes,
    sceneUncompressedBytes: _sceneUncompressedBytes,
    sceneComplete: _sceneComplete,
    sceneError: _sceneError,
    ...profile
  } = value;
  return profile;
}

function cadDrawingSelectorFromMessage(message: string | undefined): string | undefined {
  if (!message) return undefined;
  const quoted = message.match(/["“'‘]([^"”'’\r\n]+\.(?:dwg|dxf))["”'’]/iu)?.[1];
  if (quoted?.trim()) return quoted.trim();
  const unquoted = message.match(/([^\s，。；;！？!?"'“”‘’<>|：:（）()]+\.(?:dwg|dxf))/iu)?.[1]?.trim();
  if (!unquoted) return undefined;
  return unquoted.replace(
    /^(?:(?:请)?(?:针对|关于|解析|分析|查询|检查|查看|读取|打开|选择|列出|给出|从|在|对))+/u,
    ""
  );
}

function cadDrawingSelector(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return cadDrawingSelectorFromMessage(value) ?? (value.trim() || undefined);
}

function cadEvidenceArgumentsFromMessage(message: string | undefined): Record<string, unknown> {
  if (!message) return {};
  const inferred: Record<string, unknown> = {};
  const table = [...QUERY_TABLES].find((candidate) =>
    new RegExp(`(?:^|[^A-Za-z0-9_])${candidate}(?:$|[^A-Za-z0-9_])`, "iu").test(message)
  );
  const metricKind = message.match(/metricKind\s*[:=]\s*(length|area|count)\b/iu)?.[1]?.toLocaleLowerCase();
  const limitText = message.match(/(?:前|最多)\s*(\d{1,3})\s*条/u)?.[1];
  const limit = limitText ? Number(limitText) : undefined;
  if (table) inferred.table = table;
  if (metricKind) inferred.metricKind = metricKind;
  if (limit && limit >= 1 && limit <= 200) inferred.limit = limit;
  if (table === "takeoff_summary" && metricKind) {
    inferred.operation = "measure";
  } else if (table) {
    inferred.operation = "query_evidence";
  } else if (/\binspect\b/iu.test(message)) {
    inferred.operation = "inspect";
  } else if (/(?:有哪些|列出|查询).{0,12}(?:CAD|DWG|DXF).{0,8}(?:图纸|文件)/iu.test(message)) {
    inferred.operation = "list_drawings";
  }
  return inferred;
}

async function selectDrawing(
  config: Record<string, unknown>,
  requestedId: string | undefined,
  drawingQuery: string | undefined,
  dataConnection: PlatformCoreDataConnectionOperations | undefined,
  sourceTypeId: string,
  sourceId: string,
  access: ReturnType<typeof projectAccessFromAgentInput> & { projectId: string },
  signal?: AbortSignal
): Promise<{ ok: true; drawing: CadDrawingBinding } | { ok: false; error: string; candidates?: CadDrawingBinding[] }> {
  const drawings = configuredDrawings(config);
  if (new Set(drawings.map((drawing) => drawing.id)).size !== drawings.length) {
    return { ok: false, error: "Configured CAD drawing IDs must be unique." };
  }
  const requested = drawingQuery ?? requestedId;
  if (!requested) {
    if (!drawings.length) {
      return { ok: false, error: "No governed CAD drawings are configured for this Agent." };
    }
    const drawingId = stringValue(config.defaultDrawingId) ?? drawings[0]?.id;
    const drawing = drawings.find((candidate) => candidate.id === drawingId);
    return drawing
      ? { ok: true, drawing }
      : { ok: false, error: "No default governed CAD drawing is configured for this Agent." };
  }
  const configured = matchDrawing(drawings, requested);
  if (configured.length === 1) return { ok: true, drawing: configured[0]! };
  if (configured.length > 1) return ambiguousDrawing(requested, configured);
  if (config.allowDiscoveredDrawings !== true) {
    return { ok: false, error: `CAD drawing ${requested} is not configured for this Agent.` };
  }
  const discovered = await discoverDrawings(
    dataConnection,
    config,
    sourceTypeId,
    sourceId,
    cadDrawingDiscoveryQuery(requested),
    numberLimit(config.maxDiscoveryRows, 100, 200),
    access,
    signal
  );
  if (!discovered.ok) return discovered;
  const matches = matchDrawing(discovered.drawings, requested);
  if (matches.length === 1) return { ok: true, drawing: matches[0]! };
  if (matches.length > 1) return ambiguousDrawing(requested, matches);
  return {
    ok: false,
    error: `No governed CAD drawing uniquely matched ${requested}.`,
    candidates: discovered.drawings.slice(0, 10)
  };
}

function configuredDrawings(config: Record<string, unknown>): CadDrawingBinding[] {
  return Array.isArray(config.drawings)
    ? config.drawings.map(recordValue).map((value) => ({
        id: stringValue(value.id) ?? "",
        name: firstStringValue(value.name, value.id) ?? "",
        objectRef: stringValue(value.objectRef) ?? "",
        ...(stringValue(value.path) ? { path: stringValue(value.path)! } : {})
      })).filter((value) => value.id && validDrawingObjectRef(value.objectRef))
    : [];
}

async function discoverDrawings(
  dataConnection: PlatformCoreDataConnectionOperations | undefined,
  config: Record<string, unknown>,
  sourceTypeId: string,
  sourceId: string,
  query: string | undefined,
  limit: number,
  access: ReturnType<typeof projectAccessFromAgentInput> & { projectId: string },
  signal?: AbortSignal
): Promise<{ ok: true; drawings: CadDrawingBinding[] } | { ok: false; error: string }> {
  if (config.allowDiscoveredDrawings !== true) {
    return { ok: false, error: "Dynamic CAD discovery is not enabled for this Agent." };
  }
  if (!dataConnection?.discoverSources) {
    return { ok: false, error: "The governed CAD connector discovery service is unavailable." };
  }
  throwIfAborted(signal);
  const response = await dataConnection.discoverSources({
    ...access,
    sourceId,
    sourceTypeId,
    ...(query ? { query } : {}),
    limit
  });
  throwIfAborted(signal);
  const drawings = (response.sources ?? []).filter((source) => validDrawingObjectRef(source.objectRef)).map((source) => {
    const path = firstStringValue(source.path, source.metadata?.relativePath, source.name) ?? source.name;
    return {
      id: path,
      name: source.name,
      objectRef: source.objectRef,
      ...(path ? { path } : {})
    };
  });
  return { ok: true, drawings };
}

function matchDrawing(drawings: CadDrawingBinding[], requested: string): CadDrawingBinding[] {
  const query = normalizedDrawingSelector(requested);
  const exact = drawings.filter((drawing) => [drawing.id, drawing.name, drawing.path]
    .some((value) => value && normalizedDrawingSelector(value) === query));
  if (exact.length) return exact;
  return drawings.filter((drawing) => [drawing.id, drawing.name, drawing.path]
    .some((value) => {
      if (!value) return false;
      const candidate = normalizedDrawingSelector(value);
      return candidate.includes(query) || query.includes(candidate);
    }));
}

function normalizedDrawingSelector(value: string): string {
  return value.trim().replace(/\\/gu, "/").toLocaleLowerCase();
}

function cadDrawingDiscoveryQuery(requested: string): string {
  const normalized = requested.trim().replace(/\\/gu, "/");
  const fileName = normalized.slice(normalized.lastIndexOf("/") + 1);
  return /\.(?:dwg|dxf)$/iu.test(fileName) ? fileName : requested;
}

function ambiguousDrawing(requested: string, candidates: CadDrawingBinding[]) {
  return {
    ok: false as const,
    error: `CAD drawing ${requested} matched multiple governed files; use an exact name or relative path.`,
    candidates: candidates.slice(0, 10)
  };
}

function publicDrawing(drawing: CadDrawingBinding) {
  return {
    id: drawing.id,
    name: drawing.name,
    ...(drawing.path ? { path: drawing.path } : {}),
    objectRef: drawing.objectRef
  };
}

function validDrawingObjectRef(value: string): boolean {
  return /^drawing:[A-Za-z0-9_-]+:table:drawings$/u.test(value);
}

function tableObjectRef(objectRef: string, table: string): string {
  if (!CAD_TABLES.has(table)) throw new Error(`Unsupported CAD table ${table}.`);
  return objectRef.replace(/:table:drawings$/u, `:table:${table}`);
}

function rowsAsRecords(response: {
  fields: Array<{ name: string }>;
  rows: string[][];
}): Array<Record<string, string>> {
  const names = response.fields.map((field) => field.name);
  return response.rows.map((row) => Object.fromEntries(names.map((name, index) => [name, row[index] ?? ""])));
}

function semanticProfiles(response: {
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
    topologyCoverage: parseJsonEvidence(row.topologyCoverageJson),
    coverage: parseJsonEvidence(row.coverageJson)
  }));
}

function sceneIntegrity(response: {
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

function externalReferenceCoverage(response: {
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

function parseJsonEvidence(value: string | undefined): unknown {
  if (!value) return [];
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return { malformed: true, raw: value };
  }
}

function selectedFilters(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries([
    "layer", "entityType", "containerName", "definitionName", "quantityScope", "metricKind",
    "specKind", "annotationText", "targetEntityType", "fileName", "evidenceId"
  ]
    .map((key) => [key, stringValue(record[key])] as const)
    .filter((entry): entry is [string, string] => Boolean(entry[1])));
}

function matchesFilters(row: Record<string, string>, input: Record<string, unknown>): boolean {
  const filters = selectedFilters(input);
  return Object.entries(filters).every(([key, expected]) => {
      const aliases = key === "layer" ? ["layer", "layerName", "targetLayer"]
        : key === "entityType" ? ["entityType", "subjectEntityType", "targetEntityType"]
        : key === "annotationText" ? ["annotationText", "text", "rawText"]
        : key === "evidenceId" ? ["evidenceId", "summaryId", "topologyId", "entityId", "primitiveId", "specId", "associationId", "specTakeoffId", "referenceId", "rasterTextId"]
        : [key];
    const expectedValues = key === "metricKind"
      ? metricKindFilterValues(expected)
      : [expected];
    return aliases.some((alias) => expectedValues.some(
      (value) => row[alias]?.trim().toLocaleLowerCase() === value.toLocaleLowerCase()
    ));
  });
}

function metricKindFilterValues(value: string): string[] {
  const normalized = value.trim().toLocaleLowerCase();
  const recognized = [
    ["length", ["length", "长度"]],
    ["area", ["area", "面积"]],
    ["count", ["count", "计数", "数量"]]
  ] as const;
  const values = recognized
    .filter(([, aliases]) => aliases.some((alias) => normalized.includes(alias)))
    .map(([metric]) => metric);
  return values.length ? values : [normalized];
}

function evidenceMetadata(responses: Array<{
  rowCount: number;
  rows: string[][];
  provenance: { provider: string; actionable: boolean; diagnostics?: string[] };
}>) {
  return responses.map((response) => ({
    provider: response.provenance.provider,
    actionable: response.provenance.actionable,
    rowCount: response.rowCount,
    returnedRows: response.rows.length,
    truncated: response.rowCount > response.rows.length,
    diagnostics: response.provenance.diagnostics ?? []
  }));
}

function cadDecisionBoundary() {
  return {
    evidenceScope: "cad_geometry_only",
    standardsEvidencePresent: false,
    boqMappingEvidencePresent: false,
    professionalSemanticsApproved: false,
    finalTakeoffApproved: false,
    forbiddenConclusions: [
      "standard_identifier",
      "boq_code",
      "professional_classification",
      "final_takeoff_quantity"
    ],
    instruction: "Do not guess, suggest, or provide example standards, BOQ codes, professional classifications, or final takeoff quantities."
  };
}

function completed(input: unknown, result: Record<string, unknown>, summary: string): PlatformToolRun {
  return {
    tool: PLATFORM_AGENT_CAD_TOOL,
    call: toolCall(PLATFORM_AGENT_CAD_TOOL, input, summary),
    result
  };
}

function failed(input: unknown, error: string, candidates: CadDrawingBinding[] = []): PlatformToolRun {
  return completed(input, {
    ok: false,
    kind: "agent_cad",
    error,
    ...(candidates.length ? { candidates: candidates.map(publicDrawing) } : {}),
    rows: [],
    requiresHumanReview: true
  }, `Governed CAD tool failed: ${error}`);
}

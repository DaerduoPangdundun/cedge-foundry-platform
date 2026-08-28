import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import { bindVerifiedAgentObjectAccess } from "../../platform/agents/platform_agent_object_access.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";
import { QUERY_TABLES } from "./platform_core_runtime_cad_tool.js";
import { PLATFORM_AGENT_CAD_TOOL } from "./platform_core_runtime_seed.js";
import { createPlatformCoreToolService } from "./platform_core_runtime_tools.js";

const DRAWING_OBJECT_REF = "drawing:c3ByaW5rbGVyLWZpeHR1cmUuZHhm:table:drawings";

describe("Agent governed CAD tool", () => {
  it("keeps the declared input schema in sync with the runtime evidence whitelist", () => {
    const tableSchema = (PLATFORM_AGENT_CAD_TOOL.inputSchema as {
      properties?: { table?: { type?: string; enum?: string[] } };
    }).properties?.table;
    assert.ok(tableSchema, "agent.cad must declare a table property");
    assert.equal(tableSchema.type, "string");
    assert.ok(tableSchema.enum, "agent.cad table property must declare an enum whitelist");
    assert.deepEqual(
      [...tableSchema.enum].sort(),
      [...QUERY_TABLES].sort(),
      "agent.cad declared table enum and the runtime QUERY_TABLES whitelist must stay identical"
    );
  });

  it("queries wall detection evidence as a governed table", async () => {
    const service = toolService(async (objectRef) => {
      assert.match(objectRef, /:table:walls$/u);
      return preview(
        ["wallId", "containerName", "layer", "lengthNormalizedM", "thicknessNormalizedM", "scaleDenominator"],
        [["wall-1", "Model", "WALL", "12.4", "0.2", "100"]]
      );
    });
    const run = await service.run("agent.cad", {
      operation: "query_evidence",
      drawingId: "sprinkler",
      table: "walls",
      projectId: "project-one",
      toolConfig: config()
    });
    const result = run?.result as { ok?: boolean; matched?: number; rows?: Array<Record<string, string>> };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.matched, 1);
    assert.equal(result.rows?.[0]?.wallId, "wall-1");
  });

  it("inspects only an allowlisted drawing through the CAD connector", async () => {
    const calls: Array<{ objectRef: string; sourceTypeId: string; sourceId?: string }> = [];
    const service = toolService(async (objectRef, sourceTypeId, _request, _scope, sourceId) => {
      calls.push({ objectRef, sourceTypeId, sourceId });
      return objectRef.endsWith(":table:drawings")
        ? preview(
            ["drawingId", "sourceSha256", "sha256", "fileName", "relativePath", "previewDataUrl", "sceneVersion", "sceneEncoding", "sceneData", "sceneModelEntityCount", "sceneReachableEntityCount", "sceneLayerCount", "sceneBlockCount", "sceneCompressedBytes", "sceneUncompressedBytes", "sceneComplete"],
            [["drawing-one", "sha-256", "sha-256", "fixture.dxf", "drawings/fixture.dxf", "data:image/svg+xml;base64,PHN2Zy8+", "cad-scene.v1", "gzip+base64", "H4sIAAAAAA==", "42", "50", "2", "3", "12", "100", "true"]]
          )
          : objectRef.endsWith(":table:layers")
          ? preview(["layerId", "name"], [["layer-one", "AI_DN80"], ["layer-two", "0"]])
          : objectRef.endsWith(":table:scene_manifest")
            ? preview(
                ["sceneId", "integrityStatus", "overallCompletenessRatio", "overallUnsupportedRecordCount", "integrityIssuesJson", "unsupportedTypeCountsJson", "unsupportedBlockTypeCountsJson", "evidenceJson", "layersJson", "blockIndexJson", "chunkIndexJson"],
                [["scene-one", "partial", "0.98", "2", '["unsupported entities present: 2"]', '[{"entityType":"HATCH","count":2}]', "[]", '{"integrityScope":"layout_and_block_definition_entities"}', "[]", "[]", "[]"]]
              )
          : objectRef.endsWith(":table:xrefs")
            ? preview(
                ["drawingId", "blockName", "xrefPath", "flags", "fileFound"],
                [["drawing-one", "X_ARCH", "missing/arch.dwg", "4", "false"]]
              )
          : objectRef.endsWith(":table:semantic_profile")
            ? preview(
                ["profileId", "entitiesScanned", "entityTypeCountsJson", "layerProfilesJson", "containerProfilesJson", "annotationVocabularyJson", "blockUsageJson", "relationshipTypeCountsJson", "annotationPatternCountsJson", "relationSubjectEntityTypeCountsJson", "annotationRelationGroupsJson", "relationCoverageJson", "topologyEntityTypeCountsJson", "topologyLayerCountsJson", "largestTopologyComponentsJson", "modelSpaceTopologyComponentsJson", "topologyCoverageJson", "coverageJson"],
                [["profile-one", "42", '[{"entityType":"LINE","count":40}]', "[]", "[]", "[]", "[]", '[{"relationship":"nearest_geometry_text_same_layer","count":4}]', '[{"annotationPattern":"diameter_literal","count":4}]', '[{"entityType":"LINE","count":4}]', '[{"annotationText":"DN80","relationshipCount":4}]', '{"methodVersion":"geometry-nearest-v3","maxRelationsPerAnnotation":8,"candidateSelectionTruncated":false}', '[{"entityType":"LINE","count":40}]', '[{"layer":"AI_DN80","count":40}]', '[{"componentRank":1,"entityCount":30}]', '[{"componentRank":2,"containerName":"Model","entityCount":20}]', '{"methodVersion":"endpoint-segment-block-footprint-bulge-and-curve-intersection-candidates-v7","endpointCoincidenceOnly":false,"endpointToSegmentContactsDetected":true,"blockContactsDetected":true,"blockContactGeometry":"insert_anchor_only","blockFootprintIntersectionsDetected":true,"blockFootprintContactSemantics":"transformed_definition_envelope_visual_candidate_only","blockFootprintContactsMergePathComponents":false,"interiorIntersectionsDetected":true,"interiorIntersectionSemantics":"visual_candidate_only","interiorIntersectionsMergePathComponents":false,"curveIntersectionsDetected":true,"curveCurveIntersectionsDetected":true,"curveCoincidentOverlapsDetected":false,"polylineBulgeArcsDetected":true,"collinearOverlapsDetected":true}', '{"scope":"all_parsed_entities","entitiesComplete":true}']]
              )
          : objectRef.endsWith(":table:quantity_coverage")
            ? preview(
                ["coverageId", "scope", "methodVersion", "insertInstanceCount", "expandedQuantityPrimitiveCount", "nestedInsertExpansionApplied", "primitiveBudgetExhausted"],
                [["coverage-one", "placed_entities_and_recursively_nested_insert_definition_geometry", "recursive-insert-affine-geometry-v4", "12", "48", "true", "false"]]
              )
            : preview(["summaryId", "containerName", "quantityScope", "layer", "metricKind"], [["summary-dn80", "Model", "inserted_block_definition_geometry", "AI_DN80", "length"]]);
    });
    const toolConfig = config();

    const run = await service.run("agent.cad", {
      operation: "inspect",
      drawingId: "sprinkler",
      projectId: "project-one",
      toolConfig
    });
    const result = run?.result as {
      ok?: boolean;
      drawingProfile?: Array<Record<string, string>>;
      layers?: Array<Record<string, string>>;
      semanticProfile?: Array<Record<string, unknown>>;
      quantityCoverage?: Array<Record<string, string>>;
      sceneIntegrity?: Record<string, unknown>;
      externalReferences?: Record<string, unknown>;
      measurements?: Array<Record<string, string>>;
      requiresHumanReview?: boolean;
      artifact?: Record<string, unknown>;
    };
    assert.equal(run?.tool.name, "agent.cad");
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.drawingProfile?.[0]?.sourceSha256, "sha-256");
    assert.equal(result.drawingProfile?.[0]?.previewDataUrl, undefined);
    assert.equal(result.drawingProfile?.[0]?.sceneData, undefined);
    assert.deepEqual(result.artifact, {
      kind: "cad_scene",
      version: "cad-scene.v1",
      encoding: "gzip+base64",
      data: "H4sIAAAAAA==",
      drawingId: "drawing-one",
      drawingSourceSha256: "sha-256",
      fileName: "fixture.dxf",
      relativePath: "drawings/fixture.dxf",
      modelEntityCount: 42,
      reachableEntityCount: 50,
      layerCount: 2,
      blockCount: 3,
      compressedBytes: 12,
      uncompressedBytes: 100,
      complete: true
    });
    assert.deepEqual(result.layers?.map((row) => row.name), ["AI_DN80", "0"]);
    assert.equal(result.sceneIntegrity?.integrityStatus, "partial");
    assert.deepEqual(result.sceneIntegrity?.unsupportedTypes, [{ entityType: "HATCH", count: 2 }]);
    assert.deepEqual(result.externalReferences, {
      status: "partial",
      totalReferenceCount: 1,
      returnedReferenceCount: 1,
      foundReferenceCount: 0,
      missingReferenceCount: 1,
      truncated: false,
      references: [{ drawingId: "drawing-one", blockName: "X_ARCH", xrefPath: "missing/arch.dwg", flags: "4", fileFound: "false" }]
    });
    assert.deepEqual(result.semanticProfile?.[0]?.entityTypeCounts, [{ entityType: "LINE", count: 40 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.annotationPatternCounts, [{ annotationPattern: "diameter_literal", count: 4 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.relationCoverage, { methodVersion: "geometry-nearest-v3", maxRelationsPerAnnotation: 8, candidateSelectionTruncated: false });
    assert.deepEqual(result.semanticProfile?.[0]?.topologyEntityTypeCounts, [{ entityType: "LINE", count: 40 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.topologyLayerCounts, [{ layer: "AI_DN80", count: 40 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.largestTopologyComponents, [{ componentRank: 1, entityCount: 30 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.modelSpaceTopologyComponents, [{ componentRank: 2, containerName: "Model", entityCount: 20 }]);
    assert.deepEqual(result.semanticProfile?.[0]?.topologyCoverage, { methodVersion: "endpoint-segment-block-footprint-bulge-and-curve-intersection-candidates-v7", endpointCoincidenceOnly: false, endpointToSegmentContactsDetected: true, blockContactsDetected: true, blockContactGeometry: "insert_anchor_only", blockFootprintIntersectionsDetected: true, blockFootprintContactSemantics: "transformed_definition_envelope_visual_candidate_only", blockFootprintContactsMergePathComponents: false, interiorIntersectionsDetected: true, interiorIntersectionSemantics: "visual_candidate_only", interiorIntersectionsMergePathComponents: false, curveIntersectionsDetected: true, curveCurveIntersectionsDetected: true, curveCoincidentOverlapsDetected: false, polylineBulgeArcsDetected: true, collinearOverlapsDetected: true });
    assert.deepEqual(result.semanticProfile?.[0]?.coverage, { scope: "all_parsed_entities", entitiesComplete: true });
    assert.equal(result.quantityCoverage?.[0]?.methodVersion, "recursive-insert-affine-geometry-v4");
    assert.equal(result.quantityCoverage?.[0]?.expandedQuantityPrimitiveCount, "48");
    assert.equal(result.measurements?.[0]?.summaryId, "summary-dn80");
    assert.equal(result.measurements?.[0]?.containerName, "Model");
    assert.equal(result.requiresHumanReview, true);
    assert.deepEqual(calls.map((call) => call.objectRef), [
      DRAWING_OBJECT_REF,
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:layers"),
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:scene_manifest"),
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:xrefs"),
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:semantic_profile"),
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:quantity_coverage"),
      DRAWING_OBJECT_REF.replace(":table:drawings", ":table:takeoff_summary")
    ]);
    assert.ok(calls.every((call) => call.sourceTypeId === "cad-drawing-open-source"));
    assert.ok(calls.every((call) => call.sourceId === "source-cad-takeoff-open-source"));

    const rejected = await service.run("agent.cad", {
      operation: "inspect",
      drawingId: "unbound-file",
      projectId: "project-one",
      toolConfig
    });
    assert.equal((rejected?.result as { ok?: boolean }).ok, false);
    assert.match(String((rejected?.result as { error?: string }).error), /not configured/u);
    assert.equal(calls.length, 7);
  });

  it("returns filtered connector measurements as review-required candidates", async () => {
    const service = toolService(async (objectRef) => {
      assert.match(objectRef, /:table:takeoff_summary$/u);
      return preview(
        ["summaryId", "containerName", "definitionName", "quantityScope", "layer", "entityType", "metricKind", "normalizedValue", "normalizedUnit"],
        [
          ["summary-dn80", "Model", "VALVE", "inserted_block_definition_geometry", "AI_DN80", "LINE", "length", "25099.97", "m"],
          ["summary-dn40", "Paper-A", "", "placed_entity", "AI_DN40", "LINE", "length", "1200", "m"]
        ]
      );
    });
    const run = await service.run("agent.cad", {
      operation: "measure",
      drawingId: "sprinkler",
      containerName: "Model",
      definitionName: "VALVE",
      quantityScope: "inserted_block_definition_geometry",
      layer: "AI_DN80",
      entityType: "LINE",
      metricKind: "length",
      projectId: "project-one",
      toolConfig: config()
    });
    const result = run?.result as {
      ok?: boolean;
      matched?: number;
      rows?: Array<Record<string, string>>;
      approvalStatus?: string;
      requiresHumanReview?: boolean;
    };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.matched, 1);
    assert.equal(result.rows?.[0]?.summaryId, "summary-dn80");
    assert.equal(result.approvalStatus, "candidate_only");
    assert.equal(result.requiresHumanReview, true);
  });

  it("accepts a natural-language multi-metric measurement filter", async () => {
    const service = toolService(async () => preview(
      ["summaryId", "metricKind", "normalizedValue", "normalizedUnit"],
      [
        ["summary-length", "length", "100", "m"],
        ["summary-area", "area", "20", "m2"],
        ["summary-count", "count", "5", "count"]
      ]
    ));
    const run = await service.run("agent.cad", {
      operation: "measure",
      drawingId: "sprinkler",
      metricKind: "长度、面积、计数",
      projectId: "project-one",
      toolConfig: config()
    });
    const result = run?.result as { ok?: boolean; matched?: number; rows?: Array<Record<string, string>> };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.matched, 3);
    assert.deepEqual(result.rows?.map((row) => row.metricKind), ["length", "area", "count"]);
  });

  it("honors an explicit takeoff summary metric query over the binding default operation", async () => {
    const service = toolService(async () => preview(
      ["summaryId", "layer", "entityType", "metricKind", "normalizedValue", "normalizedUnit"],
      [
        ["summary-length", "PIPE", "LINE", "length", "100", ""],
        ["summary-count", "PIPE", "INSERT", "count", "5", "count"]
      ]
    ));
    const run = await service.run("agent.cad", {
      query: "请查询 takeoff_summary，metricKind=count，仅列前 10 条证据。",
      drawingId: "sprinkler",
      projectId: "project-one",
      toolConfig: config()
    });
    const result = run?.result as {
      ok?: boolean;
      operation?: string;
      matched?: number;
      rows?: Array<Record<string, string>>;
    };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.operation, "measure");
    assert.equal(result.matched, 1);
    assert.equal(result.rows?.[0]?.summaryId, "summary-count");
  });

  it("queries typed annotation specifications and leader-target evidence", async () => {
    const service = toolService(async (objectRef) => {
      if (objectRef.endsWith(":table:annotation_specs")) {
        return preview(
          ["specId", "containerName", "layer", "rawText", "specKind", "valuePrimary", "unit"],
          [
            ["spec-dn80", "Model", "W-PIPE", "DN80", "diameter_nominal", "80", "mm"],
            ["spec-pn16", "Model", "W-PIPE", "PN16", "pressure_rating", "16", "bar"]
          ]
        );
      }
      assert.match(objectRef, /:table:leader_associations$/u);
      return preview(
        ["associationId", "containerName", "annotationText", "targetEntityType", "targetLayer", "confidence"],
        [
          ["leader-dn80", "Model", "DN80", "LINE", "W-PIPE", "0.94"],
          ["leader-note", "Model", "CHECK", "INSERT", "W-EQUIP", "0.72"]
        ]
      );
    });
    const toolConfig = config();

    const specs = await service.run("agent.cad", {
      operation: "query_evidence",
      drawingId: "sprinkler",
      table: "annotation_specs",
      specKind: "diameter_nominal",
      projectId: "project-one",
      toolConfig
    });
    const specResult = specs?.result as { ok?: boolean; matched?: number; rows?: Array<Record<string, string>> };
    assert.equal(specResult.ok, true);
    assert.equal(specResult.matched, 1);
    assert.equal(specResult.rows?.[0]?.valuePrimary, "80");

    const leaders = await service.run("agent.cad", {
      operation: "query_evidence",
      drawingId: "sprinkler",
      table: "leader_associations",
      annotationText: "DN80",
      targetEntityType: "LINE",
      projectId: "project-one",
      toolConfig
    });
    const leaderResult = leaders?.result as { ok?: boolean; matched?: number; rows?: Array<Record<string, string>> };
    assert.equal(leaderResult.ok, true);
    assert.equal(leaderResult.matched, 1);
    assert.equal(leaderResult.rows?.[0]?.associationId, "leader-dn80");
  });

  it("queries governed raster OCR evidence without exposing source paths", async () => {
    const service = toolService(async (objectRef) => {
      assert.match(objectRef, /:table:raster_texts$/u);
      return preview(
        ["rasterTextId", "fileName", "text", "confidence", "anchorUnitX", "anchorUnitY"],
        [
          ["raster-text-dn100", "floor-01.png", "DN100", "0.96", "1200", "800"],
          ["raster-text-note", "floor-01.png", "CHECK", "0.71", "300", "400"]
        ]
      );
    });
    const run = await service.run("agent.cad", {
      operation: "query_evidence",
      drawingId: "sprinkler",
      table: "raster_texts",
      annotationText: "DN100",
      fileName: "floor-01.png",
      projectId: "project-one",
      toolConfig: config()
    });
    const result = run?.result as {
      ok?: boolean;
      matched?: number;
      rows?: Array<Record<string, string>>;
    };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.matched, 1);
    assert.equal(result.rows?.[0]?.rasterTextId, "raster-text-dn100");
    assert.equal(result.rows?.[0]?.fileName, "floor-01.png");
  });

  it("discovers and inspects a governed CAD drawing selected by file name", async () => {
    const discoveredObjectRef = "drawing:ZHluYW1pYy1wbHVtYmluZy5kd2c:table:drawings";
    const service = toolService(
      async (objectRef) => objectRef.endsWith(":table:drawings")
        ? preview(["drawingId", "drawingName", "sourceSha256"], [["drawing-dynamic", "1#楼_t3-水图纸.dwg", "sha-dynamic"]])
        : objectRef.endsWith(":table:layers")
          ? preview(["layerId", "name"], [["layer-water", "W-PIPE"]])
          : objectRef.endsWith(":table:semantic_profile")
            ? preview(
                ["profileId", "entitiesScanned", "entityTypeCountsJson", "layerProfilesJson", "containerProfilesJson", "annotationVocabularyJson", "blockUsageJson", "coverageJson"],
                [["profile-dynamic", "10", "[]", "[]", "[]", "[]", "[]", '{"scope":"all_parsed_entities"}']]
              )
          : preview(["summaryId", "layer", "metricKind"], [["summary-water", "W-PIPE", "length"]]),
      async (request) => {
        assert.ok(request);
        assert.equal(request.projectId, "project-one");
        assert.equal(request.sourceTypeId, "cad-drawing-open-source");
        assert.equal(request.sourceId, "source-cad-takeoff-open-source");
        assert.equal(request.query, "1#楼_t3-水图纸.dwg");
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-08-22T00:00:00.000Z",
          connectorId: "platform.cad-takeoff-open-source",
          sourceTypeId: "cad-drawing-open-source",
          operation: "discoverSources",
          diagnostics: [],
          sources: [{
            objectRef: discoveredObjectRef,
            syncId: "sync-cad-takeoff-extraction",
            name: "1#楼_t3-水图纸.dwg",
            type: "cad_dwg",
            path: "项目案例图纸/1#楼_t3-水图纸.dwg",
            childCount: 12,
            metadata: { relativePath: "项目案例图纸/1#楼_t3-水图纸.dwg" }
          }]
        };
      }
    );
    const run = await service.run("agent.cad", {
      drawingQuery: "CAD解析能力验收 4/5：仅依据项目案例图纸/1#楼_t3-水图纸.dwg 当前证据。",
      projectId: "project-one",
      toolConfig: {
        ...config(),
        defaultOperation: undefined,
        allowDiscoveredDrawings: true
      }
    });
    const result = run?.result as { ok?: boolean; drawing?: { name?: string; path?: string }; layers?: Array<Record<string, string>> };
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.drawing?.name, "1#楼_t3-水图纸.dwg");
    assert.equal(result.drawing?.path, "项目案例图纸/1#楼_t3-水图纸.dwg");
    assert.equal(result.layers?.[0]?.name, "W-PIPE");
  });

  it("fails closed without a project or a governed drawing binding", async () => {
    const service = toolService(async () => {
      throw new Error("connector must not be reached");
    });
    const noProject = await service.run("agent.cad", {
      operation: "inspect",
      toolConfig: config()
    });
    assert.match(String((noProject?.result as { error?: string }).error), /requires projectId/u);

    const noBinding = await service.run("agent.cad", {
      operation: "inspect",
      projectId: "project-one",
      toolConfig: { drawings: [] }
    });
    assert.match(String((noBinding?.result as { error?: string }).error), /No governed CAD drawings/u);
  });
});

function config() {
  return {
    sourceTypeId: "cad-drawing-open-source",
    sourceId: "source-cad-takeoff-open-source",
    defaultOperation: "inspect",
    defaultDrawingId: "sprinkler",
    drawings: [{ id: "sprinkler", name: "Sprinkler fixture", objectRef: DRAWING_OBJECT_REF }],
    maxRows: 50
  };
}

function toolService(
  connectorObjectPreview: NonNullable<PlatformDataConnectionService["connectorObjectPreview"]>,
  discoverSources?: NonNullable<PlatformDataConnectionService["discoverSources"]>
) {
  const dataConnection = {
    registry: async () => { throw new Error("not used"); },
    queryGovernedDataset: async () => { throw new Error("not used"); },
    connectorObjectPreview,
    ...(discoverSources ? { discoverSources } : {})
  } as unknown as PlatformDataConnectionService;
  const service = createPlatformCoreToolService(
    process.cwd(),
    DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
    { namespace: `agent-cad-tool-${Date.now()}` },
    undefined,
    { dataConnection: () => dataConnection }
  );
  return {
    ...service,
    run: (toolName: string, input: unknown) => service.run(toolName, authorized(input))
  };
}

function authorized(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  return bindVerifiedAgentObjectAccess(input as Record<string, unknown>, {
    organizationId: "platform",
    spaceId: "platform-default",
    mode: "read",
    principal: {
      id: "cad-test-user",
      roles: [],
      groups: [],
      permissions: ["platform.admin"],
      source: "verified_session"
    }
  });
}

function preview(fieldNames: string[], rows: string[][]) {
  return {
    ok: true,
    kind: "data_connection_source_preview" as const,
    generatedAt: "2026-08-12T00:00:00.000Z",
    sourceId: "source-cad-takeoff-open-source",
    sourceName: "Open-source CAD drawing folder",
    sampledAt: "2026-08-12T00:00:00.000Z",
    fields: fieldNames.map((name) => ({ name, type: "CHAR", origin: "connector", linked: 0 })),
    rows,
    rowCount: rows.length,
    masked: false,
    provenance: {
      provider: "connector_preview" as const,
      actionable: true,
      actionability: "actionable_snapshot" as const,
      syncIds: ["sync-cad-takeoff-extraction"],
      ontologyDataSources: [],
      diagnostics: []
    }
  };
}

import releaseContract from "./cad_release_contract.json" with { type: "json" };
﻿import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import type {
  DataConnectionConnectorRequest,
  DataConnectionConnectorRunSyncRequest
} from "#shared/data-connection";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import type { CadBridgeDispatch, CadBridgeRequest } from "./bridge.js";
import {
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SUMMARY_SYNC_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  CAD_TAKEOFF_SYNC_ID,
  createCadTakeoffConnectorServiceRuntime,
  objectRefFor,
  parseObjectRef,
  type CadTakeoffConnectorServiceConfig
} from "./service.js";

const temporaryRoot = await mkdtemp(join(tmpdir(), "foundry-cad-connector-test-"));
const sourceRoot = join(temporaryRoot, "source");
const artifactRoot = join(temporaryRoot, "artifacts");
await mkdir(join(sourceRoot, "水消防"), { recursive: true });
await mkdir(artifactRoot, { recursive: true });
await writeFile(join(sourceRoot, "水消防", "一层.dxf"), "0\nSECTION\n0\nEOF\n", "utf8");
await writeFile(join(sourceRoot, "水消防", "二层.dwg"), "AC1032fixture", "utf8");
await writeFile(join(sourceRoot, "水消防", "模型.ifc"), "ISO-10303-21;HEADER;FILE_SCHEMA(('IFC4'));ENDSEC;DATA;ENDSEC;END-ISO-10303-21;", "utf8");
await writeFile(join(sourceRoot, "水消防", "网格.stl"), "solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n", "utf8");
await writeFile(join(sourceRoot, "水消防", "建筑.obj"), "o room\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n", "utf8");
await writeFile(join(sourceRoot, "水消防", "扫描.ply"), "ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n", "utf8");
await writeFile(join(sourceRoot, "水消防", "场景.gltf"), '{"asset":{"version":"2.0"}}', "utf8");
await writeFile(join(sourceRoot, "水消防", "场景.glb"), "glTF fixture", "utf8");
const summaryPath = join(artifactRoot, "takeoff_summary.jsonl");
const summaryRecord = {
  summaryId: "cad-summary:test",
  drawingId: "cad-drawing:test",
  drawingSourceSha256: "sha256-source",
  layer: "FIRE",
  entityType: "CIRCLE",
  metricKind: "count",
  sourceUnitCode: 6,
  normalizedUnit: "count",
  itemCount: 39,
  sourceValue: 39,
  normalizedValue: 39,
  evidenceCount: 39,
  evidenceEntityIdsJson: "[]",
  evidenceTruncated: false,
  calculation: "symbol_candidate_count"
};
await writeFile(summaryPath, `${JSON.stringify(summaryRecord)}\n`, "utf8");
const summarySha256 = createHash("sha256").update(`${JSON.stringify(summaryRecord)}\n`).digest("hex");

after(async () => {
  const { rm } = await import("node:fs/promises");
  await rm(temporaryRoot, { recursive: true, force: true });
});

const config: CadTakeoffConnectorServiceConfig = {
  sourceRoot,
  artifactRoot,
  nativeRuntimePath: process.execPath,
  dwgreadPath: "dwgread",
  previewLimit: 25,
  maxFiles: 100,
  maxSourceBytes: 1024 * 1024,
  timeoutMs: 10_000,
  maxConcurrentBridges: 3
};

const bridgeCalls: CadBridgeRequest[] = [];
const fakeBridge: CadBridgeDispatch = async (request) => {
  bridgeCalls.push(request);
  if (request.operation === "probe") {
    return {
      ok: true,
      operation: "probe",
      runtimeLanguage: "C++20",
      dwgreadReady: true,
      dwgreadVersion: "dwgread 0.14",
      nativeGeometryReady: true,
      nativeGeometryRequired: true,
      nativeGeometryVersion: "foundry-cad-geometry-kernel/1 protocol/1 segment-topology stream-normalize-crcrlf dxf-scan-ascii-v3 dxf-entity-index-v2 dxf-proxy-evidence-v1 step-spf-index-v1 stl-facet-index-v1 obj-triangle-index-v1 ply-mesh-index-v1 gltf2-structural-scan-v1 gltf2-geometry-index-v2 block-footprint-contacts-v1 curve-topology-v1"
    };
  }
  if (request.operation === "inspect") {
    return {
      ok: true,
      operation: "inspect",
      sourceSha256: "sha256-source",
      rowCount: request.table === "texts" ? 12 : 1,
      schema: [{ name: "drawingId", type: "CHAR", origin: "CAD", sourceField: "drawingId" }]
    };
  }
  if (request.operation === "preview") {
    return {
      ok: true,
      operation: "preview",
      sourceSha256: "sha256-source",
      rowCount: 12,
      schema: [{ name: "text", type: "CHAR", origin: "CAD", sourceField: "text" }],
      rows: [["DN65"], ["DN100"]]
    };
  }
  if (request.operation === "preview_bundle") {
    return {
      ok: true,
      operation: "preview_bundle",
      sourceSha256: "sha256-source",
      previews: Object.fromEntries((request.tables ?? []).map((table) => [table, {
        ok: true,
        operation: "preview",
        table,
        sourceSha256: "sha256-source",
        rowCount: 12,
        schema: [{ name: "text", type: "CHAR", origin: "CAD", sourceField: "text" }],
        rows: [[table], [`${table}-second`]]
      }]))
    };
  }
  if (request.operation === "extract" && request.tables?.length === 1 && request.tables[0] === "takeoff_summary") {
    const schema = Object.keys(summaryRecord).map((name) => ({ name, type: name.endsWith("Count") || name.endsWith("Value") || name === "sourceUnitCode" ? "DOUBLE" : "CHAR" }));
    return {
      ok: true,
      operation: "extract",
      sourceSha256: "sha256-source",
      manifestPath: join(artifactRoot, "manifest.json"),
      manifestUri: "file:///cad/manifest.json",
      manifestSha256: "sha256-manifest",
      artifacts: [{
        artifactId: "cad:sha256-source:takeoff_summary:v2",
        kind: "snapshot_table",
        name: "CAD takeoff summary",
        entityRef: "drawing:fixture/table:takeoff_summary",
        table: "takeoff_summary",
        path: summaryPath,
        uri: "file:///cad/takeoff_summary.jsonl",
        mediaType: "application/x-ndjson",
        byteSize: Buffer.byteLength(`${JSON.stringify(summaryRecord)}\n`),
        sha256: summarySha256,
        rowCount: 1,
        schema
      }]
    };
  }
  return {
    ok: true,
    operation: "extract",
    sourceSha256: "sha256-source",
    manifestPath: join(artifactRoot, "manifest.json"),
    manifestUri: "file:///cad/manifest.json",
    manifestSha256: "sha256-manifest",
    artifacts: [{
      artifactId: "cad:sha256-source:entities:v1",
      kind: "snapshot_table",
      name: "CAD entities",
      entityRef: "drawing:fixture/table:entities",
      table: "entities",
      path: join(artifactRoot, "entities.jsonl"),
      uri: "file:///cad/entities.jsonl",
      mediaType: "application/x-ndjson",
      byteSize: 2048,
      sha256: "sha256-entities",
      rowCount: 54,
      schema: [{ name: "entityId", type: "CHAR" }]
    }]
  };
};

function request(value: Record<string, unknown>): DataConnectionConnectorRequest {
  return {
    connectorId: CAD_TAKEOFF_CONNECTOR_ID,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    ...value
  } as DataConnectionConnectorRequest;
}

describe("open-source CAD connector service", () => {
  it("declares a read-only isolated open-source runtime", () => {
    const runtime = createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge });
    assert.equal(runtime.manifest.runtime.placement, "connector_service");
    assert.equal(runtime.manifest.operations.includes("writeBackRecords"), false);
    assert.ok(runtime.manifest.capabilities.includes("reference_backed_artifacts"));
    assert.ok(runtime.manifest.capabilities.includes("endpoint_connectivity_topology"));
    assert.ok(runtime.manifest.capabilities.includes("endpoint_to_segment_topology"));
    assert.ok(runtime.manifest.capabilities.includes("block_anchor_topology"));
    assert.ok(runtime.manifest.capabilities.includes("block_footprint_contact_candidates"));
    assert.ok(runtime.manifest.capabilities.includes("interior_segment_intersection_candidates"));
    assert.ok(runtime.manifest.capabilities.includes("curve_intersection_candidates"));
    assert.ok(runtime.manifest.capabilities.includes("curve_curve_intersection_candidates"));
    assert.ok(runtime.manifest.capabilities.includes("polyline_bulge_arc_topology"));
    assert.ok(runtime.manifest.capabilities.includes("collinear_overlap_candidates"));
    assert.ok(runtime.manifest.capabilities.includes("rotation_and_container_aware_symbol_grouping"));
    assert.ok(runtime.manifest.capabilities.includes("bilingual_layer_role_classification"));
    assert.ok(runtime.manifest.capabilities.includes("closed_outline_space_detection"));
    assert.ok(runtime.manifest.capabilities.includes("title_block_metadata_extraction"));
    assert.ok(runtime.manifest.capabilities.includes("placed_entity_quantity_scope"));
    assert.ok(runtime.manifest.capabilities.includes("block_definition_quantity_exclusion"));
    assert.ok(runtime.manifest.capabilities.includes("container_scoped_takeoff"));
    assert.ok(runtime.manifest.capabilities.includes("insert_definition_quantity_expansion"));
    assert.ok(runtime.manifest.capabilities.includes("anisotropic_insert_length_evaluation"));
    assert.ok(runtime.manifest.capabilities.includes("quantity_coverage_evidence"));
    assert.ok(runtime.manifest.capabilities.includes("canonical_cad_scene_protocol"));
    assert.ok(runtime.manifest.capabilities.includes("scene_integrity_gate"));
    assert.ok(runtime.manifest.capabilities.includes("parallel_drawing_extraction"));
    assert.ok(runtime.manifest.capabilities.includes("native_dxf_entity_index"));
    assert.ok(runtime.manifest.capabilities.includes("native_dxf_header_evidence_v3"));
    assert.ok(runtime.manifest.capabilities.includes("native_proxy_entity_evidence"));
    assert.ok(runtime.manifest.capabilities.includes("native_step_spf_entity_index"));
    assert.ok(runtime.manifest.capabilities.includes("ifc_entity_reference_graph"));
    assert.ok(runtime.manifest.capabilities.includes("native_stl_facet_index"));
    assert.ok(runtime.manifest.capabilities.includes("native_obj_triangle_index"));
    assert.ok(runtime.manifest.capabilities.includes("obj_polygon_triangulation"));
    assert.ok(runtime.manifest.capabilities.includes("native_ply_mesh_index"));
    assert.ok(runtime.manifest.capabilities.includes("point_cloud_vertex_extraction"));
    assert.ok(runtime.manifest.capabilities.includes("native_gltf2_structural_scan"));
    assert.equal(runtime.manifest.version, releaseContract.version);
    assert.ok(runtime.manifest.capabilities.includes("native_gltf2_geometry_index_v2"));
    assert.ok(runtime.manifest.capabilities.includes("gltf_world_transform_materialization"));
    assert.ok(runtime.manifest.capabilities.includes("gltf_scene_graph_validation"));
    assert.ok(runtime.manifest.capabilities.includes("gltf_sparse_accessor_decode"));
    assert.ok(runtime.manifest.capabilities.includes("gltf_mesh_quantization"));
    assert.ok(runtime.manifest.capabilities.includes("gltf_external_resource_content_binding"));
    assert.ok(runtime.manifest.capabilities.includes("binary_dxf_canonicalization"));
    assert.ok(runtime.manifest.capabilities.includes("native_modular_geometry_kernel"));
    assert.ok(runtime.manifest.capabilities.includes("parser_contract_bound_cache"));
    assert.match(runtime.manifest.runtime.notes?.join(" ") ?? "", /GPL-3\.0-or-later/);
  });

  it("round-trips unicode drawing refs without exposing absolute paths", () => {
    const objectRef = objectRefFor("水消防/一层.dxf", "texts");
    assert.equal(objectRef.includes("水消防"), false);
    assert.deepEqual(parseObjectRef(objectRef), { relativePath: "水消防/一层.dxf", table: "texts" });
  });

  it("round-trips every governed CAD table, including underscore names", () => {
    for (const table of ["native_entity_index", "proxy_entities", "exchange_entities", "exchange_entity_references", "mesh_vertices", "mesh_facets", "semantic_profile", "spaces", "takeoff_summary", "title_blocks", "spatial_evidence", "topology_evidence", "symbol_candidates", "quantity_coverage", "quantity_primitives", "scene_manifest", "scene_chunks", "spec_takeoff", "raster_references", "raster_texts", "grid_axes", "material_regions", "text_grids", "dimension_audit", "openings", "opening_types"] as const) {
      const objectRef = objectRefFor("fixtures/sprinkler.dxf", table);
      assert.deepEqual(parseObjectRef(objectRef), { relativePath: "fixtures/sprinkler.dxf", table });
    }
  });

  it("probes the bridge and discovers DWG/DXF files", async () => {
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge }));
    const tested = await service.dispatch(request({ operation: "testConnection", sourceId: "project-cad-source" }));
    assert.equal(tested.operation, "testConnection");
    assert.equal(tested.ok, true);
    if (tested.operation === "testConnection") {
      assert.equal(tested.status, "ready");
      assert.equal(tested.healthEvidence?.connectorSourceId, "project-cad-source");
      assert.equal(tested.healthEvidence?.source.configured, true);
      assert.equal(tested.healthEvidence?.syncs[0]?.syncId, CAD_TAKEOFF_SYNC_ID);
    }

    const discovered = await service.dispatch(request({ operation: "discoverSources", limit: 10 }));
    assert.equal(discovered.operation, "discoverSources");
    if (discovered.operation === "discoverSources") {
      assert.equal(discovered.ok, true);
      assert.equal(discovered.sources.length, 8);
      assert.deepEqual(discovered.sources.map((source) => source.type).sort(), ["cad_dwg", "cad_dxf", "cad_glb", "cad_gltf", "cad_ifc", "cad_obj", "cad_ply", "cad_stl"]);
    }
  });

  it("dispatches schema and preview to the selected table", async () => {
    bridgeCalls.length = 0;
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge }));
    const objectRef = objectRefFor("水消防/一层.dxf", "texts");
    const schema = await service.dispatch(request({ operation: "inspectSchema", objectRef }));
    const preview = await service.dispatch(request({ operation: "previewRecords", objectRef, limit: 2 }));
    assert.equal(schema.operation, "inspectSchema");
    assert.equal(preview.operation, "previewRecords");
    if (preview.operation === "previewRecords") assert.deepEqual(preview.rows, [["DN65"], ["DN100"]]);
    assert.equal(bridgeCalls.at(-1)?.table, "texts");
  });

  it("coalesces Agent inspect previews into six bundles with three parallel dispatches", async () => {
    const calls: CadBridgeRequest[] = [];
    let releaseBundle!: () => void;
    const bundleStarted = new Promise<void>((resolve) => {
      releaseBundle = resolve;
    });
    let bundleCallCount = 0;
    let resolveAllBundlesStarted!: () => void;
    const allBundlesStarted = new Promise<void>((resolve) => {
      resolveAllBundlesStarted = resolve;
    });
    const coordinatedBridge: CadBridgeDispatch = async (bridgeRequest) => {
      calls.push(bridgeRequest);
      if (bridgeRequest.operation === "preview_bundle") {
        bundleCallCount += 1;
        if (bundleCallCount === 3) resolveAllBundlesStarted();
        await bundleStarted;
      }
      return fakeBridge(bridgeRequest);
    };
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(
      config,
      { bridge: coordinatedBridge }
    ));
    const tables = [
      "drawings",
      "layers",
      "scene_manifest",
      "xrefs",
      "semantic_profile",
      "opening_types",
      "quantity_coverage",
      "takeoff_summary"
    ] as const;
    const previews = tables.map((table) => service.dispatch(request({
      operation: "previewRecords",
      objectRef: objectRefFor("水消防/一层.dxf", table),
      limit: 1
    })));
    await allBundlesStarted;
    assert.equal(calls.filter((call) => call.operation === "preview_bundle").length, 3);
    releaseBundle();
    const responses = await Promise.all(previews);
    assert.equal(responses.every((response) => response.operation === "previewRecords"), true);
    const bundles = calls.filter((call) => call.operation === "preview_bundle");
    // Parallel requests can start in either order. Keep each bundle and its table order exact.
    assert.deepEqual(bundles.map((call) => call.tables).sort(), [
      ["drawings", "source_object_evidence"],
      ["layouts", "viewports", "layers", "xrefs"],
      ["scene_manifest"],
      ["semantic_profile", "opening_types"],
      ["takeoff_summary"],
      ["walls", "quantity_coverage"]
    ]);
    assert.equal(calls.filter((call) => call.operation === "preview").length, 0);
    for (let index = 0; index < responses.length; index += 1) {
      const response = responses[index];
      if (response.operation === "previewRecords") assert.deepEqual(response.rows, [[tables[index]]]);
    }
  });

  it("warns at plan time when a drawing will likely exceed the configured timeout", async () => {
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(
      { ...config, timeoutMs: 1_000 },
      { bridge: fakeBridge }
    ));
    // ~64 MiB drawing: far beyond what a 1 s budget can realistically parse.
    const bigRef = objectRefFor("水消防/大图.dwg");
    const absolute = resolve(sourceRoot, "水消防", "大图.dwg");
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, Buffer.alloc(64 * 1024 * 1024));
    try {
      const planned = await service.dispatch(request({ operation: "planSync", objectRefs: [bigRef] }));
      if (planned.operation !== "planSync") return;
      const advisory = planned.diagnostics.find((entry) => entry.code === "cad.timeout.predicted_exceeded");
      assert.ok(advisory, "planSync must surface the predicted-timeout advisory");
      assert.match(advisory.message, /CAD_CONNECTOR_TIMEOUT_MS/);
      assert.equal(planned.plans[0]?.blockers.length, 0, "the advisory must warn, not block");
    } finally {
      await rm(absolute, { force: true });
    }
  });

  it("keeps dry-run bounded and returns reference-backed artifacts for a live extraction", async () => {
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge }));
    const drawingRef = objectRefFor("水消防/一层.dxf");
    const planned = await service.dispatch(request({ operation: "planSync", objectRefs: [drawingRef] }));
    assert.equal(planned.operation, "planSync");
    if (planned.operation === "planSync") assert.equal(planned.plans[0]?.blockers.length, 0);

    const streamed = await service.dispatchRunSyncStream!(request({
      operation: "runSync",
      syncIds: [CAD_TAKEOFF_SYNC_ID],
      objectRefs: [drawingRef],
      dryRun: false,
      transactionType: "snapshot"
    }) as DataConnectionConnectorRunSyncRequest);
    const live = streamed.response;
    assert.equal(live.operation, "runSync");
    if (live.operation !== "runSync") return;
    const run = live.runs[0];
    assert.equal(run?.status, "completed");
    assert.equal(run?.rows, 54);
    assert.equal(run?.artifacts?.[0]?.kind, "manifest");
    assert.equal(run?.artifacts?.[0]?.entityRef, "CadExtractionArtifact");
    assert.deepEqual(run?.artifacts?.[0]?.fields?.slice(0, 3).map((field) => field.name), [
      "artifactId",
      "drawingObjectRef",
      "drawingSourceSha256"
    ]);
    assert.equal(run?.artifacts?.[0]?.rows, undefined);
    assert.equal(run?.artifacts?.[0]?.metadata?.drawingObjectRef, drawingRef);
    assert.equal(run?.artifacts?.[0]?.metadata?.sourceSha256, "sha256-source");
    assert.deepEqual(streamed.artifacts, []);
    assert.equal(run?.artifacts?.[0]?.metadata?.manifestUri, "file:///cad/manifest.json");
    assert.equal(run?.materializationTargets?.some((target) => target.kind === "dataset"), true);
    assert.equal(run?.materializationTargets?.some((target) => target.kind === "media_set"), true);
  });

  it("materializes a bounded platform-ready takeoff summary from the heavy connector", async () => {
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge }));
    const drawingRef = objectRefFor("水消防/一层.dxf");
    const streamed = await service.dispatchRunSyncStream!(request({
      operation: "runSync",
      syncIds: [CAD_TAKEOFF_SUMMARY_SYNC_ID],
      objectRefs: [drawingRef],
      dryRun: false,
      transactionType: "snapshot"
    }) as DataConnectionConnectorRunSyncRequest);
    const response = streamed.response;
    assert.equal(response.operation, "runSync");
    if (response.operation !== "runSync") return;
    const run = response.runs[0];
    assert.equal(run?.syncId, CAD_TAKEOFF_SUMMARY_SYNC_ID);
    assert.equal(run?.status, "completed", run?.detail);
    assert.equal(run?.rows, 1);
    assert.equal(run?.artifacts?.[0]?.entityRef, "CadTakeoffSummary");
    assert.equal(run?.artifacts?.[0]?.rowKeys, undefined);
    assert.equal(run?.artifacts?.[0]?.metadata?.identityMode, "configured_primary_key");
    const rows = [];
    for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
    assert.equal(rows[0]?.rowKey, "cad-summary:test");
    assert.equal(rows[0]?.row?.includes("FIRE"), true);
  });

  it("rejects object refs that escape the configured source root", async () => {
    const service = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge }));
    const response = await service.dispatch(request({
      operation: "previewRecords",
      objectRef: objectRefFor("../outside.dxf", "texts")
    }));
    assert.equal(response.ok, false);
    if (response.operation === "previewRecords") assert.match(response.diagnostics[0]?.message ?? "", /escapes/);
  });

  it("runs drawing refs with bounded parallelism while preserving order", async () => {
    const names = ["水消防/一层.dxf", "水消防/二层.dwg", "给排水/喷淋.dxf", "暖通/风管.dxf"];
    for (const name of names.slice(2)) {
      await mkdir(join(sourceRoot, name.split("/")[0]), { recursive: true });
      await writeFile(join(sourceRoot, name), "0\nSECTION\n0\nEOF\n", "utf8");
    }
    let inFlight = 0;
    let peakInFlight = 0;
    const delays = [45, 10, 30, 20];
    const slowBridge: CadBridgeDispatch = async (bridgeRequest) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      const index = names.indexOf(bridgeRequest.file ?? "");
      await new Promise((resolve) => setTimeout(resolve, delays[index] ?? 10));
      inFlight -= 1;
      return fakeBridge(bridgeRequest);
    };
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge: slowBridge });
    const refs = names.map((name) => objectRefFor(name));
    process.env.CAD_SYNC_CONCURRENCY = "4";
    try {
      const streamed = await service.runSyncStream!({
        ...request({ operation: "runSync" }),
        syncIds: [CAD_TAKEOFF_SYNC_ID],
        objectRefs: refs,
        dryRun: false
      } as DataConnectionConnectorRunSyncRequest);
      assert.equal(streamed.response.operation, "runSync");
      if (streamed.response.operation !== "runSync") return;
      assert.equal(streamed.response.runs.length, refs.length);
      assert.deepEqual(
        streamed.response.runs.map((run) => run.objectRefs?.[0]),
        refs,
        "completion order must follow request order"
      );
      assert.ok(streamed.response.runs.every((run) => run.status === "completed"));
      assert.ok(peakInFlight >= 2, `expected overlapped dispatches, peak=${peakInFlight}`);
      assert.ok(peakInFlight <= 4, `concurrency cap violated, peak=${peakInFlight}`);
    } finally {
      delete process.env.CAD_SYNC_CONCURRENCY;
    }
  });

  it("fails summary streaming when the artifact digest does not match its manifest", async () => {
    const tamperedBridge: CadBridgeDispatch = async (bridgeRequest) => {
      if (bridgeRequest.operation !== "extract") return fakeBridge(bridgeRequest);
      const forged = await fakeBridge(bridgeRequest);
      const summary = forged.artifacts?.find((artifact) => artifact.table === "takeoff_summary");
      if (summary) summary.sha256 = createHash("sha256").update("tampered").digest("hex");
      return forged;
    };
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge: tamperedBridge });
    const drawingRef = objectRefFor("水消防/一层.dxf");
    const streamed = await service.runSyncStream!({
      ...request({ operation: "runSync" }),
      syncIds: [CAD_TAKEOFF_SUMMARY_SYNC_ID],
      objectRefs: [drawingRef],
      dryRun: false
    } as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.artifacts.length, 1);
    await assert.rejects(async () => {
      for await (const _row of streamed.artifacts[0]!.rows) {
        // consume until the verified stream rejects the digest mismatch
      }
    }, /digest does not match/);
  });

  it("blocks runs with unknown sync ids and no resolvable sources", async () => {
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge: fakeBridge });
    const streamed = await service.runSyncStream!({
      ...request({ operation: "runSync" }),
      syncIds: ["sync-not-real"],
      objectRefs: [],
      dryRun: true
    } as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.response.ok, false);
    if (streamed.response.operation === "runSync") {
      assert.equal(streamed.response.runs.length, 0);
      const codes = streamed.response.diagnostics.map((item) => item.code);
      assert.ok(codes.includes("cad.sync.unknown_sync_id"));
      assert.ok(codes.includes("cad.sync.no_sources"));
    }
  });

  it("records blocked run records when extraction fails", async () => {
    const failingBridge: CadBridgeDispatch = async (bridgeRequest) => {
      if (bridgeRequest.operation === "extract") {
        return { ok: false, error: { code: "cad_bridge_failed", message: "LibreDWG conversion failed: corrupt header" } };
      }
      return fakeBridge(bridgeRequest);
    };
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge: failingBridge });
    const drawingRef = objectRefFor("水消防/二层.dwg");
    const streamed = await service.runSyncStream!({
      ...request({ operation: "runSync" }),
      syncIds: [CAD_TAKEOFF_SYNC_ID],
      objectRefs: [drawingRef],
      dryRun: false
    } as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.response.ok, false);
    if (streamed.response.operation === "runSync") {
      const run = streamed.response.runs[0];
      assert.equal(run?.status, "blocked");
      assert.match(run?.detail ?? "", /corrupt header/);
      assert.deepEqual(run?.blockers, ["LibreDWG conversion failed: corrupt header"]);
    }
  });
});

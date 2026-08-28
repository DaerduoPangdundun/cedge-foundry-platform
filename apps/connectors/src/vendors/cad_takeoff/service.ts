import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorHealthEvidence,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncArtifactStreamRow,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRunSyncStreamResult,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import {
  createCadBridgeProcessDispatch,
  type CadBridgeArtifact,
  type CadBridgeDispatch,
  type CadBridgeRequest,
  type CadBridgeResponse,
  type CadBridgeSchemaField
} from "./bridge.js";

export const CAD_TAKEOFF_CONNECTOR_ID = "platform.cad-takeoff-open-source";
export const CAD_TAKEOFF_SOURCE_TYPE_ID = "cad-drawing-open-source";
export const CAD_TAKEOFF_SOURCE_ID = "source-cad-takeoff-open-source";
export const CAD_TAKEOFF_SYNC_ID = "sync-cad-takeoff-extraction";
export const CAD_TAKEOFF_SUMMARY_SYNC_ID = "sync-cad-takeoff-summary";
export const CAD_TAKEOFF_AGENT_ID = "agent-cad-takeoff-connector-service";
export const CAD_TABLES = [
  "drawings",
  "layers",
  "blocks",
  "entities",
  "native_entity_index",
  "proxy_entities",
  "exchange_entities",
  "exchange_entity_references",
  "mesh_vertices",
  "mesh_facets",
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
  "material_regions",
  "text_grids",
  "dimension_audit",
  "openings",
  "opening_types",
  "scene_manifest",
  "scene_chunks",
  "semantic_profile",
  "spatial_evidence",
  "topology_evidence",
  "symbol_candidates",
  "quantity_coverage",
  "quantity_primitives",
  "takeoff_summary"
] as const;
export type CadTableName = typeof CAD_TABLES[number];

const CAD_EXTENSIONS = new Set([".dwg", ".dxf", ".ifc", ".step", ".stp", ".stl", ".obj", ".ply", ".gltf", ".glb"]);
const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_MAX_FILES = 2_000;
const DEFAULT_MAX_SOURCE_BYTES = 512 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_CONCURRENT_BRIDGES = 3;
const MAX_STREAM_ROW_BYTES = 8 * 1024 * 1024;
const AGENT_INSPECT_PREVIEW_TABLES = [
  "drawings",
  "layers",
  "scene_manifest",
  "xrefs",
  "semantic_profile",
  "opening_types",
  "quantity_coverage",
  "takeoff_summary"
] as const satisfies readonly CadTableName[];
const AGENT_INSPECT_PREVIEW_TABLE_SET = new Set<CadTableName>(AGENT_INSPECT_PREVIEW_TABLES);
const AGENT_INSPECT_PREVIEW_GROUPS = [
  ["drawings", "scene_manifest", "layers", "xrefs"],
  ["semantic_profile", "opening_types"],
  ["quantity_coverage", "takeoff_summary"]
] as const satisfies readonly (readonly CadTableName[])[];
const AGENT_INSPECT_BUNDLE_TTL_MS = 5 * 60_000;
const AGENT_INSPECT_BUNDLE_MAX_ENTRIES = 4;

function cadSourceType(extension: string): string {
  if (extension === ".dwg") return "cad_dwg";
  if (extension === ".dxf") return "cad_dxf";
  if (extension === ".ifc") return "cad_ifc";
  if (extension === ".stl") return "cad_stl";
  if (extension === ".obj") return "cad_obj";
  if (extension === ".ply") return "cad_ply";
  if (extension === ".gltf") return "cad_gltf";
  if (extension === ".glb") return "cad_glb";
  return "cad_step";
}

function cadParser(extension: string): string {
  if (extension === ".dwg") return "libredwg+native-dxf+ezdxf";
  if (extension === ".dxf") return "native-dxf+ezdxf";
  if (extension === ".stl") return "native-stl";
  if (extension === ".obj") return "native-obj";
  if (extension === ".ply") return "native-ply";
  if (extension === ".gltf" || extension === ".glb") return "native-gltf2";
  return "native-step-spf";
}

export interface CadTakeoffConnectorServiceConfig {
  sourceRoot?: string;
  artifactRoot: string;
  bridgePath: string;
  pythonPath: string;
  pythonArgs: string[];
  dwgreadPath?: string;
  previewLimit: number;
  maxFiles: number;
  maxSourceBytes: number;
  timeoutMs: number;
  /** Optional; defaults to DEFAULT_MAX_CONCURRENT_BRIDGES when omitted. */
  maxConcurrentBridges?: number;
}

export interface CadTakeoffConnectorRuntimeOptions {
  bridge?: CadBridgeDispatch;
}

interface ParsedObjectRef {
  relativePath: string;
  table: CadTableName;
}

export function cadTakeoffConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: CAD_TAKEOFF_CONNECTOR_ID,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    name: "Open-source CAD drawings",
    vendor: "Foundry Platform / native C++ / ezdxf / GNU LibreDWG",
    family: "CAD / Engineering Cost",
    protocol: "Local filesystem + native C++/isolated Python bridge",
    version: "0.10.0",
    status: "experimental",
    capabilities: [
      "test_connection",
      "discover_sources",
      "inspect_schema",
      "preview_records",
      "plan_sync",
      "run_sync",
      "batch_sync",
      "media_sync",
      "source_exploration",
      "virtual_media",
      "open_source_cad_parse",
      "native_dxf_header_evidence_v3",
      "native_dxf_entity_index",
      "native_proxy_entity_evidence",
      "native_step_spf_structural_scan",
      "native_step_spf_entity_index",
      "ifc_exchange_entity_extraction",
      "ifc_entity_reference_graph",
      "native_stl_structural_scan",
      "native_stl_facet_index",
      "native_obj_structural_scan",
      "native_obj_triangle_index",
      "obj_polygon_triangulation",
      "native_ply_structural_scan",
      "native_ply_mesh_index",
      "ply_ascii_and_binary_endianness",
      "point_cloud_vertex_extraction",
      "native_gltf2_structural_scan",
      "native_gltf2_geometry_index_v2",
      "glb_container_validation",
      "gltf_resource_boundary_validation",
      "gltf_scene_graph_validation",
      "gltf_accessor_geometry_decode",
      "gltf_world_transform_materialization",
      "gltf_triangle_strip_and_fan",
      "gltf_sparse_accessor_decode",
      "gltf_mesh_quantization",
      "gltf_external_resource_content_binding",
      "mesh_facet_extraction",
      "binary_dxf_canonicalization",
      "native_modular_geometry_kernel",
      "parser_contract_bound_cache",
      "reference_backed_artifacts",
      "complete_drawing_semantic_profile",
      "normalized_spatial_evidence",
      "geometry_calibrated_annotation_relations",
      "endpoint_connectivity_topology",
      "endpoint_to_segment_topology",
      "block_anchor_topology",
      "block_footprint_contact_candidates",
      "interior_segment_intersection_candidates",
      "curve_intersection_candidates",
      "curve_curve_intersection_candidates",
      "polyline_bulge_arc_topology",
      "collinear_overlap_candidates",
      "symbol_candidate_extraction",
      "rotation_and_container_aware_symbol_grouping",
      "bilingual_layer_role_classification",
      "closed_outline_space_detection",
      "title_block_metadata_extraction",
      "structured_annotation_spec_extraction",
      "leader_arrow_annotation_associations",
      "multileader_arrow_support",
      "parallel_pair_wall_detection",
      "spec_linked_quantity_rollup",
      "raster_underlay_references",
      "optional_rapidocr_raster_text_extraction",
      "structural_grid_axis_detection",
      "hatch_pattern_material_semantics",
      "aligned_text_schedule_detection",
      "dimension_override_discrepancy_audit",
      "door_window_opening_schedule",
      "parallel_drawing_extraction",
      "canonical_cad_scene_protocol",
      "scene_integrity_gate",
      "quantity_primitive_extraction",
      "placed_entity_quantity_scope",
      "block_definition_quantity_exclusion",
      "container_scoped_takeoff",
      "insert_definition_quantity_expansion",
      "anisotropic_insert_length_evaluation",
      "quantity_coverage_evidence",
      "drawing_unit_normalization"
    ],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    auth: {
      mode: "local_runtime",
      secretRefRequired: false,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: CAD_TAKEOFF_CONNECTOR_ID,
      serviceName: "cad-takeoff-connector-service",
      artifactTransport: "platform_blob_ndjson_v1",
      worker: { type: "local_runtime", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "The connector service owns the Foundry protocol and invokes an isolated Python bridge.",
        "DXF is parsed by ezdxf; DWG is converted by the separate GNU LibreDWG dwgread process.",
        "IFC/STEP/STP are structurally validated and indexed by the bounded streaming C++ STEP-SPF module.",
        "Binary and ASCII STL meshes are structurally validated and facet-indexed by the C++ mesh module.",
        "Wavefront OBJ meshes are structurally validated, semantic groups retained, and polygon faces deterministically triangulated and indexed by the C++ mesh module.",
        "PLY scan meshes and point clouds support ASCII plus little/big-endian binary bodies, governed vertex properties, and deterministic face triangulation.",
        "glTF 2.0 and GLB use an independent C++ module for strict JSON/container, local resource, sparse and quantized accessor, primitive, acyclic scene-graph validation, world-transformed vertex materialization, and triangle/strip/fan indexing.",
        "External glTF buffers and images participate in the content identity used by native indexes, drawing IDs, extraction reuse, and preview caches.",
        "Source drawings are read-only. Complete results are JSONL artifacts; HTTP responses carry bounded previews and manifests only.",
        "C++ DXF v3, STEP-SPF index, topology, protocol, and stream modules are independently linked; parser-contract versions invalidate stale extraction caches.",
        "LibreDWG is GPL-3.0-or-later and remains an optional external process boundary requiring deployment compliance review.",
        "Drawing extraction runs with bounded parallelism; tune with CAD_SYNC_CONCURRENCY (1-16, default 4)."
      ]
    },
    tags: ["cad", "dwg", "dxf", "ifc", "step", "stl", "obj", "ply", "gltf", "glb", "mesh", "point-cloud", "3d-scene", "takeoff", "engineering-cost", "open-source"],
    configSchema: {
      version: "1",
      fields: [
        { name: "sourceRoot", type: "string", required: true, label: "Approved CAD source root" },
        { name: "artifactRoot", type: "string", required: true, label: "CAD artifact output root" },
        { name: "pythonPath", type: "string", required: true, label: "Python runtime path" },
        { name: "dwgreadPath", type: "string", required: false, label: "GNU LibreDWG dwgread path" }
      ]
    },
    governance: {
      dataClassification: ["engineering", "cad", "construction-cost"],
      networkPolicy: "The read-only parser runs on an approved workstation or LAN service. Source and artifact paths are constrained to configured roots.",
      writebackPolicy: "No CAD writeback is exposed. Derived annotations must be introduced later as new governed artifacts and must never overwrite source drawings.",
      auditEvents: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync"
      ]
    }
  };
}

export function cadTakeoffServiceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): CadTakeoffConnectorServiceConfig {
  const sourceRoot = firstEnv(env, "CAD_CONNECTOR_SOURCE_ROOT", "PLATFORM_CAD_CONNECTOR_SOURCE_ROOT");
  const artifactRoot = firstEnv(env, "CAD_CONNECTOR_ARTIFACT_ROOT", "PLATFORM_CAD_CONNECTOR_ARTIFACT_ROOT")
    ?? resolve(tmpdir(), "foundry-platform", "cad-artifacts");
  return {
    sourceRoot,
    artifactRoot: resolve(artifactRoot),
    bridgePath: resolveBridgePath(firstEnv(env, "CAD_CONNECTOR_BRIDGE_PATH", "PLATFORM_CAD_CONNECTOR_BRIDGE_PATH")),
    pythonPath: firstEnv(env, "CAD_CONNECTOR_PYTHON_PATH", "PLATFORM_CAD_CONNECTOR_PYTHON_PATH") ?? "python",
    pythonArgs: commaSeparated(firstEnv(env, "CAD_CONNECTOR_PYTHON_ARGS", "PLATFORM_CAD_CONNECTOR_PYTHON_ARGS")),
    dwgreadPath: firstEnv(env, "CAD_CONNECTOR_DWGREAD_PATH", "PLATFORM_CAD_CONNECTOR_DWGREAD_PATH"),
    previewLimit: positiveInt(firstEnv(env, "CAD_CONNECTOR_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT, 1, 200),
    maxFiles: positiveInt(firstEnv(env, "CAD_CONNECTOR_MAX_FILES"), DEFAULT_MAX_FILES, 1, 100_000),
    maxSourceBytes: positiveInt(firstEnv(env, "CAD_CONNECTOR_MAX_SOURCE_BYTES"), DEFAULT_MAX_SOURCE_BYTES, 1, 4 * 1024 * 1024 * 1024),
    timeoutMs: positiveInt(firstEnv(env, "CAD_CONNECTOR_TIMEOUT_MS"), DEFAULT_TIMEOUT_MS, 1_000, 15 * 60_000),
    maxConcurrentBridges: positiveInt(
      firstEnv(env, "CAD_CONNECTOR_MAX_CONCURRENT_BRIDGES", "PLATFORM_CAD_CONNECTOR_MAX_CONCURRENT_BRIDGES"),
      DEFAULT_MAX_CONCURRENT_BRIDGES,
      1,
      16
    )
  };
}

export function createCadTakeoffConnectorServiceRuntime(
  config: CadTakeoffConnectorServiceConfig = cadTakeoffServiceConfigFromEnv(),
  options: CadTakeoffConnectorRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = cadTakeoffConnectorManifest();
  const bridge = options.bridge ?? createCadBridgeProcessDispatch({
    pythonPath: config.pythonPath,
    pythonArgs: config.pythonArgs,
    bridgePath: config.bridgePath,
    timeoutMs: config.timeoutMs,
    maxConcurrentProcesses: config.maxConcurrentBridges ?? DEFAULT_MAX_CONCURRENT_BRIDGES
  });
  const agentInspectPreview = createAgentInspectPreviewBundle(config, bridge);
  return {
    manifest,
    testConnection: async (request) => await testConnection(request, config, bridge),
    discoverSources: async (request) => await discoverSources(request, config),
    inspectSchema: async (request) => await inspectSchema(request, config, bridge),
    previewRecords: async (request) => await previewRecords(
      request,
      config,
      bridge,
      agentInspectPreview
    ),
    planSync: async (request) => await planSync(request, config),
    runSyncStream: async (request) => await runSyncStream(request, config, bridge)
  };
}

function createAgentInspectPreviewBundle(
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): (drawing: ParsedObjectRef) => Promise<CadBridgeResponse | undefined> {
  const cache = new Map<string, { expiresAt: number; promise: Promise<CadBridgeResponse> }>();
  return async (drawing) => {
    if (!AGENT_INSPECT_PREVIEW_TABLE_SET.has(drawing.table) || !config.sourceRoot) return undefined;
    const source = await stat(resolve(config.sourceRoot, drawing.relativePath));
    const key = `${drawing.relativePath}:${source.size}:${source.mtimeMs}`;
    const now = Date.now();
    for (const [cachedKey, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(cachedKey);
    }
    let entry = cache.get(key);
    if (!entry) {
      // Three independent analysis families run concurrently. Each family
      // opens the drawing once and shares its in-memory analyses; this avoids
      // seven process launches without serializing scene, semantic and
      // quantity work behind one another.
      const promise = Promise.all(AGENT_INSPECT_PREVIEW_GROUPS.map(async (tables) => {
        const result = await bridge(bridgeRequest(config, {
          operation: "preview_bundle",
          file: drawing.relativePath,
          tables: [...tables],
          tableLimits: Object.fromEntries(tables.map((table) => [table, 200]))
        }));
        if (!result.ok || !result.previews) {
          throw new Error(result.error?.message ?? "CAD Agent bundled preview failed.");
        }
        return result;
      })).then((results): CadBridgeResponse => {
        const current = cache.get(key);
        if (current) current.expiresAt = Date.now() + AGENT_INSPECT_BUNDLE_TTL_MS;
        return {
          ok: true,
          operation: "preview_bundle",
          drawingId: results.find((result) => result.drawingId)?.drawingId,
          sourceSha256: results.find((result) => result.sourceSha256)?.sourceSha256,
          diagnostics: results.flatMap((result) => result.diagnostics ?? []),
          previews: Object.assign({}, ...results.map((result) => result.previews))
        };
      }).catch((error) => {
        cache.delete(key);
        throw error;
      });
      // In-flight work never expires. The TTL starts only after the complete,
      // source-signature-bound evidence pack has been produced.
      entry = { expiresAt: Number.POSITIVE_INFINITY, promise };
      cache.set(key, entry);
      while (cache.size > AGENT_INSPECT_BUNDLE_MAX_ENTRIES) {
        const oldestKey = cache.keys().next().value as string | undefined;
        if (!oldestKey) break;
        cache.delete(oldestKey);
      }
    }
    return await entry.promise;
  };
}

async function testConnection(
  request: DataConnectionConnectorTestConnectionRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorTestConnectionResponse> {
  const base = responseBase(request);
  const configurationGaps = configGaps(config);
  if (configurationGaps.length) {
    const summary = configurationGaps[0] ?? "Open-source CAD connector configuration is incomplete.";
    return {
      ...base,
      ok: false,
      operation: "testConnection",
      status: "blocked",
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, "blocked", false, summary, configurationGaps),
      diagnostics: configurationGaps.map((message) => diagnostic("error", "cad.config.invalid", message))
    };
  }
  try {
    const probe = await bridge(bridgeRequest(config, { operation: "probe" }));
    const ok = probe.ok && probe.ezdxfReady === true;
    const dwgStatus = probe.dwgreadReady ? "DWG and DXF" : "DXF";
    const nativeScaleReady = probe.nativeGeometryReady === true;
    const status = ok ? (probe.dwgreadReady && nativeScaleReady ? "ready" : "partial") : "blocked";
    const summary = ok
      ? `CAD bridge is ready for ${dwgStatus}${nativeScaleReady ? ", IFC, STEP, STL, OBJ, PLY, glTF and GLB" : ""}; ezdxf ${probe.ezdxfVersion ?? "unknown"}; native C++ kernel ${nativeScaleReady ? "ready" : "not configured"}.`
      : probe.error?.message ?? "Open-source CAD bridge is unavailable.";
    const diagnosticMessages = [
      ...bridgeDiagnostics(probe).map((item) => item.message),
      ...(probe.dwgreadReady ? [] : ["GNU LibreDWG dwgread is not configured; DWG sources will be blocked."]),
      ...(nativeScaleReady ? [] : ["C++ CAD scale kernel is not configured; large topology and LibreDWG stream normalization use bounded Python fallbacks."])
    ];
    return {
      ...base,
      ok,
      operation: "testConnection",
      status,
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, status, true, summary, diagnosticMessages),
      diagnostics: [
        ...bridgeDiagnostics(probe),
        ...(probe.dwgreadReady ? [] : [diagnostic("warning", "cad.libredwg.unavailable", "GNU LibreDWG dwgread is not configured; DWG sources will be blocked.")]),
        ...(nativeScaleReady ? [] : [diagnostic("warning", "cad.native_scale.unavailable", "C++ CAD scale kernel is not configured; large workloads are not production-scale ready.")])
      ]
    };
  } catch (error) {
    const summary = errorMessage(error);
    return {
      ...base,
      ok: false,
      operation: "testConnection",
      status: "blocked",
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, "blocked", true, summary, [summary]),
      diagnostics: [diagnostic("error", "cad.bridge.unavailable", summary)]
    };
  }
}

function cadHealthEvidence(
  request: DataConnectionConnectorTestConnectionRequest,
  checkedAt: string,
  status: "ready" | "partial" | "blocked",
  configured: boolean,
  summary: string,
  diagnostics: string[]
): DataConnectionConnectorHealthEvidence {
  return {
    checkedAt,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    connectorSourceId: request.sourceId ?? CAD_TAKEOFF_SOURCE_ID,
    source: {
      status,
      configured,
      summary,
      diagnostics: [...diagnostics]
    },
    syncs: [{
      syncId: CAD_TAKEOFF_SYNC_ID,
      status,
      objectRefs: [],
      blockers: status === "blocked" ? [...diagnostics] : []
    }],
    agents: [{
      agentId: CAD_TAKEOFF_AGENT_ID,
      status,
      diagnostics: [...diagnostics]
    }]
  };
}

async function discoverSources(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  config: CadTakeoffConnectorServiceConfig
): Promise<DataConnectionConnectorDiscoverSourcesResponse> {
  const base = responseBase(request);
  const gaps = configGaps(config);
  if (gaps.length || !config.sourceRoot) {
    return {
      ...base,
      operation: "discoverSources",
      sources: [],
      diagnostics: gaps.map((message) => diagnostic("error", "cad.config.invalid", message))
    };
  }
  try {
    const { files, warnings } = await walkCadFiles(config);
    const query = request.query?.trim().toLowerCase();
    const limit = Math.max(1, Math.min(Math.floor(request.limit ?? 100), 500));
    const sources = files
      .filter((file) => !query || file.relativePath.toLowerCase().includes(query))
      .slice(0, limit)
      .map((file): DataConnectionConnectorObjectRef => ({
        objectRef: objectRefFor(file.relativePath),
        syncId: CAD_TAKEOFF_SYNC_ID,
        name: basename(file.relativePath),
        type: cadSourceType(file.extension),
        path: file.relativePath,
        description: `Read-only CAD drawing (${file.extension.slice(1).toUpperCase()}, ${file.bytes} bytes).`,
        childCount: CAD_TABLES.length,
        metadata: {
          relativePath: file.relativePath,
          extension: file.extension,
          bytes: String(file.bytes),
          modifiedAt: file.modifiedAt,
          parser: cadParser(file.extension)
        }
      }));
    return {
      ...base,
      ok: true,
      operation: "discoverSources",
      sources,
      diagnostics: [
        ...warnings.slice(0, 32).map((message) => diagnostic("warning", "cad.discovery.entry_failed", message)),
        ...(files.length > limit
          ? [diagnostic("info", "cad.discovery.bounded", `CAD discovery returned ${limit} of ${files.length} files.`)]
          : [])
      ]
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "discoverSources",
      sources: [],
      diagnostics: [diagnostic("error", "cad.discovery.failed", errorMessage(error))]
    };
  }
}

async function inspectSchema(
  request: DataConnectionConnectorInspectSchemaRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorInspectSchemaResponse> {
  const base = responseBase(request);
  try {
    const parsed = parseObjectRef(request.objectRef);
    await assertSourceAllowed(config, parsed.relativePath);
    const result = await bridge(bridgeRequest(config, {
      operation: "inspect",
      file: parsed.relativePath,
      table: parsed.table
    }));
    if (!result.ok) throw new Error(result.error?.message ?? "CAD schema inspection failed.");
    return {
      ...base,
      operation: "inspectSchema",
      schema: dataConnectionFields(result.schema),
      rowCount: result.rowCount,
      diagnostics: bridgeDiagnostics(result)
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "inspectSchema",
      schema: [],
      diagnostics: [diagnostic("error", "cad.schema.failed", errorMessage(error), request.objectRef)]
    };
  }
}

async function previewRecords(
  request: DataConnectionConnectorPreviewRecordsRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  agentInspectPreview?: (drawing: ParsedObjectRef) => Promise<CadBridgeResponse | undefined>
): Promise<DataConnectionConnectorPreviewRecordsResponse> {
  const base = responseBase(request);
  try {
    const parsed = parseObjectRef(request.objectRef);
    await assertSourceAllowed(config, parsed.relativePath);
    const limit = Math.max(1, Math.min(Math.floor(request.limit ?? config.previewLimit), 200));
    const bundle = request.fieldNames?.length ? undefined : await agentInspectPreview?.(parsed);
    const bundledPreview = bundle?.previews?.[parsed.table];
    const result = bundledPreview ?? await bridge(bridgeRequest(config, {
      operation: "preview",
      file: parsed.relativePath,
      table: parsed.table,
      fieldNames: request.fieldNames,
      limit
    }));
    if (!result.ok) throw new Error(result.error?.message ?? "CAD preview failed.");
    return {
      ...base,
      operation: "previewRecords",
      fields: dataConnectionFields(result.schema),
      rows: (result.rows ?? []).slice(0, limit),
      rowCount: result.rowCount ?? 0,
      masked: false,
      diagnostics: bridgeDiagnostics(result)
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "previewRecords",
      fields: [],
      rows: [],
      rowCount: 0,
      masked: false,
      diagnostics: [diagnostic("error", "cad.preview.failed", errorMessage(error), request.objectRef)]
    };
  }
}

async function planSync(
  request: DataConnectionConnectorPlanSyncRequest,
  config: CadTakeoffConnectorServiceConfig
): Promise<DataConnectionConnectorPlanSyncResponse> {
  const base = responseBase(request);
  const refs = request.objectRefs.filter((value) => value.trim()).map((value) => drawingObjectRef(value));
  const blockers = [
    ...configGaps(config),
    ...(!refs.length ? ["Select at least one CAD drawing before planning extraction."] : [])
  ];
  const advisories = await timeoutAdvisories(config, request.objectRefs.filter((value) => value.trim()));
  return {
    ...base,
    ok: blockers.length === 0,
    operation: "planSync",
    plans: refs.length ? [
      {
        syncId: CAD_TAKEOFF_SYNC_ID,
        sourceId: CAD_TAKEOFF_SOURCE_ID,
        name: "Open-source CAD extraction",
        mode: request.mode ?? "manual",
        transactionType: request.transactionType ?? "snapshot",
        target: config.artifactRoot,
        objectRefs: refs,
        blockers
      },
      {
        syncId: CAD_TAKEOFF_SUMMARY_SYNC_ID,
        sourceId: CAD_TAKEOFF_SOURCE_ID,
        name: "CAD takeoff summary",
        mode: request.mode ?? "manual",
        transactionType: request.transactionType ?? "snapshot",
        target: "Governed CAD takeoff summary dataset",
        objectRefs: refs,
        blockers
      }
    ] : [],
    diagnostics: [
      ...blockers.map((message) => diagnostic("warning", "cad.sync.blocked", message)),
      ...advisories
    ]
  };
}

// Conservative LibreDWG+ezdxf throughput budget: conversion and parsing of a
// large DWG is dominated by disk/CPU, not drawing complexity.
const TIMEOUT_PREDICTION_BASE_MS = 15_000;
const TIMEOUT_PREDICTION_BYTES_PER_SECOND = 256 * 1024;

export async function timeoutAdvisories(
  config: CadTakeoffConnectorServiceConfig,
  entries: string[]
): Promise<ReturnType<typeof diagnostic>[]> {
  const advisories: ReturnType<typeof diagnostic>[] = [];
  for (const entry of entries.slice(0, 32)) {
    if (!config.sourceRoot) continue;
    let relativePath = entry;
    try {
      // Callers pass either bare relative paths or full object refs.
      relativePath = parseObjectRef(entry).relativePath;
    } catch {
      // not an object ref; treat as a plain relative path
    }
    try {
      const info = await stat(resolve(config.sourceRoot, relativePath));
      const predictedMs = TIMEOUT_PREDICTION_BASE_MS + (info.size / TIMEOUT_PREDICTION_BYTES_PER_SECOND) * 1_000;
      if (predictedMs <= config.timeoutMs * 0.8) continue;
      advisories.push(diagnostic(
        "warning",
        "cad.timeout.predicted_exceeded",
        `Drawing ${relativePath} (${info.size} bytes) will likely exceed the configured CAD_CONNECTOR_TIMEOUT_MS ` +
        `(predicted ~${Math.ceil(predictedMs / 1000)}s vs ${Math.ceil(config.timeoutMs / 1000)}s). ` +
        "Large drawings structurally time out; raise the timeout before running this sync."
      ));
    } catch {
      // size unknown (unreadable/missing) — planSync blockers already cover it
    }
  }
  return advisories;
}

async function runSyncStream(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorRunSyncStreamResult> {
  const base = responseBase(request);
  const knownSyncIds = new Set([CAD_TAKEOFF_SYNC_ID, CAD_TAKEOFF_SUMMARY_SYNC_ID]);
  const selectedSyncIds = [...new Set(request.syncIds.filter((syncId) => knownSyncIds.has(syncId)))];
  const unknownSyncIds = request.syncIds.filter((syncId) => !knownSyncIds.has(syncId));
  const refs = (request.objectRefs ?? []).filter((value) => value.trim()).map((value) => drawingObjectRef(value));
  const diagnostics = unknownSyncIds.map((syncId) => diagnostic("warning", "cad.sync.unknown_sync_id", `Unknown CAD sync id was ignored: ${syncId}.`, syncId));
  if (!selectedSyncIds.length || !refs.length) {
    return {
      artifacts: [],
      response: {
        ...base,
        ok: false,
        operation: "runSync",
        runs: [],
        diagnostics: [
          ...diagnostics,
          diagnostic("error", "cad.sync.no_sources", "CAD sync requires the open-source extraction sync id and at least one drawing object ref.")
        ]
      }
    };
  }
  const runs: DataConnectionSyncRunRecord[] = [];
  const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
  for (const syncId of selectedSyncIds) {
    const projected = await mapWithConcurrency(refs, cadSyncConcurrency(), async (objectRef) => {
      try {
        const parsed = parseObjectRef(objectRef);
        await assertSourceAllowed(config, parsed.relativePath);
        return {
          ok: true as const,
          value: await runDrawingSync(request, config, bridge, objectRef, parsed.relativePath, syncId),
        };
      } catch (error) {
        return { ok: false as const, value: blockedCadRun(request, config, objectRef, syncId, error) };
      }
    });
    for (const item of projected) {
      if (item.ok) {
        runs.push(item.value.run);
        artifacts.push(...item.value.artifacts);
      } else {
        runs.push(item.value);
      }
    }
  }
  return {
    artifacts,
    response: {
      ...base,
      ok: runs.length > 0 && runs.every((run) => run.status === "completed"),
      operation: "runSync",
      runs,
      diagnostics
    }
  };
}

export function cadSyncConcurrency(): number {
  const parsed = Number.parseInt(process.env.CAD_SYNC_CONCURRENCY ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 16 ? parsed : 4;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runnerCount = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: runnerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

function blockedCadRun(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  objectRef: string,
  syncId: string,
  error: unknown
): DataConnectionSyncRunRecord {
  const now = new Date().toISOString();
  return {
    runId: `cad-blocked-${randomUUID()}`,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: syncId === CAD_TAKEOFF_SUMMARY_SYNC_ID ? "CAD takeoff summary" : "Open-source CAD extraction",
    sourceId: CAD_TAKEOFF_SOURCE_ID,
    sourceName: "Open-source CAD drawing folder",
    status: "blocked",
    mode: "manual",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [objectRef],
    target: config.artifactRoot,
    dryRun: request.dryRun ?? true,
    startedAt: now,
    finishedAt: now,
    detail: errorMessage(error),
    blockers: [errorMessage(error)],
    toolNames: ["cad.open_source.extract"]
  };
}

async function runDrawingSync(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  objectRef: string,
  relativePath: string,
  syncId: string
): Promise<{ run: DataConnectionSyncRunRecord; artifacts: DataConnectionConnectorRunSyncStreamArtifact[] }> {
  const startedAt = new Date().toISOString();
  const dryRun = request.dryRun ?? true;
  const summarySync = syncId === CAD_TAKEOFF_SUMMARY_SYNC_ID;
  const result = await bridge(bridgeRequest(config, dryRun ? {
    operation: "inspect",
    file: relativePath,
    table: summarySync ? "takeoff_summary" : "drawings"
  } : {
    operation: "extract",
    file: relativePath,
    tables: summarySync ? ["takeoff_summary"] : [...CAD_TABLES]
  }));
  if (!result.ok) throw new Error(result.error?.message ?? "CAD extraction failed.");
  const totalRows = result.artifacts?.reduce((total, artifact) => total + (artifact.rowCount ?? 0), 0)
    ?? result.rowCount
    ?? 0;
  const runId = `cad-${createHash("sha256").update(`${relativePath}:${startedAt}`).digest("hex").slice(0, 24)}`;
  const projected: {
    artifact: DataConnectionSyncArtifact;
    rows?: AsyncIterable<DataConnectionSyncArtifactStreamRow>;
  } = dryRun
    ? { artifact: dryRunArtifact(result, objectRef, startedAt) }
    : summarySync
      ? takeoffSummaryStreamArtifact(result, objectRef, startedAt, config)
      : { artifact: manifestArtifact(result, objectRef, startedAt) };
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: summarySync ? "CAD takeoff summary" : "Open-source CAD extraction",
    sourceId: CAD_TAKEOFF_SOURCE_ID,
    sourceName: "Open-source CAD drawing folder",
    status: "completed",
    mode: "manual",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [objectRef],
    sourceCursor: result.sourceSha256,
    checkpointBefore: request.checkpointBefore ?? request.sourceCursor,
    checkpointAfter: result.sourceSha256,
    target: config.artifactRoot,
    materializationTarget: {
      kind: "external_export",
      displayName: "Partitioned CAD JSONL artifacts",
      projectId: request.projectId,
      path: result.manifestPath ?? config.artifactRoot
    },
    materializationTargets: [
      {
        kind: "dataset",
        displayName: "CAD normalized tables",
        projectId: request.projectId,
        path: result.manifestPath ?? config.artifactRoot
      },
      {
        kind: "media_set",
        displayName: "CAD source and normalized drawing artifacts",
        projectId: request.projectId,
        path: result.normalizedArtifact?.path ?? relativePath
      }
    ],
    dryRun,
    rows: totalRows,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: dryRun
      ? `Validated ${relativePath} through the open-source CAD bridge.`
      : summarySync
        ? `Materialized the bounded CAD takeoff summary for ${relativePath}.`
        : `Extracted ${relativePath} into ${result.artifacts?.length ?? 0} reference-backed JSONL artifacts.`,
    blockers: [],
    toolNames: ["cad.ezdxf.parse", ...(extname(relativePath).toLowerCase() === ".dwg" ? ["cad.libredwg.convert"] : [])],
    artifacts: [projected.artifact]
  };
  return {
    run,
    artifacts: projected.rows
      ? [{ runId, artifactId: projected.artifact.artifactId, rows: projected.rows }]
      : []
  };
}

function isInsideGovernedRoot(root: string, candidate: string): boolean {
  // Python canonicalizes path casing via Path.resolve(); Node does not. On
  // Windows the containment check must be case-insensitive or a legitimate
  // artifact (e.g. C:\WINDOWS\TEMP vs C:\Windows\Temp) is rejected as escaped.
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(candidate);
  if (process.platform !== "win32") {
    return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${sep}`);
  }
  const rootKey = resolvedRoot.toLowerCase();
  const pathKey = resolvedPath.toLowerCase();
  return pathKey === rootKey || pathKey.startsWith(`${rootKey}${sep}`);
}

function takeoffSummaryStreamArtifact(
  result: CadBridgeResponse,
  objectRef: string,
  generatedAt: string,
  config: CadTakeoffConnectorServiceConfig
): { artifact: DataConnectionSyncArtifact; rows: AsyncIterable<DataConnectionSyncArtifactStreamRow> } {
  const summary = result.artifacts?.find((artifact) => artifact.table === "takeoff_summary");
  if (!summary?.schema || !summary.path) throw new Error("CAD bridge did not return a takeoff summary artifact.");
  const path = resolve(summary.path);
  if (!isInsideGovernedRoot(config.artifactRoot, path)) {
    throw new Error("CAD takeoff summary escaped the governed artifact root.");
  }
  const fieldNames = summary.schema.map((field) => field.name);
  const primaryKeyIndex = fieldNames.indexOf("summaryId");
  const artifact: DataConnectionSyncArtifact = {
    artifactId: summary.artifactId,
    kind: "snapshot_table",
    name: "CAD takeoff summary",
    entityRef: "CadTakeoffSummary",
    fields: dataConnectionFields(summary.schema),
    rowCount: summary.rowCount ?? 0,
    truncated: false,
    generatedAt,
    metadata: {
      syncId: CAD_TAKEOFF_SUMMARY_SYNC_ID,
      objectRef,
      identityMode: "configured_primary_key",
      primaryKeyPaths: "summaryId",
      sourceSha256: result.sourceSha256 ?? "unknown",
      artifactUri: summary.uri,
      artifactSha256: summary.sha256,
      manifestUri: result.manifestUri ?? "",
      manifestSha256: result.manifestSha256 ?? "",
      completeArtifactWritten: "true"
    }
  };
  return {
    artifact,
    rows: streamVerifiedCadJsonlRows({
      path,
      expectedBytes: summary.byteSize,
      expectedRows: summary.rowCount ?? 0,
      expectedSha256: summary.sha256,
      fieldNames,
      primaryKeyIndex
    })
  };
}

async function* streamVerifiedCadJsonlRows(options: {
  expectedBytes: number;
  expectedRows: number;
  expectedSha256: string;
  fieldNames: string[];
  path: string;
  primaryKeyIndex: number;
}): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  const file = await stat(options.path);
  if (!file.isFile() || file.size !== options.expectedBytes) {
    throw new Error("CAD takeoff summary byte count does not match its artifact manifest.");
  }
  const hash = createHash("sha256");
  let pending = Buffer.alloc(0);
  let rows = 0;
  for await (const value of createReadStream(options.path)) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    hash.update(chunk);
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    if (pending.length > MAX_STREAM_ROW_BYTES && !pending.includes(0x0a)) {
      throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    }
    let newline = pending.indexOf(0x0a);
    while (newline >= 0) {
      const line = pending.subarray(0, newline);
      pending = pending.subarray(newline + 1);
      if (line.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
      const projected = cadJsonlStreamRow(line, options.fieldNames, options.primaryKeyIndex);
      if (projected) {
        rows += 1;
        yield projected;
      }
      newline = pending.indexOf(0x0a);
    }
  }
  const tail = pending.subarray(0, pending.at(-1) === 0x0d ? -1 : undefined);
  if (tail.length) {
    if (tail.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    const projected = cadJsonlStreamRow(tail, options.fieldNames, options.primaryKeyIndex);
    if (projected) {
      rows += 1;
      yield projected;
    }
  }
  if (rows !== options.expectedRows) throw new Error("CAD takeoff summary row count does not match its artifact manifest.");
  if (hash.digest("hex") !== options.expectedSha256) throw new Error("CAD takeoff summary digest does not match its artifact manifest.");
}

function cadJsonlStreamRow(
  line: Buffer,
  fieldNames: string[],
  primaryKeyIndex: number
): DataConnectionSyncArtifactStreamRow | undefined {
  const text = line.toString("utf8").replace(/\r$/u, "").trim();
  if (!text) return undefined;
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CAD takeoff summary contains a non-object JSONL row.");
  }
  const record = parsed as Record<string, unknown>;
  const row = fieldNames.map((name) => connectorCell(record[name]));
  return {
    row,
    ...(primaryKeyIndex >= 0 ? { rowKey: row[primaryKeyIndex] ?? "" } : {})
  };
}

function connectorCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value);
}

function dryRunArtifact(result: CadBridgeResponse, objectRef: string, generatedAt: string): DataConnectionSyncArtifact {
  const fields = dataConnectionFields(result.schema);
  return {
    artifactId: `cad:dry-run:${result.sourceSha256 ?? randomUUID()}`,
    kind: "profile_summary",
    name: "CAD extraction validation",
    entityRef: objectRef,
    fields,
    rowCount: result.rowCount ?? 0,
    truncated: true,
    generatedAt,
    metadata: {
      bridge: "python-ezdxf-libredwg",
      sourceSha256: result.sourceSha256 ?? "unknown",
      completeArtifactWritten: "false"
    }
  };
}

function manifestArtifact(result: CadBridgeResponse, objectRef: string, generatedAt: string): DataConnectionSyncArtifact {
  return {
    artifactId: `cad:manifest:${result.manifestSha256 ?? randomUUID()}`,
    kind: "manifest",
    name: "CAD reference-backed extraction manifest",
    entityRef: "CadExtractionArtifact",
    fields: [
      schemaField("artifactId", "CHAR"),
      schemaField("drawingObjectRef", "CHAR"),
      schemaField("drawingSourceSha256", "CHAR"),
      schemaField("table", "CHAR"),
      schemaField("uri", "CHAR"),
      schemaField("mediaType", "CHAR"),
      schemaField("rowCount", "DOUBLE"),
      schemaField("byteSize", "DOUBLE"),
      schemaField("sha256", "CHAR")
    ],
    rowCount: result.artifacts?.length ?? 0,
    truncated: false,
    generatedAt,
    metadata: {
      bridge: "python-ezdxf-libredwg",
      drawingObjectRef: objectRef,
      sourceSha256: result.sourceSha256 ?? "unknown",
      manifestUri: result.manifestUri ?? "",
      manifestPath: result.manifestPath ?? "",
      manifestSha256: result.manifestSha256 ?? "",
      externalArtifactCount: String(result.artifacts?.length ?? 0),
      completeArtifactWritten: "true",
      licenseBoundary: "ezdxf:MIT;libredwg:GPL-3.0-or-later:external-process"
    }
  };
}

function dataConnectionFields(fields: CadBridgeSchemaField[] | undefined): DataConnectionSchemaField[] {
  return (fields ?? []).map((field) => schemaField(field.name, field.type, field.origin, field.sourceField));
}

function schemaField(name: string, type: string, origin = "Open-source CAD bridge", sourceField = name): DataConnectionSchemaField {
  return { name, type, origin, linked: 0, sourceField };
}

function bridgeRequest(config: CadTakeoffConnectorServiceConfig, request: Omit<CadBridgeRequest, "sourceRoot" | "artifactRoot" | "dwgreadPath" | "timeoutSeconds">): CadBridgeRequest {
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  return {
    ...request,
    sourceRoot: config.sourceRoot,
    artifactRoot: config.artifactRoot,
    ...(config.dwgreadPath ? { dwgreadPath: config.dwgreadPath } : {}),
    // The python-side dwgread timeout must fire BEFORE the TS kill switch so
    // LibreDWG subprocesses terminate gracefully and clean their temp files
    // instead of being orphaned by a hard interpreter kill.
    timeoutSeconds: Math.max(5, Math.ceil(config.timeoutMs / 1_000) - 5)
  };
}

function bridgeDiagnostics(result: CadBridgeResponse): DataConnectionConnectorDiagnostic[] {
  return (result.diagnostics ?? []).map((message) => diagnostic(
    /recover|required|warning|unsupported/i.test(message) ? "warning" : "info",
    "cad.bridge.diagnostic",
    message
  ));
}

function responseBase(request: { connectorId: string; sourceTypeId: string }) {
  return {
    ok: true,
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId
  };
}

function configGaps(config: CadTakeoffConnectorServiceConfig): string[] {
  return [
    ...(!config.sourceRoot ? ["CAD_CONNECTOR_SOURCE_ROOT is required."] : []),
    ...(config.sourceRoot && !existsSync(config.sourceRoot) ? [`CAD source root does not exist: ${config.sourceRoot}`] : []),
    ...(!existsSync(config.bridgePath) ? [`CAD bridge script does not exist: ${config.bridgePath}`] : [])
  ];
}

interface DiscoveredCadFile {
  relativePath: string;
  extension: string;
  bytes: number;
  modifiedAt: string;
}

interface CadDiscoveryWalkResult {
  files: DiscoveredCadFile[];
  warnings: string[];
}

const MAX_DISCOVERY_DEPTH = 32;

function utf8Order(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

async function walkCadFiles(config: CadTakeoffConnectorServiceConfig): Promise<CadDiscoveryWalkResult> {
  const root = resolve(config.sourceRoot ?? ".");
  const files: DiscoveredCadFile[] = [];
  const warnings: string[] = [];
  const directories: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  while (directories.length && files.length < config.maxFiles) {
    const directory = directories.shift();
    if (!directory) break;
    let entries;
    try {
      entries = await readdir(directory.path, { withFileTypes: true });
    } catch (error) {
      // One unreadable subtree must not blind the whole discovery walk.
      warnings.push(`Directory unreadable, skipped: ${directory.path} (${errorMessage(error)})`);
      continue;
    }
    for (const entry of [...entries].sort((left, right) => utf8Order(left.name, right.name))) {
      const absolute = resolve(directory.path, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (directory.depth + 1 <= MAX_DISCOVERY_DEPTH) {
          directories.push({ path: absolute, depth: directory.depth + 1 });
        } else {
          warnings.push(`Discovery depth limit (${MAX_DISCOVERY_DEPTH}) reached, skipped: ${absolute}`);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = extname(entry.name).toLowerCase();
      if (!CAD_EXTENSIONS.has(extension)) continue;
      try {
        const info = await stat(absolute);
        if (info.size <= 0 || info.size > config.maxSourceBytes) continue;
        files.push({
          relativePath: relative(root, absolute).split(sep).join("/"),
          extension,
          bytes: info.size,
          modifiedAt: info.mtime.toISOString()
        });
      } catch (error) {
        warnings.push(`Drawing stat failed, skipped: ${absolute} (${errorMessage(error)})`);
      }
      if (files.length >= config.maxFiles) break;
    }
  }
  files.sort((left, right) => utf8Order(left.relativePath, right.relativePath));
  return { files, warnings };
}

async function discoverCadFiles(config: CadTakeoffConnectorServiceConfig): Promise<DiscoveredCadFile[]> {
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  return (await walkCadFiles(config)).files;
}

async function assertSourceAllowed(config: CadTakeoffConnectorServiceConfig, relativePath: string): Promise<void> {
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  const root = resolve(config.sourceRoot);
  const absolute = resolve(root, relativePath);
  if (!isInsideGovernedRoot(root, absolute)) throw new Error("CAD object ref escapes the configured source root.");
  const extension = extname(absolute).toLowerCase();
  if (!CAD_EXTENSIONS.has(extension)) throw new Error(`Unsupported CAD extension: ${extension || "none"}.`);
  const info = await stat(absolute);
  if (!info.isFile() || info.size <= 0) throw new Error("CAD object ref does not resolve to a readable file.");
  if (info.size > config.maxSourceBytes) throw new Error(`CAD source exceeds ${config.maxSourceBytes} bytes.`);
}

export function objectRefFor(relativePath: string, table: CadTableName = "drawings"): string {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  const token = Buffer.from(normalized, "utf8").toString("base64url");
  return `drawing:${token}:table:${table}`;
}

export function parseObjectRef(objectRef: string): ParsedObjectRef {
  const match = /^drawing:([A-Za-z0-9_-]+)(?::table:([a-z_]+))?$/.exec(objectRef.trim());
  if (!match?.[1]) throw new Error(`Invalid CAD drawing object ref: ${objectRef}`);
  const relativePath = Buffer.from(match[1], "base64url").toString("utf8");
  const tableValue = match[2] ?? "drawings";
  if (!CAD_TABLES.includes(tableValue as CadTableName)) throw new Error(`Unsupported CAD table in object ref: ${tableValue}`);
  if (!relativePath || relativePath.includes("\0")) throw new Error("CAD object ref contains an invalid path.");
  return { relativePath, table: tableValue as CadTableName };
}

function drawingObjectRef(value: string): string {
  const parsed = parseObjectRef(value);
  return objectRefFor(parsed.relativePath, "drawings");
}

function diagnostic(
  severity: DataConnectionConnectorDiagnostic["severity"],
  code: string,
  message: string,
  target?: string
): DataConnectionConnectorDiagnostic {
  return { severity, code, message, ...(target ? { target } : {}) };
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function commaSeparated(value: string | undefined): string[] {
  return value?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
}

function positiveInt(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function resolveBridgePath(configured: string | undefined): string {
  if (configured) return resolve(configured);
  const fromCwd = resolve(process.cwd(), "apps", "connectors", "python", "cad_bridge", "bridge.py");
  if (existsSync(fromCwd)) return fromCwd;
  return fileURLToPath(new URL("../../../python/cad_bridge/bridge.py", import.meta.url));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "CAD connector operation failed.";
}

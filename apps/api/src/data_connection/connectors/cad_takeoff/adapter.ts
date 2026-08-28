import type { DataConnectionConnectorManifest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";
import { cadTakeoffConnectorCatalog } from "./catalog.js";
import {
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  cadTakeoffConnectorConfig
} from "./config.js";

export function createCadTakeoffConnectorAdapter(): DataConnectionConnectorAdapter {
  const config = cadTakeoffConnectorConfig();
  const manifest = cadTakeoffConnectorManifest();
  const dispatch = config.serviceEndpoint?.trim()
    ? createConnectorServiceHttpDispatch({
        endpoint: config.serviceEndpoint,
        expectedManifest: manifest,
        maxResponseBytes: 8 * 1024 * 1024,
        timeoutMs: config.httpTimeoutMs,
        maxTimeoutMs: 15 * 60_000,
        headers: config.serviceToken?.trim()
          ? { authorization: `Bearer ${config.serviceToken.trim()}` }
          : undefined
      })
    : async () => {
        throw new Error("Open-source CAD connector service is required");
      };
  return createConnectorServiceClientAdapter({
    manifest,
    dispatch,
    catalog: () => cadTakeoffConnectorCatalog(new Date().toISOString(), config)
  });
}

export function cadTakeoffConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: CAD_TAKEOFF_CONNECTOR_ID,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    name: "Open-source CAD drawings",
    vendor: "Foundry Platform / ezdxf / GNU LibreDWG",
    family: "CAD / Engineering Cost",
    protocol: "Local filesystem + isolated Python/LibreDWG bridge",
    status: "experimental",
    authMode: "local_runtime",
    tags: ["cad", "dwg", "dxf", "takeoff", "engineering-cost", "open-source"],
    networkPolicy: "Runtime executes on an approved workstation or LAN service and restricts file access to configured roots.",
    writebackPolicy: "Read-only. Source drawings cannot be overwritten through this connector.",
    operations: sourceOperationsWithSyncExecution(),
    capabilities: [
      ...sourceCapabilitiesWithSyncExecution(),
      "media_sync",
      "source_exploration",
      "virtual_media",
      "open_source_cad_parse",
      "native_dxf_header_evidence_v2",
      "native_dxf_entity_index",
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
      "governed_door_window_opening_extraction",
      "opening_type_schedule_aggregation",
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
    runtime: {
      placement: "connector_service",
      adapterId: CAD_TAKEOFF_CONNECTOR_ID,
      serviceName: "cad-takeoff-connector-service",
      artifactTransport: "platform_blob_ndjson_v1",
      worker: { type: "local_runtime", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "API stays thin and dispatches only generic Data Connection operations.",
        "DXF parsing and the optional GPL LibreDWG process remain inside the isolated connector service boundary.",
        "The C++ DXF v2 parser, entity index, topology, protocol, and stream modules are version-bound to extraction caches.",
        "CAD row artifacts cross the service boundary only through the backpressured NDJSON-to-Blob transport."
      ]
    }
  });
}

import type { DataConnectionConnectorManifest, DataConnectionConnectorRequest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import {readCadEngineIdentityForConnection} from "../../../platform/cad/transport/platform_cad_engine_identity.js";
import { connectorServiceUrl,createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";
import { cadTakeoffConnectorCatalog } from "./catalog.js";
import {
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SOURCE_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  cadTakeoffConnectorConfig
} from "./config.js";

const CAD_TAKEOFF_INTERNAL_SERVICE_ORIGIN = "http://cad-takeoff-connector:62239";

export interface CadTakeoffConfiguredRuntime {
  sourceId: string;
  configuration: Record<string, string>;
}

export function createCadTakeoffConnectorAdapter(options: {
  runtime?: CadTakeoffConfiguredRuntime;
  endpoint?: string;
  fetchImpl?: typeof fetch;
} = {}): DataConnectionConnectorAdapter {
  const config = cadTakeoffConnectorConfig();
  const manifest = cadTakeoffConnectorManifest();
  const endpoint = options.endpoint ?? options.runtime?.configuration.endpoint ?? config.serviceEndpoint;
  const headers:Record<string,string>=config.serviceToken?.trim()?{authorization:`Bearer ${config.serviceToken.trim()}`}:{ };
  const serviceDispatch = endpoint?.trim()
    ? createConnectorServiceHttpDispatch({
        endpoint,
        expectedManifest: manifest,
        // Full native semantic profiles can exceed the old single-preview cap.
        // The guarded scene route separately enforces its 512 KiB chunk bound.
        maxResponseBytes: 32 * 1024 * 1024,
        timeoutMs: config.httpTimeoutMs,
        maxTimeoutMs: 15 * 60_000,
        trustedPlaintextOrigins: [CAD_TAKEOFF_INTERNAL_SERVICE_ORIGIN],
        fetchImpl: options.fetchImpl,
        headers
      })
    : async (_request: DataConnectionConnectorRequest) => {
        throw new Error("Open-source CAD connector service is required");
      };
  const adapter = createConnectorServiceClientAdapter({
    manifest,
    dispatch: async(request, executionOptions) => {
      executionOptions?.signal?.throwIfAborted();
      if(endpoint?.trim()){
        connectorServiceUrl(endpoint,"/health",[CAD_TAKEOFF_INTERNAL_SERVICE_ORIGIN]);
        await readCadEngineIdentityForConnection({endpoint:endpoint.trim(),headers},executionOptions?.signal,options.fetchImpl);
        executionOptions?.signal?.throwIfAborted();
      }
      return serviceDispatch(options.runtime ? {
      ...request,
      sourceId: options.runtime.sourceId,
      config: { ...request.config, cadTakeoffRuntime: options.runtime.configuration }
    } : request, executionOptions);
    },
    catalog: () => cadTakeoffConnectorCatalog(new Date().toISOString(), config)
  });
  return { ...adapter, sourceIds: [options.runtime?.sourceId ?? CAD_TAKEOFF_SOURCE_ID] };
}

export function cadTakeoffConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: CAD_TAKEOFF_CONNECTOR_ID,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    name: "Open-source CAD drawings",
    vendor: "Foundry Platform / native C++ / GNU LibreDWG",
    family: "CAD / Engineering Cost",
    protocol: "Local filesystem + native C++ runtime + external LibreDWG",
    version: "0.216.0",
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
      "native_dxf_header_evidence_v3",
      "native_dxf_entity_index",
      "native_cpp_complete_entity_inventory_v1",
      "native_cpp_geometric_tolerance_source_v1",
      "native_cpp_geometric_tolerance_style_evidence_v1",
      "native_cpp_dwg_symbol_style_recovery_v1",
      "native_cpp_mtext_orientation_evidence_v1",
      "native_cpp_reachable_scene_integrity_v1",
      "native_cpp_proxy_metadata_scene_integrity_v1",
      "native_cpp_bounded_spline_display_v1",
      "native_cpp_strict_spline_source_v1",
      "native_cpp_layouts_runtime",
      "native_cpp_viewports_runtime",
      "native_cpp_layout_viewport_evidence_v1",
      "native_cpp_proxy_entity_data_evidence_v1",
      "native_cpp_proxy_entity_data_evidence_v2",
      "native_cpp_proxy_entity_data_evidence_v3",
      "native_cpp_proxy_entity_data_evidence_v4",
      "native_cpp_proxy_entity_data_evidence_v5",
      "native_cpp_proxy_entity_data_literals_v1",
      "native_cpp_proxy_entity_data_literals_v2",
      "native_cpp_proxy_entity_data_literals_v3",
      "native_cpp_proxy_entity_data_facts_v5",
      "native_cpp_proxy_entity_data_segments_v3",
      "native_cpp_proxy_entity_properties_v1",
      "native_cpp_proxy_entity_properties_v2",
      "native_cpp_proxy_entity_properties_v3",
      "native_cpp_proxy_scene_accounting_v1",
      "native_cpp_shared_dxf_preview_context_v1",
      "native_cpp_proxy_document_identity_groups_v1",
      "native_cpp_proxy_serialization_sections_v3",
      "native_cpp_proxy_serialization_templates_v2",
      "native_cpp_proxy_object_references_v1",
      "native_cpp_proxy_geometry_entity_projection_v1",
      "native_cpp_proxy_payload_chunks_v1",
      "native_cpp_proxy_class_inventory_v1",
      "native_cpp_proxy_class_inventory_v2",
      "native_cpp_dwg_class_catalog_v1",
      "native_cpp_dwg_source_block_recovery_v1",
      "native_cpp_dwg_source_block_recovery_v2",
      "native_cpp_dwg_source_text_recovery_v1",
      "native_cpp_dwg_source_dimension_recovery_v1",
      "native_cpp_dwg_source_leader_recovery_v1",
      "native_cpp_dwg_source_ellipse_recovery_v1",
      "native_cpp_dwg_source_spline_recovery_v1",
      "native_cpp_dwg_source_point_recovery_v1",
      "native_cpp_dwg_source_solid_recovery_v1",
      "native_cpp_dwg_source_legacy_compound_recovery_v1",
      "native_cpp_dwg_source_mesh_recovery_v1",
      "native_cpp_dwg_source_wipeout_recovery_v1",
      "native_cpp_dwg_source_3dface_recovery_v1",
      "native_cpp_dwg_source_trace_recovery_v1",
      "native_cpp_dwg_source_mline_recovery_v1",
      "native_cpp_dwg_source_multileader_recovery_v1",
      "native_cpp_dwg_source_radial_dimension_recovery_v1",
      "native_cpp_dwg_source_angular_dimension_recovery_v1",
      "native_cpp_dwg_source_ordinary_angular_dimension_v1",
      "native_cpp_dwg_source_ordinary_linear_aligned_dimension_v1",
      "native_cpp_dwg_source_ordinary_radial_dimension_v1",
      "native_cpp_dwg_source_ordinary_leader_v1",
      "native_cpp_dwg_source_ordinary_point_v1",
      "native_cpp_dwg_source_ordinary_mline_multileader_v1",
      "native_cpp_dwg_source_ordinary_3dface_v1",
      "native_cpp_dwg_source_ordinary_solid_v1",
      "native_cpp_dwg_source_ordinary_trace_v1",
      "native_cpp_dwg_source_ordinary_wipeout_v1",
      "native_cpp_dwg_source_ordinary_ellipse_spline_v1",
      "native_cpp_dwg_source_object_evidence_v1",
      "native_cpp_proxy_text_projection_v1",
      "native_cpp_dxf_iconv_codepage_v1",
      "native_shared_segment_spatial_index_v1",
      "native_cpp_modeler_missing_payload_records_v1",
      "native_modular_geometry_kernel",
      "parser_contract_bound_cache",
      "native_cpp_project_unit_confirmation_v1",
      "native_cpp_downstream_measurement_precision_v1",
      "native_cpp_dxf_preview_error_isolation_v1",
      "native_cpp_space_boundary_topology_v1",
      "native_cpp_scale_aware_space_assembly_v1",
      "native_cpp_source_entity_identities_v1",
      "native_cpp_source_bound_space_identity_v1",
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
      "native_cpp_spec_segment_candidates_runtime_v2",
      "native_cpp_spec_segments_runtime_v1",
      "native_cpp_scene_payload_chunks_runtime_v1",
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
        "Native C++ parsing and the optional external GPL LibreDWG process remain inside the isolated connector service boundary.",
        "The C++ DXF parser, entity index, topology, protocol, and stream modules are version-bound to extraction caches.",
        "CAD row artifacts cross the service boundary only through the backpressured NDJSON-to-Blob transport."
      ]
    }
  });
}

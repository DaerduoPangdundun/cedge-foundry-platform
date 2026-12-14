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
    version: "0.229.0",
    status: "experimental",
    authMode: "local_runtime",
    tags: ["cad", "dwg", "dxf", "takeoff", "engineering-cost", "open-source"],
    networkPolicy: "Runtime executes on an approved workstation or LAN service and restricts file access to configured roots.",
    writebackPolicy: "Read-only. Source drawings cannot be overwritten through this connector.",
    operations: sourceOperationsWithSyncExecution(),
    capabilities: [
      ...sourceCapabilitiesWithSyncExecution(),
      "native_cpp_source_frame_whole_geometry_scope_v1",
      "native_cpp_manifest_metadata_bound_publication_v2",
      "native_cpp_proxy_text_full_schema_v1",
      "native_cpp_optional_label_boundary_inventory_v1",
      "native_cpp_full_assembled_face_inventory_v1",
      "native_cpp_space_assembly_coverage_v1",
      "native_cpp_line_stable_squared_norm_v1",
      "native_cpp_hatch_source_precision_v1",
      "native_cpp_full_space_candidate_inventory_v1",
      "native_cpp_declared_unit_policy_v1",
      "native_cpp_fit_spline_bounded_length_v1",
      "native_cpp_radial_geometry_candidates_runtime_v1",
      "native_cpp_hatch_polyline_line_bounds_v1",
      "native_cpp_dimension_graphics_reference_v1",
      "native_cpp_mtext_placement_layout_v1",
      "native_cpp_ellipse_adaptive_length_v1",
      "native_cpp_two_vertex_polyline_closure_v1",
      "native_cpp_polyline_width_evidence_v1",
      "native_cpp_constant_width_conservative_bounds_v1",
      "native_cpp_dwg_dynamic_hatch_edge_recovery_v1",
      "native_cpp_dxf_hatch_spline_parameters_v1",
      "native_cpp_spec_segment_secondary_projection_v1",
      "native_cpp_dwg_conversion_runtime",
      "native_cpp_cold_dwg_extract_single_pass_v1",
      "native_cpp_annotation_regex_cache_v1",
      "native_cpp_modeler_brep_meshes_runtime",
      "native_cpp_dwg_surface_preview_catalog_v1",
      "native_cpp_dwg_surface_preview_scene_v1",
      "native_cpp_dwg_surface_preview_inline_scene_v1",
      "native_cpp_dwg_table_preview_v1",
      "native_cpp_dwg_source_preview_layer_style_v1",
      "native_cpp_dwg_source_ordinary_hatch_v1",
      "native_cpp_dxf_mline_centerline_v1",
      "native_cpp_dxf_mline_element_paths_v1",
      "dwg_canonical_trust_cache_v14",
      "native_acis_brep_mesh_v11",
      "native_acis_spherical_polar_cap_brep_mesh_v2",
      "native_acis_periodic_band_orientation_normalization_v1",
      "native_acis_toroidal_singular_cap_brep_mesh_v1",
      "native_ifc_object_semantics_v1",
      "native_ifc_spatial_hierarchy_v1",
      "native_ifc_property_quantity_material_graph_v1",
      "native_ifc_tessellated_geometry_v1",
      "native_ifc_local_placement_transform_v1",
      "native_ifc_mapped_item_instancing_v1",
      "native_ifc_cartesian_transform_operator_v1",
      "native_ifc_scene_projection_v1",
      "native_ifc_scene_chunk_paging_v1",
      "native_ifc_project_length_unit_v1",
      "native_ifc_conversion_based_length_unit_v1",
      "native_ifc_oriented_closed_mesh_volume_v1",
      "native_ifc_unit_normalized_mesh_volume_v1",
      "native_ifc_product_representation_coverage_v1",
      "native_ifc_product_geometry_aggregation_v1",
      "native_ifc_polygonal_face_set_v1",
      "native_ifc_indexed_polygonal_face_with_voids_v1",
      "native_cpp_ifc_tessellated_geometry_runtime",
      "native_cpp_ifc_scene_protocol_runtime",
      "native_cpp_ifc_unit_resolution_runtime",
      "native_cpp_ifc_mesh_volume_runtime",
      "native_cpp_ifc_product_representation_coverage_runtime",
      "native_cpp_ifc_product_geometry_runtime",
      "native_cpp_ifc_polygonal_face_set_runtime",
      "native_cpp_step_ifc_table_runtime",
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
      "door_window_opening_schedule",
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

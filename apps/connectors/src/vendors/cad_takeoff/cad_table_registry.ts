export const CAD_TABLES = [
  "drawings", "layouts", "viewports", "layers", "blocks", "entities",
  "native_entity_index", "source_object_evidence", "source_hatch_failures", "proxy_entities",
  "proxy_payload_chunks", "proxy_class_inventory", "proxy_entity_data_facts",
  "proxy_entity_data_segments", "proxy_entity_properties",
  "proxy_document_identity_groups", "proxy_serialization_sections",
  "proxy_serialization_templates",
  "proxy_object_references",
  "modeler_geometry", "modeler_records", "modeler_wireframes", "modeler_brep_faces",
  "modeler_brep_meshes",
  "exchange_entities", "exchange_entity_references", "ifc_objects", "ifc_relationships",
  "ifc_property_sets", "ifc_property_values", "ifc_materials", "ifc_geometry_meshes",
  "ifc_product_geometry",
  "mesh_vertices", "mesh_facets", "texts", "dimensions", "geometric_tolerances", "symbol_styles", "inserts", "xrefs", "spaces",
  "title_blocks", "source_frames", "annotation_specs", "leader_associations", "walls", "spec_takeoff",
  "spec_networks", "raster_references", "raster_texts", "grid_axes", "material_regions",
  "spec_segment_candidates", "spec_segments",
  "text_grids", "dimension_audit", "openings", "opening_types", "radial_geometry_candidates", "scene_manifest",
  "scene_chunks", "scene_payload_chunks", "semantic_profile", "spatial_evidence", "topology_evidence",
  "symbol_candidates", "quantity_coverage", "quantity_primitives", "takeoff_summary"
] as const;
export type CadTableName = typeof CAD_TABLES[number];

from __future__ import annotations

import unittest

from cad.schema.cad_schema import SCHEMAS, TABLE_NAMES, assemble_schemas
from cad.schema.cad_schema_field import field


EXPECTED_FIELD_COUNTS = {
    "drawings": 77,
    "layers": 12,
    "blocks": 9,
    "entities": 21,
    "native_entity_index": 12,
    "proxy_entities": 28,
    "exchange_entities": 11,
    "exchange_entity_references": 7,
    "mesh_vertices": 24,
    "mesh_facets": 39,
    "texts": 16,
    "dimensions": 9,
    "inserts": 16,
    "xrefs": 6,
    "spaces": 17,
    "title_blocks": 16,
    "annotation_specs": 13,
    "leader_associations": 20,
    "walls": 17,
    "spec_takeoff": 14,
    "raster_references": 16,
    "raster_texts": 14,
    "grid_axes": 15,
    "material_regions": 11,
    "text_grids": 15,
    "dimension_audit": 14,
    "openings": 19,
    "opening_types": 12,
    "scene_manifest": 37,
    "scene_chunks": 22,
    "semantic_profile": 70,
    "spatial_evidence": 20,
    "topology_evidence": 49,
    "symbol_candidates": 21,
    "quantity_coverage": 47,
    "quantity_primitives": 20,
    "takeoff_summary": 20,
}


class CadSchemaRegistryTest(unittest.TestCase):
    def test_registry_order_and_field_counts_are_stable(self) -> None:
        self.assertEqual(list(SCHEMAS), list(TABLE_NAMES))
        self.assertEqual(
            {table_name: len(SCHEMAS[table_name]) for table_name in TABLE_NAMES},
            EXPECTED_FIELD_COUNTS,
        )

    def test_registry_rejects_duplicate_tables(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "Duplicate CAD schema tables"):
            assemble_schemas((SCHEMAS, {"drawings": [field("id", "CHAR")]}))

    def test_registry_rejects_missing_tables(self) -> None:
        incomplete = {name: fields for name, fields in SCHEMAS.items() if name != "walls"}
        with self.assertRaisesRegex(RuntimeError, "missing=.*walls"):
            assemble_schemas((incomplete,))

    def test_registry_rejects_duplicate_fields(self) -> None:
        invalid = dict(SCHEMAS)
        invalid["walls"] = [field("wallId", "CHAR"), field("wallId", "CHAR")]
        with self.assertRaisesRegex(RuntimeError, "duplicates=.*wallId"):
            assemble_schemas((invalid,))

    def test_registry_rejects_unknown_field_types(self) -> None:
        invalid = dict(SCHEMAS)
        invalid["walls"] = [field("wallId", "INTEGER")]
        with self.assertRaisesRegex(RuntimeError, "Invalid CAD schema types"):
            assemble_schemas((invalid,))


if __name__ == "__main__":
    unittest.main()

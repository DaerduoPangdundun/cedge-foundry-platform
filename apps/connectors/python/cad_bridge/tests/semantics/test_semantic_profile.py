from __future__ import annotations

import json
import unittest
from collections import defaultdict
from types import SimpleNamespace

from cad.schema.cad_schema import SCHEMAS
from cad.semantics.cad_semantic_inventory import build_semantic_inventory, semantic_inventory_coverage
from cad.semantics.cad_semantic_projection import semantic_profile_projection


def observation(
    entity_type: str,
    *,
    layer: str = "0",
    annotation: str = "",
    block_name: str = "",
) -> dict[str, str]:
    return {
        "entityType": entity_type,
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "annotation": annotation,
        "blockName": block_name,
    }


class SemanticInventoryTest(unittest.TestCase):
    def test_structural_records_are_scanned_but_excluded_from_drawable_inventory(self) -> None:
        inventory = build_semantic_inventory([
            observation("BLOCK"),
            observation("LINE", layer="PIPE"),
            observation("TEXT", layer="NOTE", annotation=" DN100 "),
            observation("INSERT", layer="DEVICE", block_name="VALVE"),
        ])
        self.assertEqual(inventory.records_scanned, 4)
        self.assertEqual(inventory.structural_record_count, 1)
        self.assertEqual(inventory.drawable_entity_count, 3)
        self.assertEqual(inventory.annotations["DN100"], 1)
        self.assertEqual(inventory.block_names["VALVE"], 1)
        self.assertEqual(inventory.text_entity_count, 1)
        self.assertEqual(inventory.insert_entity_count, 1)

    def test_layer_inventory_and_coverage_are_bounded_and_explicit(self) -> None:
        inventory = build_semantic_inventory([
            observation("LINE", layer=f"L{index:03d}")
            for index in range(55)
        ])
        coverage = semantic_inventory_coverage(
            inventory,
            {"coverage": {"scope": "spatial"}},
            {"coverage": {"scope": "topology"}},
        )
        self.assertEqual(len(inventory.layer_profiles), 50)
        self.assertEqual(coverage["layers"], {"total": 55, "returned": 50, "truncated": True})
        self.assertTrue(coverage["professionalClassificationApplied"])
        self.assertEqual(coverage["professionalClassificationScope"], "bilingual_layer_name_roles_only")
        self.assertEqual(coverage["classifiedLayerCount"], 0)
        self.assertEqual(coverage["unclassifiedLayerCount"], 55)

    def test_layer_profiles_include_bilingual_professional_roles(self) -> None:
        inventory = build_semantic_inventory([
            observation("LINE", layer="PIPE_给水"),
            observation("TEXT", layer="TEXT_消防", annotation="DN100"),
            observation("LINE", layer="MISC"),
        ])
        roles = {profile["layer"]: profile["role"] for profile in inventory.layer_profiles}
        self.assertEqual(roles["PIPE_给水"], "plumbing")
        self.assertEqual(roles["TEXT_消防"], "fire_protection")
        self.assertEqual(roles["MISC"], "unknown")

    def test_projection_keys_match_semantic_schema_exactly(self) -> None:
        inventory = build_semantic_inventory([observation("LINE", layer="PIPE")])
        relationship_summary = defaultdict(int, {
            "coverage": {},
            "relationshipTypeCounts": [],
            "annotationPatternCounts": [],
            "subjectEntityTypeCounts": [],
            "annotationRelationGroups": [],
        })
        topology_summary = defaultdict(int, {
            "coverage": {},
            "entityTypeCounts": [],
            "layerCounts": [],
            "largestComponents": [],
            "modelSpaceComponents": [],
        })
        row = semantic_profile_projection(
            SimpleNamespace(source_sha256="a" * 64, drawing_id="cad-drawing:test"),
            schema_version="schema-test",
            inventory=inventory,
            relationship_summary=relationship_summary,
            topology_summary=topology_summary,
            coverage={"scope": "test"},
        )
        self.assertEqual(list(row), [field["name"] for field in SCHEMAS["semantic_profile"]])
        self.assertEqual(len(row), 70)
        self.assertEqual(json.loads(row["coverageJson"]), {"scope": "test"})


if __name__ == "__main__":
    unittest.main()

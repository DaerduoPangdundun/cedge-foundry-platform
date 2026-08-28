from __future__ import annotations

import unittest

from cad.semantics.cad_layer_roles import (
    classify_layer_role,
    summarize_layer_role_entities,
    summarize_layer_roles,
)


class LayerRoleTest(unittest.TestCase):
    def test_professional_system_wins_over_presentation_prefix(self) -> None:
        self.assertEqual(classify_layer_role("TEXT_消防"), "fire_protection")
        self.assertEqual(classify_layer_role("DIM_喷淋"), "fire_protection")
        self.assertEqual(classify_layer_role("TEXT_给水"), "plumbing")
        self.assertEqual(classify_layer_role("DIM_雨水"), "plumbing")

    def test_common_compact_engineering_conventions_are_understood(self) -> None:
        expected = {
            "S_SLABUPBAR": "structure",
            "A-STAIR": "structure",
            "CURTWALL": "wall",
            "PIPE-通气": "plumbing",
            "M_SMOK-EQPM": "fire_protection",
            "EVTR": "equipment",
            "PUB_TITLE": "title_block",
            "文本": "text_annotation",
        }
        self.assertEqual({name: classify_layer_role(name) for name in expected}, expected)

    def test_summary_counts_distinct_layer_names_by_role(self) -> None:
        self.assertEqual(
            summarize_layer_roles(["TEXT_给水", "DIM_消防", "MISC"]),
            [
                {"role": "fire_protection", "layerCount": 1},
                {"role": "plumbing", "layerCount": 1},
                {"role": "unknown", "layerCount": 1},
            ],
        )
        self.assertEqual(
            summarize_layer_role_entities({"TEXT_给水": 12, "DIM_消防": 8, "MISC": 2}),
            [
                {"role": "plumbing", "entityCount": 12},
                {"role": "fire_protection", "entityCount": 8},
                {"role": "unknown", "entityCount": 2},
            ],
        )


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import json
import unittest

from cad.quantity.cad_layer_specs import LAYER_SPEC_METHOD_VERSION, layer_spec_groups, parse_layer_spec
from cad.quantity.cad_spec_quantities import SPEC_TAKEOFF_METHOD_VERSION, build_spec_takeoff_rows
from cad.quantity.cad_spec_quantity_index import quantity_measures_by_entity


class CadSpecQuantityTest(unittest.TestCase):
    def test_quantity_index_preserves_array_count_multiplicity(self) -> None:
        indexed = quantity_measures_by_entity([
            {
                "entityId": "equipment-array",
                "quantityKind": "count",
                "sourceValue": 6.0,
                "normalizedValue": 6.0,
                "normalizedUnit": "count",
            },
            {
                "entityId": "equipment-array",
                "quantityKind": "count",
                "sourceValue": 2.0,
                "normalizedValue": 2.0,
                "normalizedUnit": "count",
            },
        ])

        self.assertEqual(indexed["equipment-array"]["count"], 8.0)

    def test_quantity_index_rejects_nonfinite_and_nonpositive_values(self) -> None:
        indexed = quantity_measures_by_entity([
            {"entityId": "bad", "quantityKind": "count", "sourceValue": float("inf")},
            {"entityId": "bad", "quantityKind": "count", "sourceValue": -1},
        ])

        self.assertEqual(indexed, {})

    def test_spec_takeoff_uses_governed_count_value_not_quantity_row_count(self) -> None:
        rows = build_spec_takeoff_rows(
            spec_rows=[{
                "sourceEntityId": "spec-one",
                "specKind": "diameter_nominal",
                "valuePrimary": 100.0,
                "valueSecondary": None,
                "unit": "mm",
            }],
            leader_rows=[{
                "annotationEntityId": "spec-one",
                "targetEntityId": "equipment-array",
            }],
            spatial_rows=[],
            quantity_rows=[{
                "entityId": "equipment-array",
                "quantityKind": "count",
                "sourceValue": 6.0,
                "normalizedValue": 6.0,
                "normalizedUnit": "count",
            }],
            source_sha256="a" * 64,
            drawing_id="drawing-one",
        )

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["itemCount"], 1)
        self.assertEqual(rows[0]["countSum"], 6.0)
        self.assertEqual(rows[0]["methodVersion"], SPEC_TAKEOFF_METHOD_VERSION)


class CadLayerSpecTest(unittest.TestCase):
    def test_parses_dn_de_and_diameter_symbols_from_layer_names(self) -> None:
        cases = {
            "AI_DN150": 150.0,
            "AI_DN150支管": 150.0,
            "PL-De110": 110.0,
            "dn65": 65.0,
            "给排水-Φ100": 100.0,
            "φ200": 200.0,
        }
        for layer, expected in cases.items():
            spec = parse_layer_spec(layer)
            self.assertIsNotNone(spec, layer)
            self.assertEqual(spec["specKind"], "diameter_nominal", layer)
            self.assertEqual(spec["valuePrimary"], expected, layer)
            self.assertEqual(spec["unit"], "DN", layer)

    def test_rejects_layers_without_a_diameter_spec(self) -> None:
        for layer in ("0", "AI_WALL", "TEXT-25", "Defpoints", ""):
            self.assertIsNone(parse_layer_spec(layer), layer)

    def test_layer_rollup_produces_length_takeoff_without_text_labels(self) -> None:
        quantity_rows = [
            {"entityId": "p1", "layer": "AI_DN150", "quantityKind": "length",
             "sourceValue": 5000.0, "normalizedValue": 5.0, "normalizedUnit": "m"},
            {"entityId": "p2", "layer": "AI_DN150支管", "quantityKind": "length",
             "sourceValue": 2500.0, "normalizedValue": 2.5, "normalizedUnit": "m"},
            {"entityId": "x1", "layer": "AI_WALL", "quantityKind": "length",
             "sourceValue": 900.0, "normalizedValue": 0.9, "normalizedUnit": "m"},
        ]
        rows = build_spec_takeoff_rows(
            spec_rows=[],
            leader_rows=[],
            spatial_rows=[],
            quantity_rows=quantity_rows,
            source_sha256="a" * 64,
            drawing_id="drawing-one",
            layer_spec_rollups=True,
        )

        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["specKind"], "diameter_nominal")
        self.assertEqual(row["valuePrimary"], 150.0)
        self.assertEqual(row["itemCount"], 2)
        self.assertAlmostEqual(row["lengthSumRaw"], 7500.0, places=3)
        self.assertAlmostEqual(row["lengthSumNormalizedM"], 7.5, places=6)
        evidence = json.loads(row["evidenceJson"])
        self.assertEqual(evidence["source"], "layer_name")
        self.assertEqual(evidence["specMethodVersion"], LAYER_SPEC_METHOD_VERSION)
        self.assertIn("AI_DN150支管", evidence["layerCounts"])

    def test_text_derived_group_wins_over_layer_rollup_for_same_key(self) -> None:
        quantity_rows = [
            {"entityId": "labeled-pipe", "layer": "AI_DN100", "quantityKind": "length",
             "sourceValue": 4000.0, "normalizedValue": 4.0, "normalizedUnit": "m"},
            {"entityId": "other-dn100", "layer": "AI_DN100", "quantityKind": "length",
             "sourceValue": 8000.0, "normalizedValue": 8.0, "normalizedUnit": "m"},
        ]
        rows = build_spec_takeoff_rows(
            spec_rows=[{
                "sourceEntityId": "label-text",
                "specKind": "diameter_nominal",
                "valuePrimary": 100.0,
                "valueSecondary": None,
                "unit": "DN",
            }],
            leader_rows=[{"annotationEntityId": "label-text", "targetEntityId": "labeled-pipe"}],
            spatial_rows=[],
            quantity_rows=quantity_rows,
            source_sha256="a" * 64,
            drawing_id="drawing-one",
            layer_spec_rollups=True,
        )

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["itemCount"], 1)
        self.assertAlmostEqual(rows[0]["lengthSumRaw"], 4000.0, places=3)
        evidence = json.loads(rows[0]["evidenceJson"])
        self.assertNotEqual(evidence.get("source"), "layer_name")


if __name__ == "__main__":
    unittest.main()

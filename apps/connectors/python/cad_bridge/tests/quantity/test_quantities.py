from __future__ import annotations

import json
import math
import unittest

from cad.quantity.cad_quantities import quantity_analysis
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, TAKEOFF_SUMMARY_METHOD_VERSION
from cad.quantity.cad_takeoff_summary import takeoff_summary_rows


class CadQuantitiesTest(unittest.TestCase):
    def test_excludes_block_definition_templates_and_counts_placed_instances(self) -> None:
        entities = [
            self.row("block-line", "block", "VALVE", "0", "LINE", length=100.0),
            self.row("block-circle", "block", "VALVE", "0", "CIRCLE", length=2 * math.pi * 5, area=math.pi * 25),
            self.row("placed-line", "layout", "Model", "PIPE", "LINE", length=10.0),
            self.row("placed-insert", "layout", "Model", "DEVICE", "INSERT"),
            self.row("placed-circle", "layout", "Model", "MARKER", "CIRCLE", length=2 * math.pi, area=math.pi),
        ]
        resolution = {
            "scaleToMeters": 0.001,
            "unitSource": "insunits",
            "dimensionTextScaleRatio": None,
        }

        quantities, coverage = quantity_analysis(
            drawing_id="drawing-one",
            source_sha256="b" * 64,
            entity_rows=entities,
            resolution=resolution,
            unit_code=4,
        )

        self.assertEqual(len(quantities), 8)
        self.assertFalse(any(row["entityId"] in {"block-line", "block-circle"} for row in quantities))
        line = next(row for row in quantities if row["entityId"] == "placed-line")
        self.assertAlmostEqual(line["normalizedValue"], 0.01)
        self.assertEqual(line["geometrySource"], "placed_cad_entity_geometry")
        self.assertEqual(line["methodVersion"], QUANTITY_PRIMITIVE_METHOD_VERSION)
        insert_count = next(row for row in quantities if row["entityId"] == "placed-insert")
        self.assertEqual(insert_count["quantityKind"], "count")
        self.assertEqual(insert_count["normalizedValue"], 1.0)
        evidence = json.loads(insert_count["evidenceJson"])
        self.assertEqual(evidence["containerName"], "Model")
        self.assertEqual(evidence["methodVersion"], QUANTITY_PRIMITIVE_METHOD_VERSION)
        expanded = [row for row in quantities if row["quantityScope"] == "inserted_block_definition_geometry"]
        self.assertEqual(len(expanded), 3)
        self.assertTrue(all(row["sourceInstanceEntityId"] == "placed-insert" for row in expanded))
        self.assertTrue(all(row["containerName"] == "Model" for row in expanded))
        self.assertTrue(all(row["layer"] == "DEVICE" for row in expanded))
        self.assertTrue(all(row["definitionName"] == "VALVE" for row in expanded))
        self.assertEqual(coverage["matchedDefinitionInstanceCount"], 1)
        self.assertEqual(coverage["expandedDefinitionEntityCount"], 2)
        self.assertEqual(coverage["expandedQuantityPrimitiveCount"], 3)
        self.assertEqual(coverage["nestedInsertReferenceCount"], 0)
        self.assertFalse(coverage["blockDefinitionTemplatesDirectlyCounted"])
        self.assertFalse(coverage["primitiveBudgetExhausted"])
        self.assertTrue(coverage["quantityExpansionComplete"])
        self.assertEqual(coverage["quantityExpansionStatus"], "complete")
        self.assertEqual(json.loads(coverage["quantityIncompleteReasonsJson"]), [])

        summaries = list(takeoff_summary_rows(
            drawing_id="drawing-one",
            source_sha256="b" * 64,
            quantity_rows=quantities,
        ))
        self.assertEqual(sum(row["evidenceCount"] for row in summaries), 8)
        self.assertTrue(all(row["methodVersion"] == TAKEOFF_SUMMARY_METHOD_VERSION for row in summaries))
        self.assertTrue(any(row["quantityScope"] == "inserted_block_definition_geometry" for row in summaries))

    def test_nonuniform_array_transform_and_nested_insert_coverage(self) -> None:
        entities = [
            self.row(
                "definition-line", "block", "EQUIPMENT", "0", "LINE", length=math.sqrt(2),
                geometry={"start": [0, 0, 0], "end": [1, 1, 0]},
            ),
            self.row(
                "definition-circle", "block", "EQUIPMENT", "OUTLINE", "CIRCLE", length=2 * math.pi,
                area=math.pi, geometry={"center": [0, 0, 0], "radius": 1},
            ),
            self.row(
                "definition-arc", "block", "EQUIPMENT", "0", "ARC", length=math.pi / 2,
                geometry={"center": [0, 0, 0], "radius": 1, "startAngle": 0, "endAngle": 90},
            ),
            self.row(
                "definition-polyline", "block", "EQUIPMENT", "0", "LWPOLYLINE", length=math.pi,
                geometry={"points": [{"x": -1, "y": 0, "bulge": 1}, {"x": 1, "y": 0, "bulge": 0}]},
            ),
            self.row(
                "definition-spline", "block", "EQUIPMENT", "0", "SPLINE", length=5,
                geometry={},
            ),
            self.row(
                "definition-nested", "block", "EQUIPMENT", "0", "INSERT",
                geometry={"name": "INNER"},
            ),
            self.row(
                "placed-array", "layout", "Paper-A", "EQUIP", "INSERT",
                geometry={"name": "EQUIPMENT", "scale": [2, 1, 1], "rotation": 30, "rowCount": 2, "columnCount": 3},
            ),
        ]
        quantities, coverage = quantity_analysis(
            drawing_id="drawing-two",
            source_sha256="c" * 64,
            entity_rows=entities,
            resolution={"scaleToMeters": 1.0, "unitSource": "unitless", "dimensionTextScaleRatio": None},
            unit_code=0,
        )

        direct_count = next(row for row in quantities if row["entityId"] == "placed-array")
        self.assertEqual(direct_count["sourceValue"], 6.0)
        expanded = [row for row in quantities if row["quantityScope"] == "inserted_block_definition_geometry"]
        self.assertEqual(len(expanded), 5)
        by_type_kind = {(row["entityType"], row["quantityKind"]): row for row in expanded}
        self.assertAlmostEqual(by_type_kind[("LINE", "length")]["sourceValue"], 6 * math.sqrt(5), places=9)
        self.assertGreater(by_type_kind[("CIRCLE", "length")]["sourceValue"], 6 * 2 * math.pi)
        self.assertLess(by_type_kind[("CIRCLE", "length")]["sourceValue"], 6 * 4 * math.pi)
        self.assertAlmostEqual(by_type_kind[("CIRCLE", "area")]["sourceValue"], 12 * math.pi, places=9)
        self.assertGreater(by_type_kind[("ARC", "length")]["sourceValue"], 6 * math.pi / 2)
        self.assertGreater(by_type_kind[("LWPOLYLINE", "length")]["sourceValue"], 6 * math.pi)
        self.assertEqual(by_type_kind[("CIRCLE", "length")]["layer"], "OUTLINE")
        self.assertTrue(all(row["containerName"] == "Paper-A" for row in expanded))
        self.assertEqual(coverage["nonuniformScaleInstanceCount"], 1)
        self.assertEqual(coverage["anisotropicLengthPrimitiveCount"], 4)
        self.assertEqual(coverage["unsupportedAnisotropicLengthEntityCount"], 1)
        self.assertFalse(coverage["quantityExpansionComplete"])
        self.assertEqual(coverage["quantityExpansionStatus"], "partial")
        self.assertEqual(
            json.loads(coverage["quantityIncompleteReasonsJson"]),
            ["nested_definition_unmatched", "anisotropic_length_geometry_unsupported"],
        )
        self.assertEqual(coverage["arrayInsertInstanceCount"], 1)
        self.assertEqual(coverage["arrayItemMultiplicity"], 6)
        self.assertEqual(coverage["nestedInsertReferenceCount"], 1)
        self.assertEqual(coverage["nestedInsertUnmatchedReferenceCount"], 1)
        self.assertTrue(coverage["nestedInsertExpansionApplied"])
        nested_counts = [row for row in quantities if row["quantityScope"] == "nested_insert_instance"]
        self.assertEqual(len(nested_counts), 1)
        self.assertEqual(nested_counts[0]["definitionName"], "INNER")
        self.assertEqual(nested_counts[0]["sourceValue"], 6.0)

    @staticmethod
    def row(
        entity_id: str,
        container_type: str,
        container_name: str,
        layer: str,
        entity_type: str,
        *,
        length: float | None = None,
        area: float | None = None,
        geometry: dict[str, object] | None = None,
    ) -> dict[str, object]:
        geometry = {"type": entity_type, **(geometry or {})}
        if entity_type == "INSERT":
            geometry.setdefault("name", "VALVE")
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerType": container_type,
            "containerName": container_name,
            "layer": layer,
            "entityType": entity_type,
            "geometryJson": json.dumps(geometry),
            "length": length,
            "area": area,
        }


if __name__ == "__main__":
    unittest.main()

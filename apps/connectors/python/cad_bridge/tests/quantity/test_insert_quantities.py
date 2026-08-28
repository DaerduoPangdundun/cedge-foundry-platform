from __future__ import annotations

import json
import unittest
from unittest.mock import patch

from cad.quantity.cad_insert_quantities import expand_insert_quantities
from cad.quantity.cad_quantity_affine import compose_transforms, scale_rotation_transform, transform_vector


class InsertQuantitiesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.arguments = {
            "drawing_id": "drawing-one",
            "source_sha256": "d" * 64,
            "resolution": {
                "scaleToMeters": 1.0,
                "unitSource": "unitless",
                "dimensionTextScaleRatio": None,
            },
            "unit_code": 0,
        }

    def test_unknown_definition_is_reported_without_emitting_geometry(self) -> None:
        result = expand_insert_quantities(
            **self.arguments,
            placed_inserts=[self.insert("instance-one", "MISSING")],
            definitions={},
        )

        self.assertEqual(result.rows, [])
        self.assertEqual(result.matched_insert_count, 0)
        self.assertEqual(result.unmatched_insert_count, 1)
        self.assertFalse(result.primitive_budget_exhausted)

    def test_oversized_definition_is_skipped_as_a_complete_instance(self) -> None:
        with patch(
            "cad.quantity.cad_insert_quantity_contract.INSERT_EXPANSION_MAX_DEFINITION_ENTITIES_PER_INSTANCE",
            1,
        ):
            result = expand_insert_quantities(
                **self.arguments,
                placed_inserts=[self.insert("instance-one", "VALVE")],
                definitions={"VALVE": [self.member("line-one"), self.member("line-two")]},
            )

        self.assertEqual(result.rows, [])
        self.assertEqual(result.matched_insert_count, 1)
        self.assertEqual(result.truncated_definition_instances, 1)
        self.assertEqual(result.expanded_primitive_count, 0)

    def test_primitive_budget_stops_before_second_metric_of_same_member(self) -> None:
        member = self.member("circle-one")
        member.update({"entityType": "CIRCLE", "length": 10.0, "area": 20.0})
        with patch("cad.quantity.cad_insert_quantity_contract.INSERT_EXPANSION_MAX_PRIMITIVES", 1):
            result = expand_insert_quantities(
                **self.arguments,
                placed_inserts=[self.insert("instance-one", "VALVE")],
                definitions={"VALVE": [member]},
            )

        self.assertEqual(len(result.rows), 1)
        self.assertEqual(result.rows[0]["quantityKind"], "length")
        self.assertEqual(result.expanded_primitive_count, 1)
        self.assertEqual(result.expanded_length_count, 1)
        self.assertEqual(result.expanded_area_count, 0)
        self.assertEqual(result.expanded_definition_entity_count, 1)
        self.assertTrue(result.primitive_budget_exhausted)

    def test_nested_arrays_compose_affine_transform_and_layer_inheritance(self) -> None:
        nested = self.nested_insert(
            "nested-one",
            "INNER",
            scale=[1, 3, 1],
            rotation=45,
            rowCount=1,
            columnCount=3,
        )
        root = self.insert("instance-one", "OUTER")
        root["geometryJson"] = json.dumps({
            "type": "INSERT",
            "name": "OUTER",
            "scale": [2, 1, 1],
            "rotation": 30,
            "rowCount": 2,
            "columnCount": 1,
        })
        result = expand_insert_quantities(
            **self.arguments,
            placed_inserts=[root],
            definitions={"OUTER": [nested], "INNER": [self.member("inner-line")]},
        )

        nested_count = next(row for row in result.rows if row["quantityKind"] == "count")
        leaf_length = next(row for row in result.rows if row["quantityKind"] == "length")
        transform = compose_transforms(
            scale_rotation_transform(2, 1, 30),
            scale_rotation_transform(1, 3, 45),
        )
        vector = transform_vector(transform, 10, 0)
        expected_length = (vector[0] ** 2 + vector[1] ** 2) ** 0.5 * 6
        self.assertAlmostEqual(leaf_length["sourceValue"], expected_length, places=9)
        self.assertEqual(nested_count["sourceValue"], 6.0)
        self.assertEqual(nested_count["layer"], "DEVICE")
        self.assertEqual(leaf_length["layer"], "DEVICE")
        self.assertEqual(result.nested_insert_reference_count, 1)
        self.assertEqual(result.nested_insert_expanded_reference_count, 1)
        self.assertEqual(result.maximum_nested_insert_depth_reached, 1)
        self.assertEqual(result.nonuniform_insert_count, 2)
        self.assertEqual(result.array_insert_count, 2)
        self.assertEqual(result.array_item_multiplicity, 8)
        evidence = json.loads(leaf_length["evidenceJson"])
        self.assertEqual(evidence["definitionPaths"], [["OUTER", "INNER"]])
        self.assertEqual(evidence["minimumNestingDepth"], 1)
        self.assertEqual(evidence["maximumNestingDepth"], 1)

    def test_cycles_are_counted_once_and_do_not_recurse_forever(self) -> None:
        result = expand_insert_quantities(
            **self.arguments,
            placed_inserts=[self.insert("instance-one", "A")],
            definitions={
                "A": [self.nested_insert("a-to-b", "B")],
                "B": [self.nested_insert("b-to-a", "A")],
            },
        )
        self.assertEqual(len(result.rows), 2)
        self.assertEqual(result.nested_insert_reference_count, 2)
        self.assertEqual(result.nested_insert_expanded_reference_count, 1)
        self.assertEqual(result.nested_insert_cycle_count, 1)
        self.assertEqual(result.maximum_nested_insert_depth_reached, 2)

    def test_depth_and_reference_budgets_fail_closed(self) -> None:
        definitions = {
            "A": [self.nested_insert("a-to-b", "B")],
            "B": [self.nested_insert("b-to-c", "C")],
            "C": [self.member("leaf")],
        }
        with patch("cad.quantity.cad_insert_quantity_contract.INSERT_EXPANSION_MAX_NESTING_DEPTH", 0):
            depth_result = expand_insert_quantities(
                **self.arguments,
                placed_inserts=[self.insert("instance-one", "A")],
                definitions=definitions,
            )
        self.assertEqual(depth_result.nested_insert_depth_truncated_count, 1)
        self.assertEqual(depth_result.nested_insert_expanded_reference_count, 0)

        with patch("cad.quantity.cad_insert_quantity_contract.INSERT_EXPANSION_MAX_REFERENCES", 1):
            reference_result = expand_insert_quantities(
                **self.arguments,
                placed_inserts=[self.insert("instance-one", "A")],
                definitions=definitions,
            )
        self.assertTrue(reference_result.insert_reference_budget_exhausted)
        self.assertEqual(reference_result.nested_insert_reference_count, 1)

    @staticmethod
    def insert(entity_id: str, definition_name: str) -> dict[str, object]:
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerType": "layout",
            "containerName": "Model",
            "layer": "DEVICE",
            "entityType": "INSERT",
            "geometryJson": json.dumps({
                "type": "INSERT",
                "name": definition_name,
                "scale": [1, 1, 1],
            }),
        }

    @staticmethod
    def member(entity_id: str) -> dict[str, object]:
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerType": "block",
            "containerName": "VALVE",
            "layer": "0",
            "entityType": "LINE",
            "geometryJson": json.dumps({
                "type": "LINE",
                "start": [0, 0, 0],
                "end": [10, 0, 0],
            }),
            "length": 10.0,
            "area": None,
        }

    @staticmethod
    def nested_insert(
        entity_id: str,
        definition_name: str,
        **geometry: object,
    ) -> dict[str, object]:
        return {
            "entityId": entity_id,
            "handle": entity_id,
            "containerType": "block",
            "containerName": "OUTER",
            "layer": "0",
            "entityType": "INSERT",
            "geometryJson": json.dumps({
                "type": "INSERT",
                "name": definition_name,
                "scale": [1, 1, 1],
                **geometry,
            }),
            "length": None,
            "area": None,
        }


if __name__ == "__main__":
    unittest.main()

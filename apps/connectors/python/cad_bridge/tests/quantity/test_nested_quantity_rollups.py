from __future__ import annotations

import json
import unittest

from cad.quantity.cad_nested_quantity_rollups import NestedQuantityRollupAccumulator


def source_row(
    entity_id: str,
    source_value: float,
    normalized_value: float | None,
    path: list[str],
    depth: int,
) -> dict[str, object]:
    return {
        "entityId": entity_id,
        "sourceInstanceEntityId": "root-instance",
        "containerType": "layout",
        "containerName": "Model",
        "layer": "PIPE",
        "entityType": "LINE",
        "definitionName": "INNER",
        "quantityKind": "length",
        "calculation": "insert_definition_length",
        "normalizedUnit": "m" if normalized_value is not None else "",
        "sourceUnitCode": 4,
        "sourceValue": source_value,
        "normalizedValue": normalized_value,
        "evidenceJson": json.dumps({"definitionPath": path, "nestingDepth": depth}),
    }


class NestedQuantityRollupTest(unittest.TestCase):
    def test_preserves_raw_and_normalized_sums_with_bounded_evidence(self) -> None:
        accumulator = NestedQuantityRollupAccumulator()
        accumulator.absorb([
            source_row("one", 200.0, 0.2, ["OUTER", "INNER"], 1),
            source_row("two", 300.0, 0.3, ["OUTER", "MID", "INNER"], 2),
        ])
        rows = accumulator.rows("a" * 64, "drawing-one")
        self.assertEqual(len(rows), 1)
        self.assertEqual(accumulator.source_primitive_count, 2)
        self.assertAlmostEqual(rows[0]["sourceValue"], 500.0)
        self.assertAlmostEqual(rows[0]["normalizedValue"], 0.5)
        self.assertEqual(rows[0]["quantityScope"], "nested_insert_definition_rollup")
        evidence = json.loads(rows[0]["evidenceJson"])
        self.assertEqual(evidence["sourcePrimitiveCount"], 2)
        self.assertEqual(evidence["minimumNestingDepth"], 1)
        self.assertEqual(evidence["maximumNestingDepth"], 2)
        self.assertEqual(
            evidence["definitionPaths"],
            [["OUTER", "INNER"], ["OUTER", "MID", "INNER"]],
        )

    def test_mixed_unknown_normalization_fails_closed(self) -> None:
        accumulator = NestedQuantityRollupAccumulator()
        first = source_row("one", 200.0, 0.2, ["OUTER", "INNER"], 1)
        second = source_row("two", 300.0, None, ["OUTER", "INNER"], 1)
        second["normalizedUnit"] = "m"
        accumulator.absorb([first, second])
        row = accumulator.rows("a" * 64, "drawing-one")[0]
        self.assertIsNone(row["normalizedValue"])
        self.assertEqual(row["normalizedUnit"], "")


if __name__ == "__main__":
    unittest.main()

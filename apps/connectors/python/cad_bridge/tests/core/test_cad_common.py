from __future__ import annotations

import unittest

from cad.core.cad_common import (
    canonical_json,
    block_definition_family,
    degraded_evaluation_diagnostics,
    finite_number,
    normalize_string,
    note_degraded_evaluation,
    point_segment_projection,
    ranked_counts,
    reset_degraded_evaluations,
    row_geometry,
    sanitize_unicode,
    scalar,
)
from collections import Counter


class SurrogateSanitizerTest(unittest.TestCase):
    def test_normalize_string_replaces_lone_surrogates_and_counts(self) -> None:
        reset_degraded_evaluations()
        value = "泵房\ud83c\u4e00\u0010"
        normalized = normalize_string(value)
        self.assertEqual(normalized, "泵房\ufffd\u4e00\u0010")
        self.assertNotIn("\ud83c", normalized)

    def test_normalize_string_keeps_clean_text_unchanged(self) -> None:
        self.assertEqual(normalize_string("给水管道 DN65"), "给水管道 DN65")

    def test_sanitize_unicode_walks_containers(self) -> None:
        sanitized = sanitize_unicode({"图层": ["墙\udfff", {"text": "门\ud800"}], "count": 2})
        self.assertEqual(sanitized, {"图层": ["墙\ufffd", {"text": "门\ufffd"}], "count": 2})

    def test_canonical_json_is_sorted_and_compact(self) -> None:
        self.assertEqual(canonical_json({"b": 1, "a": [2, 3]}), '{"a":[2,3],"b":1}')

    def test_scalar_converts_vectors_bytes_and_sequences(self) -> None:
        class Vector:
            x = 1.5
            y = 2.5
            z = 3.5

        self.assertEqual(scalar(Vector()), [1.5, 2.5, 3.5])
        self.assertEqual(scalar(b"abc"), "YWJj")
        self.assertEqual(scalar((1, "x")), [1, "x"])
        self.assertIsNone(scalar(None))


class DegradedEvaluationTest(unittest.TestCase):
    def setUp(self) -> None:
        reset_degraded_evaluations()

    def test_counter_accumulates_reasons_and_resets(self) -> None:
        note_degraded_evaluation("entity_bounds")
        note_degraded_evaluation("entity_bounds")
        note_degraded_evaluation("dimension_measurement")
        diagnostics = degraded_evaluation_diagnostics()
        self.assertIn("Degraded 2 entity_bounds evaluation(s) to missing values without failing extraction.", diagnostics)
        self.assertIn("Degraded 1 dimension_measurement evaluation(s) to missing values without failing extraction.", diagnostics)
        reset_degraded_evaluations()
        self.assertEqual(degraded_evaluation_diagnostics(), [])


class PointSegmentProjectionTest(unittest.TestCase):
    def test_interior_point_measures_perpendicular_distance(self) -> None:
        projection = point_segment_projection(5.0, 3.0, 0.0, 0.0, 10.0, 0.0)
        self.assertIsNotNone(projection)
        distance, parameter = projection
        self.assertAlmostEqual(distance, 3.0)
        self.assertAlmostEqual(parameter, 0.5)

    def test_beyond_endpoints_clamps_distance_but_keeps_raw_parameter(self) -> None:
        projection = point_segment_projection(15.0, 4.0, 0.0, 0.0, 10.0, 0.0)
        self.assertIsNotNone(projection)
        distance, parameter = projection
        self.assertAlmostEqual(distance, math_hypot(15.0 - 10.0, 4.0))
        self.assertAlmostEqual(parameter, 1.5)

    def test_degenerate_segment_returns_none(self) -> None:
        self.assertIsNone(point_segment_projection(1.0, 1.0, 2.0, 2.0, 2.0, 2.0))


def math_hypot(x: float, y: float) -> float:
    from math import hypot

    return hypot(x, y)


class CommonHelpersTest(unittest.TestCase):
    def test_finite_number_rejects_nan_inf_and_non_numeric(self) -> None:
        self.assertEqual(finite_number("12.5"), 12.5)
        self.assertIsNone(finite_number(float("nan")))
        self.assertIsNone(finite_number(float("inf")))
        self.assertIsNone(finite_number("abc"))
        self.assertIsNone(finite_number(None))

    def test_row_geometry_returns_dict_or_empty(self) -> None:
        self.assertEqual(row_geometry({"geometryJson": '{"type":"LINE"}'}), {"type": "LINE"})
        self.assertEqual(row_geometry({"geometryJson": "[1]"}), {})
        self.assertEqual(row_geometry({}), {})

    def test_ranked_counts_sorts_by_count_then_casefold(self) -> None:
        counter = Counter({"Wall": 2, "axis": 3, "AXIS": 3})
        ranked = ranked_counts(counter, 10, "layer")
        self.assertEqual(ranked, [
            {"layer": "axis", "count": 3},
            {"layer": "AXIS", "count": 3},
            {"layer": "Wall", "count": 2},
        ])

    def test_ranked_counts_limits_entries(self) -> None:
        counter = Counter({str(index): index for index in range(10)})
        self.assertEqual(len(ranked_counts(counter, 3, "value")), 3)

    def test_block_definition_family_variants(self) -> None:
        self.assertEqual(block_definition_family("$VALVE$00000497"), "VALVE")
        self.assertEqual(block_definition_family("*U123"), "anonymous_dynamic_block")
        self.assertEqual(block_definition_family("*u9"), "anonymous_dynamic_block")
        self.assertEqual(block_definition_family(" 消防栓 "), "消防栓")
        self.assertEqual(block_definition_family(""), "unnamed_block")
        self.assertEqual(block_definition_family(None), "unnamed_block")


if __name__ == "__main__":
    unittest.main()

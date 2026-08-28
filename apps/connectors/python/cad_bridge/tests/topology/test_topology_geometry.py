from __future__ import annotations

import math
import unittest

from cad.geometry.cad_curve_geometry import (
    bulge_arc_curve,
    curve_curve_intersections,
    curve_sample_points,
    segment_curve_intersections,
)
from cad.geometry.cad_segment_geometry import collinear_segment_overlap, proper_segment_intersection


class CadTopologyGeometryTest(unittest.TestCase):
    def test_converts_positive_and_negative_bulges_to_exact_quarter_arcs(self) -> None:
        positive = bulge_arc_curve((10.0, 0.0), (0.0, 10.0), math.tan(math.pi / 8.0))
        self.assertIsNotNone(positive)
        assert positive is not None
        self.assertAlmostEqual(positive["center"][0], 0.0)
        self.assertAlmostEqual(positive["center"][1], 0.0)
        self.assertAlmostEqual(positive["radius"], 10.0)
        self.assertAlmostEqual(positive["sweepAngle"], 90.0)
        negative = bulge_arc_curve((0.0, 0.0), (10.0, 10.0), -math.tan(math.pi / 8.0))
        self.assertIsNotNone(negative)
        assert negative is not None
        self.assertAlmostEqual(negative["center"][0], 10.0)
        self.assertAlmostEqual(negative["center"][1], 0.0)
        self.assertAlmostEqual(negative["radius"], 10.0)
        self.assertAlmostEqual(negative["sweepAngle"], 90.0)

    def test_reports_only_proper_straight_segment_intersections(self) -> None:
        crossing = proper_segment_intersection((0, 0), (10, 0), (5, -5), (5, 5), 0.001)
        self.assertIsNotNone(crossing)
        self.assertAlmostEqual(crossing[0], 5.0)
        self.assertAlmostEqual(crossing[1], 0.0)
        self.assertIsNone(proper_segment_intersection((0, 0), (10, 0), (10, 0), (10, 5), 0.001))

    def test_reports_collinear_overlap_but_not_endpoint_touch(self) -> None:
        overlap = collinear_segment_overlap((0, 0), (10, 0), (5, 0), (15, 0), 0.001)
        self.assertIsNotNone(overlap)
        self.assertEqual(overlap[0], (5.0, 0.0))
        self.assertEqual(overlap[1], (10.0, 0.0))
        self.assertAlmostEqual(overlap[2], 5.0)
        self.assertIsNone(collinear_segment_overlap((0, 0), (10, 0), (10, 0), (15, 0), 0.001))

    def test_reports_two_circle_crossings_and_one_arc_crossing(self) -> None:
        circle = {"kind": "circle", "center": (0.0, 0.0), "radius": 5.0}
        self.assertEqual(
            segment_curve_intersections((-10, 0), (10, 0), circle, 0.001),
            [(-5.0, 0.0), (5.0, 0.0)],
        )
        upper_arc = {
            "kind": "arc",
            "center": (0.0, 0.0),
            "radius": 5.0,
            "startAngle": 0.0,
            "endAngle": 180.0,
        }
        arc_points = segment_curve_intersections((0, -10), (0, 10), upper_arc, 0.001)
        self.assertEqual(len(arc_points), 1)
        self.assertAlmostEqual(arc_points[0][0], 0.0)
        self.assertAlmostEqual(arc_points[0][1], 5.0)

    def test_reports_curve_curve_crossings_tangency_and_arc_filtering(self) -> None:
        left = {"kind": "circle", "center": (0.0, 0.0), "radius": 5.0}
        right = {"kind": "circle", "center": (6.0, 0.0), "radius": 5.0}
        crossings = curve_curve_intersections(left, right, 0.001)
        self.assertEqual(len(crossings), 2)
        self.assertTrue(all(abs(point[0] - 3.0) < 1e-9 for point in crossings))
        tangent = curve_curve_intersections(left, {"kind": "circle", "center": (10.0, 0.0), "radius": 5.0}, 0.001)
        self.assertEqual(tangent, [(5.0, 0.0)])
        upper_arc = {"kind": "arc", "center": (0.0, 0.0), "radius": 5.0, "startAngle": 0.0, "endAngle": 180.0}
        filtered = curve_curve_intersections(upper_arc, right, 0.001)
        self.assertEqual(len(filtered), 1)
        self.assertGreater(filtered[0][1], 0.0)
        self.assertEqual(curve_curve_intersections(left, dict(left), 0.001), [])

    def test_curve_sampling_declares_truncation(self) -> None:
        points, truncated = curve_sample_points(
            {"kind": "circle", "center": (0.0, 0.0), "radius": 1000.0},
            cell_size=0.01,
            maximum_samples=16,
        )
        self.assertTrue(truncated)
        self.assertEqual(len(points), 17)


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import math
import unittest

from cad.geometry.cad_spline_sampling import sample_bspline, sample_fit_spline


class CadSplineSamplingTest(unittest.TestCase):
    def test_clamped_cubic_matches_bezier_midpoint_and_endpoints(self) -> None:
        points = sample_bspline(
            [[0, 0], [0, 1], [1, 1], [1, 0]],
            [0, 0, 0, 0, 1, 1, 1, 1],
            3,
        )

        self.assertEqual(points[0], [0.0, 0.0])
        self.assertEqual(points[-1], [1.0, 0.0])
        self.assertAlmostEqual(points[len(points) // 2][0], 0.5, places=9)
        self.assertAlmostEqual(points[len(points) // 2][1], 0.75, places=9)

    def test_rational_quadratic_samples_quarter_circle(self) -> None:
        points = sample_bspline(
            [[1, 0], [1, 1], [0, 1]],
            [0, 0, 0, 1, 1, 1],
            2,
            [1, math.sqrt(0.5), 1],
        )

        midpoint = points[len(points) // 2]
        self.assertAlmostEqual(midpoint[0], math.sqrt(0.5), places=9)
        self.assertAlmostEqual(midpoint[1], math.sqrt(0.5), places=9)

    def test_fit_point_sampler_interpolates_all_waypoints(self) -> None:
        fit_points = [[0, 0], [1, 2], [3, 1]]
        points = sample_fit_spline(fit_points)

        self.assertEqual(points[0], [0.0, 0.0])
        self.assertEqual(points[12], [1.0, 2.0])
        self.assertEqual(points[-1], [3.0, 1.0])

    def test_invalid_control_point_contract_fails_closed(self) -> None:
        self.assertEqual(sample_bspline([[0, 0], [1, 1]], [0, 0, 1, 1], 3), [])
        self.assertEqual(sample_bspline([[0, 0], [1, 1]], [0, 1, 0, 1], 1), [])

if __name__ == "__main__":
    unittest.main()

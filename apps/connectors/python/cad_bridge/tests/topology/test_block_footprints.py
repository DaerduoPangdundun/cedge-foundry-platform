from __future__ import annotations

import math
import unittest

from cad.topology.cad_block_footprints import (
    footprint_bounds,
    path_definition_bounds,
    segment_contacts_footprint,
    transformed_definition_footprint,
)


class CadBlockFootprintGeometryTest(unittest.TestCase):
    def test_path_definition_bounds_include_arc_cardinal_extrema(self) -> None:
        bounds = path_definition_bounds([{
            "segments": [],
            "curves": [{"kind": "arc", "center": (10.0, 20.0), "radius": 5.0, "startAngle": 45.0, "endAngle": 225.0}],
        }])
        self.assertIsNotNone(bounds)
        assert bounds is not None
        self.assertAlmostEqual(bounds[0], 5.0)
        self.assertAlmostEqual(bounds[1], 20.0 - 5.0 / math.sqrt(2.0))
        self.assertAlmostEqual(bounds[2], 10.0 + 5.0 / math.sqrt(2.0))
        self.assertAlmostEqual(bounds[3], 25.0)

    def test_transformed_footprint_honors_base_scale_and_rotation(self) -> None:
        footprint = transformed_definition_footprint(
            (1.0, 2.0, 5.0, 4.0),
            (1.0, 2.0),
            (100.0, 200.0),
            (2.0, 3.0),
            90.0,
            1e-6,
        )
        self.assertIsNotNone(footprint)
        assert footprint is not None
        bounds = footprint_bounds(footprint)
        self.assertAlmostEqual(bounds[0], 94.0)
        self.assertAlmostEqual(bounds[1], 200.0)
        self.assertAlmostEqual(bounds[2], 100.0)
        self.assertAlmostEqual(bounds[3], 208.0)

    def test_segment_contact_includes_boundary_crossing_and_containment(self) -> None:
        footprint = ((0.0, 0.0), (10.0, 0.0), (10.0, 5.0), (0.0, 5.0))
        self.assertTrue(segment_contacts_footprint((-5.0, 2.5), (15.0, 2.5), footprint, 1e-6))
        self.assertTrue(segment_contacts_footprint((2.0, 2.0), (3.0, 3.0), footprint, 1e-6))
        self.assertFalse(segment_contacts_footprint((-5.0, 8.0), (15.0, 8.0), footprint, 1e-6))

    def test_degenerate_definition_is_not_promoted_to_a_footprint(self) -> None:
        self.assertIsNone(transformed_definition_footprint(
            (0.0, 0.0, 10.0, 0.0),
            (0.0, 0.0),
            (0.0, 0.0),
            (1.0, 1.0),
            0.0,
            1e-6,
        ))


if __name__ == "__main__":
    unittest.main()

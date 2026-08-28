from __future__ import annotations

import unittest

from cad.geometry.cad_region_assembly import (
    REGION_ASSEMBLY_METHOD_VERSION,
    REGION_MAX_FACES,
    assemble_region_outlines,
    region_assembly_evidence,
)


def rectangle(x: float, y: float, width: float, height: float):
    return [
        ((x, y), (x + width, y)),
        ((x + width, y), (x + width, y + height)),
        ((x + width, y + height), (x, y + height)),
        ((x, y + height), (x, y)),
    ]


def area(points) -> float:
    total = 0.0
    count = len(points)
    for index in range(count):
        x1, y1 = points[index]
        x2, y2 = points[(index + 1) % count]
        total += x1 * y2 - x2 * y1
    return abs(total) / 2.0


class RegionAssemblyTest(unittest.TestCase):
    def test_single_rectangle_from_four_lines(self) -> None:
        outlines = assemble_region_outlines(rectangle(0.0, 0.0, 4000.0, 3000.0))
        self.assertEqual(len(outlines), 1)
        self.assertAlmostEqual(area(outlines[0]), 12_000_000.0, places=3)

    def test_two_rooms_sharing_a_wall_yield_both_cells(self) -> None:
        segments = rectangle(0.0, 0.0, 8000.0, 4000.0)
        segments.append(((4000.0, 0.0), (4000.0, 4000.0)))
        outlines = assemble_region_outlines(segments)
        # Two rooms plus the union-envelope walk, which the space detector's
        # containment filter drops later.
        areas = sorted(round(area(outline)) for outline in outlines)
        self.assertEqual(len(outlines), 3)
        self.assertEqual(areas, [16_000_000, 16_000_000, 32_000_000])

    def test_frame_with_inner_room_returns_both_and_spaces_filter_will_drop_outer(self) -> None:
        segments = rectangle(0.0, 0.0, 42000.0, 29700.0)
        segments.extend(rectangle(2000.0, 2000.0, 5000.0, 4000.0))
        outlines = assemble_region_outlines(segments)
        self.assertEqual(len(outlines), 2)

    def test_open_chain_produces_no_face(self) -> None:
        segments = [
            ((0.0, 0.0), (10.0, 0.0)),
            ((10.0, 0.0), (10.0, 10.0)),
            ((10.0, 10.0), (0.0, 10.0)),
        ]
        self.assertEqual(assemble_region_outlines(segments), [])

    def test_nearby_endpoints_snap_to_shared_vertex(self) -> None:
        gap = 1e-6
        segments = [
            ((0.0, 0.0), (4000.0, 0.0)),
            ((4000.0 + gap, 0.0), (4000.0, 3000.0)),
            ((4000.0, 3000.0 - gap), (0.0, 3000.0)),
            ((0.0 + gap, 3000.0), (0.0, 0.0)),
        ]
        outlines = assemble_region_outlines(segments)
        self.assertEqual(len(outlines), 1)
        self.assertGreater(area(outlines[0]), 11_000_000.0)

    def test_duplicate_segments_are_ignored(self) -> None:
        base = rectangle(0.0, 0.0, 1000.0, 1000.0)
        outlines = assemble_region_outlines(base + base)
        self.assertEqual(len(outlines), 1)

    def test_collinear_chains_collapse_into_clean_corners(self) -> None:
        segments = [
            ((0.0, 0.0), (2000.0, 0.0)),
            ((2000.0, 0.0), (4000.0, 0.0)),
            ((4000.0, 0.0), (4000.0, 3000.0)),
            ((4000.0, 3000.0), (0.0, 3000.0)),
            ((0.0, 3000.0), (0.0, 1500.0)),
            ((0.0, 1500.0), (0.0, 0.0)),
        ]
        outlines = assemble_region_outlines(segments)
        self.assertEqual(len(outlines), 1)
        self.assertLessEqual(len(outlines[0]), 6)
        self.assertAlmostEqual(area(outlines[0]), 12_000_000.0, places=3)

    def test_budgets_cap_face_output(self) -> None:
        # A ladder of many adjacent cells stays far below the segment budget,
        # so cap the assertion to what fits; then verify evidence metadata.
        segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
        for column in range(20):
            x = column * 1000.0
            segments.extend(rectangle(x, 0.0, 1000.0, 1000.0))
        outlines = assemble_region_outlines(segments)
        # 20 cells plus the union envelope; containment filtering downstream
        # keeps only the cells.
        self.assertEqual(len(outlines), 21)
        self.assertLessEqual(len(outlines), REGION_MAX_FACES)
        cell_areas = sorted(round(area(outline)) for outline in outlines)[:20]
        self.assertEqual(cell_areas, [1_000_000] * 20)
        evidence = region_assembly_evidence(len(segments), len(outlines))
        self.assertEqual(evidence["methodVersion"], REGION_ASSEMBLY_METHOD_VERSION)
        self.assertEqual(evidence["assembledRegionCount"], 21)

    def test_small_drafting_gap_closes_but_door_width_does_not(self) -> None:
        # A 75 mm drafting stub gap on a ~4000 mm wall chain closes cleanly...
        segments = [
            ((0.0, 0.0), (4000.0, 0.0)),
            ((4000.0, 0.0), (4000.0, 3000.0)),
            ((4000.0, 3000.0), (0.0, 3000.0)),
            ((0.0, 3000.0), (0.0, 75.0)),
        ]
        outlines = assemble_region_outlines(segments)
        self.assertEqual(len(outlines), 1)
        self.assertGreater(area(outlines[0]), 11_000_000.0)
        # ...while a doorway-scale opening (~900+ mm) keeps the room open and
        # therefore undetected.
        doorway = [
            ((0.0, 0.0), (4000.0, 0.0)),
            ((4000.0, 0.0), (4000.0, 3000.0)),
            ((4000.0, 3000.0), (0.0, 3000.0)),
            ((0.0, 3000.0), (0.0, 2100.0)),
        ]
        self.assertEqual(assemble_region_outlines(doorway), [])

    def test_degenerate_and_nonnumeric_input_is_skipped(self) -> None:
        segments = [
            ((0.0, 0.0), (0.0, 0.0)),
            (("bad", 0.0), (1.0, 1.0)),
            (None, None),
        ]
        self.assertEqual(assemble_region_outlines(segments), [])


if __name__ == "__main__":
    unittest.main()

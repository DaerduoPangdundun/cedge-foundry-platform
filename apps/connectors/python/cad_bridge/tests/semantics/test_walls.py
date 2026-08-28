from __future__ import annotations

import json
import unittest

from cad.semantics.cad_walls import (
    MAX_WALL_ROWS,
    WALL_METHOD_VERSION,
    _segments_from_row,
    detect_wall_rows,
)

SCALE = 0.001


def line_row(entity_id: str, layer: str, start: list[float], end: list[float], handle: str = "") -> dict:
    return {
        "entityId": entity_id,
        "handle": handle,
        "layer": layer,
        "entityType": "LINE",
        "geometryJson": json.dumps({"type": "LINE", "start": start, "end": end}),
    }


class SegmentsFromRowTest(unittest.TestCase):
    def test_extracts_line_endpoints(self) -> None:
        row = line_row("e1", "WALL", [0.0, 0.0], [3.0, 4.0])
        self.assertEqual(_segments_from_row(row), [((0.0, 0.0), (3.0, 4.0))])

    def test_lwpolyline_splits_into_segments_and_closes(self) -> None:
        row = {
            "entityType": "LWPOLYLINE",
            "geometryJson": json.dumps({
                "type": "LWPOLYLINE",
                "closed": True,
                "points": [
                    {"location": [0.0, 0.0]},
                    {"location": [10.0, 0.0]},
                    {"location": [10.0, 10.0]},
                ],
            }),
        }
        segments = _segments_from_row(row)
        self.assertEqual(len(segments), 3)
        self.assertEqual(segments[-1], ((10.0, 10.0), (0.0, 0.0)))

    def test_malformed_geometry_yields_no_segments(self) -> None:
        self.assertEqual(_segments_from_row({"entityType": "LINE", "geometryJson": "{broken"}), [])
        self.assertEqual(_segments_from_row({"entityType": "CIRCLE", "geometryJson": "{}"}), [])


class DetectWallRowsTest(unittest.TestCase):
    def wall_pair(self, offset: float = 200.0, length: float = 5000.0) -> list[dict]:
        return [
            line_row("a", "WALL", [0.0, 0.0], [length, 0.0], "h-a"),
            line_row("b", "WALL", [0.0, offset], [length, offset], "h-b"),
        ]

    def test_detects_parallel_pair_inside_thickness_band(self) -> None:
        rows = detect_wall_rows(self.wall_pair(), SCALE, "sha", "drawing-1")
        self.assertEqual(len(rows), 1)
        wall = rows[0]
        self.assertTrue(wall["wallId"].startswith("cad-wall:"))
        self.assertAlmostEqual(wall["thicknessNormalizedM"], 0.2, places=6)
        self.assertAlmostEqual(wall["lengthNormalizedM"], 5.0, places=6)
        self.assertEqual(wall["primaryEntityId"], "a")
        self.assertEqual(wall["secondaryEntityId"], "b")
        self.assertEqual(wall["methodVersion"], WALL_METHOD_VERSION)
        evidence = json.loads(wall["evidenceJson"])
        self.assertEqual(evidence["methodVersion"], WALL_METHOD_VERSION)
        self.assertEqual(evidence["primaryEntityId"], "a")

    def test_wall_id_is_deterministic_and_order_insensitive(self) -> None:
        first = detect_wall_rows(self.wall_pair(), SCALE, "sha", "d")[0]["wallId"]
        again = detect_wall_rows(self.wall_pair(), SCALE, "sha", "d")[0]["wallId"]
        swapped = detect_wall_rows(list(reversed(self.wall_pair())), SCALE, "sha", "d")[0]["wallId"]
        self.assertEqual(first, again)
        self.assertEqual(first, swapped)

    def test_rejects_thickness_below_minimum_band(self) -> None:
        self.assertEqual(detect_wall_rows(self.wall_pair(offset=50.0), SCALE, "sha", "d"), [])

    def test_rejects_thickness_above_maximum_band(self) -> None:
        self.assertEqual(detect_wall_rows(self.wall_pair(offset=1200.0), SCALE, "sha", "d"), [])

    def test_rejects_non_parallel_pairs(self) -> None:
        rows = [
            line_row("a", "WALL", [0.0, 0.0], [5000.0, 0.0]),
            line_row("b", "WALL", [0.0, 200.0], [3500.0, 3500.0]),
        ]
        self.assertEqual(detect_wall_rows(rows, SCALE, "sha", "d"), [])

    def test_rejects_pairs_without_substantial_overlap(self) -> None:
        rows = [
            line_row("a", "WALL", [0.0, 0.0], [5000.0, 0.0]),
            line_row("b", "WALL", [9000.0, 200.0], [14000.0, 200.0]),
        ]
        self.assertEqual(detect_wall_rows(rows, SCALE, "sha", "d"), [])

    def test_invalid_scale_disables_detection(self) -> None:
        self.assertEqual(detect_wall_rows(self.wall_pair(), None, "sha", "d"), [])
        self.assertEqual(detect_wall_rows(self.wall_pair(), 0.0, "sha", "d"), [])
        self.assertEqual(detect_wall_rows(self.wall_pair(), -1.0, "sha", "d"), [])

    def test_short_segments_below_three_times_thickness_are_ignored(self) -> None:
        rows = [
            line_row("a", "WALL", [0.0, 0.0], [100.0, 0.0]),
            line_row("b", "WALL", [0.0, 200.0], [100.0, 200.0]),
        ]
        self.assertEqual(detect_wall_rows(rows, SCALE, "sha", "d"), [])

    def test_row_cap_limits_output(self) -> None:
        rows: list[dict] = []
        for index in range(MAX_WALL_ROWS + 20):
            base = float(index) * 6000.0
            rows.append(line_row(f"a{index}", "WALL", [base, 0.0], [base + 5000.0, 0.0]))
            rows.append(line_row(f"b{index}", "WALL", [base, 200.0], [base + 5000.0, 200.0]))
        walls = detect_wall_rows(rows, SCALE, "sha", "d")
        self.assertLessEqual(len(walls), MAX_WALL_ROWS)


if __name__ == "__main__":
    unittest.main()

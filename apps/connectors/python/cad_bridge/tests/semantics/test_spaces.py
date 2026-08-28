from __future__ import annotations

import unittest

import ezdxf

from cad.semantics.cad_spaces import (
    SPACE_METHOD_VERSION,
    detect_space_rows,
    point_in_polygon,
    polygon_centroid,
)

SCALE = 0.001


def text_row(x: float, y: float, label: str, height: float = 250.0) -> dict:
    return {"insertX": x, "insertY": y, "plainText": label, "height": height}


class PointInPolygonTest(unittest.TestCase):
    def test_classifies_inside_and_outside(self) -> None:
        square = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)]
        self.assertTrue(point_in_polygon(5.0, 5.0, square))
        self.assertFalse(point_in_polygon(15.0, 5.0, square))
        self.assertFalse(point_in_polygon(-1.0, -1.0, square))

    def test_degenerate_polygon_is_never_inside(self) -> None:
        self.assertFalse(point_in_polygon(0.0, 0.0, [(0.0, 0.0), (1.0, 1.0)]))


class PolygonCentroidTest(unittest.TestCase):
    def test_rectangle_centroid_is_center(self) -> None:
        cx, cy = polygon_centroid([(0.0, 0.0), (4.0, 0.0), (4.0, 2.0), (0.0, 2.0)])
        self.assertAlmostEqual(cx, 2.0)
        self.assertAlmostEqual(cy, 1.0)


class DetectSpaceRowsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.doc = ezdxf.new("R2018")

    def closed_room(self, x: float = 0.0, y: float = 0.0, size: float = 4000.0):
        points = [(x, y), (x + size, y), (x + size, y + size), (x, y + size)]
        return self.doc.modelspace().add_lwpolyline(points, dxfattribs={"layer": "ROOM"})

    def test_detects_labeled_closed_outline_with_normalized_area(self) -> None:
        room = self.closed_room()
        rows = detect_space_rows(
            [("layout", "Model", room)],
            [text_row(2000.0, 2000.0, "鍗у")],
            SCALE,
            "insunits",
            "sha",
            "d",
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertTrue(row["spaceId"].startswith("cad-space:"))
        self.assertEqual(row["primaryLabel"], "鍗у")
        self.assertAlmostEqual(row["areaNormalizedM2"], 16.0, places=3)
        self.assertAlmostEqual(row["areaRaw"], 16_000_000.0, places=0)
        self.assertEqual(row["methodVersion"], SPACE_METHOD_VERSION)
        self.assertEqual(row["containerName"], "Model")

    def test_unlabeled_outline_is_skipped(self) -> None:
        room = self.closed_room()
        rows = detect_space_rows([("layout", "Model", room)], [], SCALE, "u", "sha", "d")
        self.assertEqual(rows, [])

    def test_area_below_minimum_band_is_skipped(self) -> None:
        room = self.closed_room(size=800.0)
        rows = detect_space_rows(
            [("layout", "Model", room)],
            [text_row(400.0, 400.0, "鍌ㄧ墿")],
            SCALE,
            "insunits",
            "sha",
            "d",
        )
        self.assertEqual(rows, [])

    def test_container_outline_containing_other_rooms_is_dropped(self) -> None:
        outer = self.closed_room(size=20000.0)
        inner = self.closed_room(x=1000.0, y=1000.0, size=3000.0)
        rows = detect_space_rows(
            [("layout", "Model", outer), ("layout", "Model", inner)],
            [
                text_row(2500.0, 2500.0, "鍗у"),
                text_row(10000.0, 18000.0, "璧板粖"),
            ],
            SCALE,
            "insunits",
            "sha",
            "d",
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["areaRaw"], 9_000_000.0)

    def test_hatch_boundary_can_form_a_space(self) -> None:
        hatch = self.doc.modelspace().add_hatch(dxfattribs={"layer": "ROOM"})
        hatch.paths.add_polyline_path(
            [(0.0, 0.0, 8.0), (5000.0, 0.0, 8.0), (5000.0, 4000.0, 8.0), (0.0, 4000.0, 8.0)],
            is_closed=True,
        )
        rows = detect_space_rows(
            [("layout", "Model", hatch)],
            [text_row(1000.0, 1000.0, "瀹㈠巺")],
            SCALE,
            "insunits",
            "sha",
            "d",
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["entityType"], "HATCH")


if __name__ == "__main__":
    unittest.main()

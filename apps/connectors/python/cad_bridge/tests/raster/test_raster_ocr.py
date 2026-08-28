from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from cad.raster.cad_raster_ocr import pixel_point_to_units, raster_text_rows
from cad.raster.cad_raster_paths import governed_raster_path


class FakeImageDefinition:
    def __init__(self, filename: str) -> None:
        self.dxf = SimpleNamespace(image_size=(100, 50))
        self._filename = filename

    def dxfattribs(self):
        return {"filename": self._filename}


class FakeImage:
    def __init__(self, filename: str) -> None:
        self.image_def = FakeImageDefinition(filename)
        self.dxf = SimpleNamespace(
            insert=(10, 20),
            u_pixel=(2, 0),
            v_pixel=(0, 3),
            handle="AB",
        )

    @staticmethod
    def dxftype() -> str:
        return "IMAGE"


class CadRasterOcrTest(unittest.TestCase):
    def test_pixel_coordinates_use_per_pixel_vectors_and_flip_y(self) -> None:
        self.assertEqual(
            pixel_point_to_units(25, 10, 100, 50, 10, 20, 2, 0, 0, 3),
            (60, 140),
        )

    def test_ocr_rows_use_governed_path_and_preserve_unit_bounds(self) -> None:
        seen_paths: list[str] = []

        def engine(path: str, width: int, height: int):
            seen_paths.append(path)
            self.assertEqual((width, height), (100, 50))
            return [{
                "text": "DN100",
                "confidence": 0.95,
                "bboxPx": [[10, 10], [30, 10], [30, 20], [10, 20]],
            }]

        rows = raster_text_rows(
            [("layout", "Model", FakeImage(r"scans\plan.png"))],
            engine,
            lambda _reference: r"C:\approved\scans\plan.png",
            "a" * 64,
            "drawing-one",
        )

        self.assertEqual(seen_paths, [r"C:\approved\scans\plan.png"])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["text"], "DN100")
        self.assertEqual((rows[0]["minUnitX"], rows[0]["maxUnitX"]), (30.0, 70.0))
        self.assertEqual((rows[0]["minUnitY"], rows[0]["maxUnitY"]), (110.0, 140.0))
        evidence = json.loads(rows[0]["evidenceJson"])
        self.assertEqual(evidence["fileName"], "plan.png")
        self.assertNotIn("approved", rows[0]["evidenceJson"])

    def test_raster_path_cannot_escape_source_root(self) -> None:
        with tempfile.TemporaryDirectory(prefix="cad-raster-path-") as temporary:
            root = Path(temporary) / "source"
            drawing = root / "drawings" / "plan.dxf"
            image = root / "drawings" / "scan.png"
            drawing.parent.mkdir(parents=True)
            drawing.write_text("fixture", encoding="utf-8")
            image.write_bytes(b"png")
            outside = Path(temporary) / "outside.png"
            outside.write_bytes(b"private")

            self.assertEqual(governed_raster_path(root, drawing, "scan.png"), str(image.resolve()))
            self.assertIsNone(governed_raster_path(root, drawing, str(outside)))
            self.assertIsNone(governed_raster_path(root, drawing, "../../outside.png"))


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import os
import struct
import tempfile
import unittest
from pathlib import Path

import bridge


ASCII_STL = """solid triangle
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 1 0 0
vertex 0 1 0
endloop
endfacet
endsolid triangle
"""


class NativeStlIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")

    def test_ascii_stl_routes_to_mesh_backend_and_extracts_facets(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "triangle.stl"
            source.write_text(ASCII_STL, encoding="ascii", newline="")
            request = {"sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name}
            context = bridge.load_document(request)
            self.assertEqual(context.backend, "mesh_stl")
            self.assertEqual(context.native_mesh_scan["format"], "ascii")
            facets = list(bridge.iter_rows(context, "mesh_facets"))
            self.assertEqual(len(facets), 1)
            self.assertEqual(facets[0]["area"], 0.5)
            self.assertTrue(facets[0]["normalConsistent"])
            self.assertEqual(list(bridge.iter_rows(context, "exchange_entities")), [])
            drawing = list(bridge.iter_rows(context, "drawings"))[0]
            self.assertEqual(drawing["nativeMeshBoundsMaxJson"], "[1,1,0]")
            result = bridge.dispatch({
                **request, "operation": "extract", "tables": ["drawings", "mesh_facets", "layers"],
            })
            self.assertEqual(
                {item["table"]: item["rowCount"] for item in result["artifacts"]},
                {"drawings": 1, "mesh_facets": 1, "layers": 0},
            )

    def test_binary_stl_is_detected_even_when_header_starts_with_solid(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "binary.stl"
            header = b"solid misleading binary".ljust(80, b"\0")
            facet = struct.pack(
                "<12fH",
                0, 0, 1,
                0, 0, 0,
                2, 0, 0,
                0, 2, 0,
                9,
            )
            source.write_bytes(header + struct.pack("<I", 1) + facet)
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            self.assertEqual(context.native_mesh_scan["format"], "binary")
            facet_row = list(bridge.iter_rows(context, "mesh_facets"))[0]
            self.assertEqual(facet_row["attribute"], 9)
            self.assertEqual(facet_row["area"], 2.0)

    def test_malformed_stl_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "broken.stl"
            source.write_text("solid broken\nfacet normal 0 0 1\nendsolid broken\n", encoding="ascii")
            with self.assertRaisesRegex(RuntimeError, "STL"):
                bridge.load_document({
                    "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
                })


if __name__ == "__main__":
    unittest.main()

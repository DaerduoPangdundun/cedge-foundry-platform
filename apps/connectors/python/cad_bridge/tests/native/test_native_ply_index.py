from __future__ import annotations

import os
import struct
import tempfile
import unittest
from pathlib import Path

import bridge


ASCII_PLY = """ply
format ascii 1.0
comment governed quad
element vertex 4
property float x
property float y
property float z
property float nx
property float ny
property float nz
property uchar red
property uchar green
property uchar blue
element face 1
property list uchar int vertex_indices
end_header
0 0 0 0 0 1 255 0 0
2 0 0 0 0 1 0 255 0
2 2 0 0 0 1 0 0 255
0 2 0 0 0 1 255 255 255
4 0 1 2 3
"""


class NativePlyIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")

    def test_ascii_ply_exposes_vertices_and_triangulated_facets(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "scan.ply"
            source.write_text(ASCII_PLY, encoding="ascii", newline="")
            request = {"sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name}
            context = bridge.load_document(request)
            self.assertEqual(context.backend, "mesh_ply")
            self.assertEqual(context.native_mesh_scan["format"], "ascii")
            vertices = list(bridge.iter_rows(context, "mesh_vertices"))
            facets = list(bridge.iter_rows(context, "mesh_facets"))
            self.assertEqual(len(vertices), 4)
            self.assertEqual(len(facets), 2)
            self.assertEqual(vertices[0]["red"], 65535)
            self.assertTrue(vertices[0]["normalPresent"])
            self.assertTrue(vertices[0]["colorPresent"])
            self.assertEqual([facets[0]["vertex0Index"], facets[0]["vertex1Index"], facets[0]["vertex2Index"]], [0, 1, 2])
            self.assertEqual(sum(row["area"] for row in facets), 4.0)
            drawing = list(bridge.iter_rows(context, "drawings"))[0]
            self.assertEqual(drawing["format"], "ply")
            self.assertEqual(drawing["nativeEntityRecordCount"], 6)
            result = bridge.dispatch({
                **request, "operation": "extract", "tables": ["drawings", "mesh_vertices", "mesh_facets"],
            })
            self.assertEqual(
                {item["table"]: item["rowCount"] for item in result["artifacts"]},
                {"drawings": 1, "mesh_vertices": 4, "mesh_facets": 2},
            )

    def test_binary_big_endian_point_cloud_is_not_dropped(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "points.ply"
            header = (
                b"ply\nformat binary_big_endian 1.0\nelement vertex 2\n"
                b"property float x\nproperty float y\nproperty float z\nend_header\n"
            )
            source.write_bytes(header + struct.pack(">6f", 1, 2, 3, 4, 5, 6))
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            self.assertEqual(context.native_mesh_scan["format"], "binary_big_endian")
            self.assertEqual(len(list(bridge.iter_rows(context, "mesh_vertices"))), 2)
            self.assertEqual(list(bridge.iter_rows(context, "mesh_facets")), [])
            drawing = list(bridge.iter_rows(context, "drawings"))[0]
            self.assertEqual(drawing["encoding"], "binary")

    def test_out_of_range_ply_face_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "broken.ply"
            source.write_text(
                "ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\n"
                "element face 1\nproperty list uchar int vertex_indices\nend_header\n"
                "0 0 0\n1 0 0\n0 1 0\n3 0 1 99\n",
                encoding="ascii",
            )
            with self.assertRaisesRegex(RuntimeError, "PLY"):
                bridge.load_document({
                    "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
                })


if __name__ == "__main__":
    unittest.main()

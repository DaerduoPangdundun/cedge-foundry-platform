from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

import bridge


OBJ_FIXTURE = """# governed quad
o Pump Housing
g shell
usemtl steel
s 1
v 0 0 0
v 2 0 0
v 2 2 0
v 0 2 0
vn 0 0 1
vt 0 0
vt 1 0
vt 1 1
vt 0 1
f -4/1/1 -3/2/1 -2/3/1 -1/4/1
"""


class NativeObjIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")

    def test_obj_quad_is_triangulated_with_semantic_ownership(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "pump.obj"
            source.write_text(OBJ_FIXTURE, encoding="utf-8", newline="")
            request = {"sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name}
            context = bridge.load_document(request)
            self.assertEqual(context.backend, "mesh_obj")
            self.assertEqual(context.native_mesh_scan["triangleCount"], 2)
            rows = list(bridge.iter_rows(context, "mesh_facets"))
            self.assertEqual(len(rows), 2)
            self.assertEqual(sum(row["area"] for row in rows), 4.0)
            self.assertEqual({row["objectName"] for row in rows}, {"Pump Housing"})
            self.assertEqual({row["materialName"] for row in rows}, {"steel"})
            self.assertEqual([row["triangleInFace"] for row in rows], [0, 1])
            self.assertEqual(rows[0]["startByte"], rows[1]["startByte"])
            self.assertTrue(all(row["suppliedNormalPresent"] for row in rows))
            drawing = list(bridge.iter_rows(context, "drawings"))[0]
            self.assertEqual(drawing["format"], "obj")
            self.assertEqual(drawing["nativeMeshSurfaceArea"], 4.0)
            result = bridge.dispatch({
                **request, "operation": "extract", "tables": ["drawings", "mesh_facets"],
            })
            self.assertEqual(
                {item["table"]: item["rowCount"] for item in result["artifacts"]},
                {"drawings": 1, "mesh_facets": 2},
            )

    def test_obj_out_of_range_reference_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "broken.obj"
            source.write_text("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 99\n", encoding="ascii")
            with self.assertRaisesRegex(RuntimeError, "OBJ"):
                bridge.load_document({
                    "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
                })


if __name__ == "__main__":
    unittest.main()

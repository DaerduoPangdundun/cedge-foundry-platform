from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import ezdxf

import bridge


class CadXrefResolutionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-xref-test-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.artifact_root = self.root / "artifacts"
        self.source_root.mkdir()

        sibling = ezdxf.new("R2018")
        sibling.modelspace().add_circle((0, 0), 5)
        sibling.saveas(self.source_root / "detail.dxf")

        host = ezdxf.new("R2018")
        host.blocks.new(name="X_DETAIL", dxfattribs={"flags": 4, "xref_path": "detail.dxf"})
        host.blocks.new(name="X_MISSING", dxfattribs={"flags": 4, "xref_path": "missing/missing.dxf"})
        host.blocks.new(name="NOT_XREF", dxfattribs={"flags": 0, "xref_path": "polluted.dwg"})
        self.host_path = self.source_root / "host.dxf"
        host.saveas(self.host_path)
        self.base = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.artifact_root),
            "file": self.host_path.name,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def test_xref_rows_report_sibling_file_existence(self) -> None:
        response = bridge.dispatch({**self.base, "operation": "preview", "table": "xrefs", "limit": 10})
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        self.assertIn("fileFound", fields)
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        found = {row["blockName"]: row["fileFound"] for row in rows}
        self.assertEqual(found.get("X_DETAIL"), "true")
        self.assertEqual(found.get("X_MISSING"), "false")
        self.assertNotIn("NOT_XREF", found)

    def test_xref_resolution_never_probes_outside_source_root(self) -> None:
        outside = self.root / "outside.dxf"
        outside.write_text("outside", encoding="utf-8")
        host = ezdxf.readfile(self.host_path)
        host.blocks.new(
            name="X_ESCAPE",
            dxfattribs={"flags": 4, "xref_path": str(outside)},
        )
        host.saveas(self.host_path)

        response = bridge.dispatch({**self.base, "operation": "preview", "table": "xrefs", "limit": 10})
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        escaped = next(row for row in rows if row["blockName"] == "X_ESCAPE")
        self.assertEqual(escaped["fileFound"], "false")


if __name__ == "__main__":
    unittest.main()

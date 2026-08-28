from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import ezdxf
from ezdxf.entities import Insert

from cad.document.cad_document_audit import audit_canonical_document
from cad.document.cad_document import (
    detected_utf8_dxf_encoding,
    entity_containers,
    open_document,
    resolve_inside,
)


class CadDocumentTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-document-test-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "sources"
        self.artifact_root = self.root / "artifacts"
        self.source_root.mkdir()

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def test_resolve_inside_accepts_nested_source_and_rejects_escape(self) -> None:
        nested = self.source_root / "nested"
        nested.mkdir()
        drawing = nested / "fixture.dxf"
        drawing.write_text("fixture", encoding="utf-8")
        root, resolved = resolve_inside(str(self.source_root), "nested/fixture.dxf", must_exist=True)
        self.assertEqual(root, self.source_root.resolve())
        self.assertEqual(resolved, drawing.resolve())
        with self.assertRaisesRegex(ValueError, "escapes"):
            resolve_inside(str(self.source_root), "../outside.dxf", must_exist=False)
        with self.assertRaisesRegex(FileNotFoundError, "does not exist"):
            resolve_inside(str(self.source_root), "missing.dxf", must_exist=True)

    def test_utf8_detection_requires_complete_valid_non_ascii_stream(self) -> None:
        ascii_path = self.source_root / "ascii.dxf"
        ascii_path.write_bytes(b"0\nEOF\n")
        utf8_path = self.source_root / "utf8.dxf"
        utf8_path.write_bytes("0\nTEXT\n1\n给水\n".encode("utf-8"))
        invalid_path = self.source_root / "legacy.dxf"
        invalid_path.write_bytes(b"0\nTEXT\n1\n\xff\xfe\n")
        self.assertIsNone(detected_utf8_dxf_encoding(ascii_path))
        self.assertEqual(detected_utf8_dxf_encoding(utf8_path), "utf-8")
        self.assertIsNone(detected_utf8_dxf_encoding(invalid_path))

    def test_open_document_builds_ezdxf_context_without_request_coupling(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.modelspace().add_text("给水 DN80", height=250).set_placement((10, 20))
        path = self.source_root / "给水.dxf"
        drawing.saveas(path)
        context = open_document(
            source_root_value=str(self.source_root),
            source_value=path.name,
            artifact_root_value=str(self.artifact_root),
            dwgread_value=None,
            timeout_seconds=30,
        )
        self.assertEqual(context.backend, "ezdxf")
        self.assertEqual(context.relative_path, path.name)
        self.assertEqual(context.source_path, path.resolve())
        self.assertEqual(len(context.source_sha256), 64)
        self.assertTrue(context.drawing_id.startswith("cad-drawing:"))
        entities = list(entity_containers(context.doc))
        self.assertTrue(any(entity.dxftype() == "TEXT" for _kind, _name, entity in entities))
        self.assertIn("validated UTF-8", " ".join(context.conversion_diagnostics))
        self.assertEqual(context.audit_error_count, 0)
        if context.native_dxf_scan is not None:
            self.assertTrue(context.native_dxf_scan["structureOk"])

    def test_open_document_canonicalizes_binary_dxf_before_native_indexing(self) -> None:
        drawing = ezdxf.new("R2018")
        drawing.modelspace().add_line((1, 2), (3, 4))
        path = self.source_root / "binary.dxf"
        drawing.saveas(path, fmt="bin")
        self.assertTrue(path.read_bytes().startswith(b"AutoCAD Binary DXF\r\n\x1a\x00"))
        context = open_document(
            source_root_value=str(self.source_root),
            source_value=path.name,
            artifact_root_value=str(self.artifact_root),
            dwgread_value=None,
            timeout_seconds=30,
        )
        self.assertEqual(context.source_path, path.resolve())
        self.assertNotEqual(context.parsed_path, context.source_path)
        self.assertFalse(context.parsed_path.read_bytes().startswith(b"AutoCAD Binary DXF"))
        self.assertIn("Binary DXF to ASCII DXF", " ".join(context.conversion_diagnostics))
        self.assertEqual(len(list(context.doc.modelspace())), 1)
        if context.native_dxf_scan is not None:
            self.assertEqual(
                context.native_dxf_scan["entityIndexMethodVersion"],
                "native-dxf-entity-index.v2",
            )

    def test_open_document_attaches_native_structural_scan(self) -> None:
        drawing = ezdxf.new("R2018")
        path = self.source_root / "native.dxf"
        drawing.modelspace().add_line((0, 0), (1, 1))
        drawing.saveas(path)
        report = {
            "methodVersion": "native-ascii-dxf-structural-scan.v3",
            "entityIndexMethodVersion": "native-dxf-entity-index.v2",
            "sourceSha256": __import__("hashlib").sha256(path.read_bytes()).hexdigest(),
            "tagCount": 100,
        }
        with patch(
            "cad.document.cad_document_native_index.native_dxf_scan",
            return_value=report,
        ):
            context = open_document(
                source_root_value=str(self.source_root),
                source_value=path.name,
                artifact_root_value=str(self.artifact_root),
                dwgread_value=None,
                timeout_seconds=30,
            )
        self.assertIs(context.native_dxf_scan, report)
        self.assertIn("bounded C++ structural scan", " ".join(context.conversion_diagnostics))

    def test_canonical_audit_removes_invalid_empty_block_insert_and_reports_it(self) -> None:
        drawing = ezdxf.new("R2018")
        invalid = Insert.new(
            dxfattribs={"name": "", "insert": (10, 20)},
            doc=drawing,
        )
        drawing.modelspace().add_entity(invalid)
        result = audit_canonical_document(drawing)
        self.assertGreater(result.fix_count, 0)
        self.assertEqual(result.removed_entity_count, 1)
        self.assertEqual(result.error_count, 0)
        self.assertFalse(invalid.is_alive)

    def test_dwg_without_converter_fails_before_attempting_parser_recovery(self) -> None:
        path = self.source_root / "fixture.dwg"
        path.write_bytes(b"AC1032fixture")
        with self.assertRaisesRegex(RuntimeError, "CAD_CONNECTOR_DWGREAD_PATH"):
            open_document(
                source_root_value=str(self.source_root),
                source_value=path.name,
                artifact_root_value=str(self.artifact_root),
                dwgread_value=None,
                timeout_seconds=30,
            )


if __name__ == "__main__":
    unittest.main()

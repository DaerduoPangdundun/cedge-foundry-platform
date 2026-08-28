from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from cad.extraction.cad_extraction_artifacts import extraction_target, extract_document


BRIDGE_VERSION = "bridge-promotion-test"
SOURCE_SHA256 = "b" * 64


def stub_context(source: Path, *, backend: str = "ezdxf") -> SimpleNamespace:
    return SimpleNamespace(
        artifact_root=source.parent / "artifacts",
        source_sha256=SOURCE_SHA256,
        drawing_id=f"cad-drawing:{SOURCE_SHA256[:32]}",
        conversion_diagnostics=["fixture"],
        source_path=source,
        relative_path=source.name,
        backend=backend,
        parsed_path=source,
    )


class ExtractionPromotionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-promotion-")
        self.root = Path(self.temporary.name)
        self.source = self.root / "fixture.dxf"
        self.source.write_text("0\nSECTION\n", encoding="ascii")

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def target_dir(self, tables: list[str]) -> Path:
        return extraction_target(self.root / "artifacts", SOURCE_SHA256, tables)

    def assert_no_staging_left(self, target: Path) -> None:
        self.assertFalse(any(part.name.startswith(".staging.") for part in target.iterdir()))

    def test_successful_extract_promotes_all_tables_and_manifest(self) -> None:
        tables = ["layers", "texts"]
        result = extract_document(
            stub_context(self.source),
            tables,
            bridge_version=BRIDGE_VERSION,
            iter_rows=lambda _context, table: iter([{"drawingId": f"cad-drawing:{SOURCE_SHA256[:32]}", "entityId": f"{table}-one"}]),
        )
        target = self.target_dir(tables)
        for name in ("layers.jsonl", "texts.jsonl"):
            self.assertTrue((target / name).is_file(), name)
        manifest = target / "manifest.json"
        self.assertTrue(manifest.is_file())
        for entry in result["artifacts"]:
            self.assertEqual(Path(entry["path"]).parent, target)
            self.assertTrue(Path(entry["path"]).is_file())
        self.assert_no_staging_left(target)

    def test_mid_table_failure_publishes_nothing_and_cleans_staging(self) -> None:
        tables = ["layers", "texts"]

        def rows(_context: object, table: str):
            if table == "texts":
                raise RuntimeError("synthetic table failure")
            return iter([{"drawingId": f"cad-drawing:{SOURCE_SHA256[:32]}"}])

        with self.assertRaisesRegex(RuntimeError, "synthetic table failure"):
            extract_document(
                stub_context(self.source),
                tables,
                bridge_version=BRIDGE_VERSION,
                iter_rows=rows,
            )
        target = self.target_dir(tables)
        self.assertFalse((target / "layers.jsonl").exists())
        self.assertFalse((target / "texts.jsonl").exists())
        self.assertFalse((target / "manifest.json").exists())
        self.assertEqual(list(target.glob("*.tmp")), [])
        self.assert_no_staging_left(target)

    def test_dwg_normalized_artifact_is_promoted_next_to_manifest(self) -> None:
        source = self.root / "fixture.dwg"
        source.write_bytes(b"DWG")
        context = stub_context(source)
        tables = ["drawings"]
        result = extract_document(
            context,
            tables,
            bridge_version=BRIDGE_VERSION,
            iter_rows=lambda _context, _table: iter([{"drawingId": context.drawing_id}]),
        )
        normalized = result["normalizedArtifact"]
        self.assertIsNotNone(normalized)
        normalized_path = Path(normalized["path"])
        self.assertEqual(normalized_path.name, "normalized.dxf")
        self.assertEqual(normalized_path.parent, self.target_dir(tables))
        self.assertTrue(normalized_path.is_file())
        self.assertEqual(normalized_path.stat().st_size, normalized["byteSize"])
        self.assert_no_staging_left(self.target_dir(tables))


if __name__ == "__main__":
    unittest.main()

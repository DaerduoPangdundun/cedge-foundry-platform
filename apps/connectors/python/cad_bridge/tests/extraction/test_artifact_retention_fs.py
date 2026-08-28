from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from cad.extraction.cad_artifact_retention_fs import apply_retention_deletions, directory_bytes


class DirectoryBytesTest(unittest.TestCase):
    def test_sums_nested_files_and_ignores_directories(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-fs-") as tmp:
            root = Path(tmp)
            (root / "manifest.json").write_text("12345", encoding="utf-8")
            nested = root / "generation" / "table"
            nested.mkdir(parents=True)
            (nested / "rows.jsonl").write_text("abcdef", encoding="utf-8")
            self.assertEqual(directory_bytes(root), 11)


class ApplyRetentionDeletionsTest(unittest.TestCase):
    def test_deletes_planned_paths_and_reports_reclaimed_bytes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-fs-") as tmp:
            root = Path(tmp)
            stale_dir = root / "stale-generation"
            stale_dir.mkdir()
            (stale_dir / "rows.jsonl").write_text("0123456789", encoding="utf-8")
            stale_file = root / "legacy.tmp"
            stale_file.write_text("abc", encoding="utf-8")
            reclaimed, failures = apply_retention_deletions([
                {"path": str(stale_dir), "byteSize": 10},
                {"path": str(stale_file), "byteSize": 3},
            ])
            self.assertEqual((reclaimed, failures), (13, []))
            self.assertFalse(stale_dir.exists())
            self.assertFalse(stale_file.exists())

    def test_failed_deletions_are_reported_without_aborting_the_batch(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-fs-") as tmp:
            missing = Path(tmp) / "already-gone"
            reclaimed, failures = apply_retention_deletions([
                {"path": str(missing), "byteSize": 100},
            ])
            self.assertEqual(reclaimed, 0)
            self.assertEqual(len(failures), 1)
            self.assertIn(str(missing), failures[0])


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from cad.core import cad_common
import cad.extraction.cad_extraction_artifacts as artifacts


class ReplaceWithRetryTests(unittest.TestCase):
    def test_retries_transient_locks_before_succeeding(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            temporary = Path(root) / "file.tmp"
            target = Path(root) / "file.jsonl"
            temporary.write_bytes(b"x")
            real_replace = os.replace
            failures = {"count": 0}

            def flaky_replace(src, dst, *args, **kwargs):
                if str(dst) == str(target) and failures["count"] < 2:
                    failures["count"] += 1
                    raise PermissionError(13, "held by antivirus")
                return real_replace(src, dst, *args, **kwargs)

            with mock.patch.object(cad_common.os, "replace", side_effect=flaky_replace), \
                mock.patch.object(cad_common.time, "sleep"):
                cad_common.replace_with_retry(temporary, target)
            self.assertEqual(failures["count"], 2)
            self.assertTrue(target.is_file())
            self.assertFalse(temporary.exists())

    def test_raises_after_attempts_exhausted_and_keeps_temporary(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            temporary = Path(root) / "file.tmp"
            target = Path(root) / "file.jsonl"
            temporary.write_bytes(b"x")

            def always_locked(src, dst, *args, **kwargs):
                raise PermissionError(13, "held by antivirus")

            with mock.patch.object(cad_common.os, "replace", side_effect=always_locked), \
                mock.patch.object(cad_common.time, "sleep"):
                with self.assertRaises(PermissionError):
                    cad_common.replace_with_retry(temporary, target, attempts=3)
            self.assertTrue(temporary.is_file())

    def test_non_transient_errors_fail_immediately(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            temporary = Path(root) / "missing-dir" / "file.tmp"
            target = Path(root) / "file.jsonl"
            calls = {"count": 0}

            def not_found_replace(src, dst, *args, **kwargs):
                calls["count"] += 1
                raise FileNotFoundError(2, "gone")

            with mock.patch.object(cad_common.os, "replace", side_effect=not_found_replace), \
                mock.patch.object(cad_common.time, "sleep"):
                with self.assertRaises(FileNotFoundError):
                    cad_common.replace_with_retry(temporary, target, attempts=3)
            self.assertEqual(calls["count"], 1)


class WriteJsonlResilienceTests(unittest.TestCase):
    def test_write_jsonl_survives_a_transient_rename_failure(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "texts.jsonl"
            real_replace = os.replace
            failures = {"count": 0}

            def flaky_replace(src, dst, *args, **kwargs):
                if failures["count"] < 1:
                    failures["count"] += 1
                    raise PermissionError(13, "held by antivirus")
                return real_replace(src, dst, *args, **kwargs)

            rows = [{"id": "1"}, {"id": "2"}]
            with mock.patch.object(cad_common.os, "replace", side_effect=flaky_replace), \
                mock.patch.object(cad_common.time, "sleep"):
                count, digest, byte_size = artifacts.write_jsonl(path, iter(rows))
            self.assertEqual(count, 2)
            self.assertEqual(byte_size, path.stat().st_size)
            expected_digest = artifacts.hashlib.sha256(
                (artifacts.canonical_json(rows[0]) + "\n" + artifacts.canonical_json(rows[1]) + "\n").encode("utf-8")
            ).hexdigest()
            self.assertEqual(digest, expected_digest)

    def test_manifest_publish_fsyncs_and_cleans_up_on_failure(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            target_dir = Path(root)
            manifest_path = target_dir / "manifest.json"

            def failing_replace(src, dst, *args, **kwargs):
                raise PermissionError(5, "locked")

            captured: dict[str, object] = {}

            def recording_fsync(fd: int) -> None:
                captured["fsynced_fd"] = fd

            original_open = Path.open

            def tracking_open(self, mode="r", *args, **kwargs):
                stream = original_open(self, mode, *args, **kwargs)
                if "w" in mode or "+" in mode:
                    captured["opened_tmp"] = self.name
                return stream

            manifest = {"kind": "cad_extraction_manifest"}
            with mock.patch.object(artifacts.os, "replace", side_effect=failing_replace), \
                mock.patch.object(artifacts.os, "fsync", side_effect=recording_fsync), \
                mock.patch.object(Path, "open", tracking_open):
                with self.assertRaises(PermissionError):
                    artifacts.write_manifest(manifest_path, manifest)

            self.assertFalse(manifest_path.exists())
            leftovers = [entry.name for entry in target_dir.iterdir()]
            self.assertEqual(leftovers, [], f"temp file must be cleaned up: {leftovers}")
            self.assertTrue(str(captured.get("opened_tmp", "")).startswith(".manifest.json."))
            self.assertIn("fsynced_fd", captured)

    def test_write_manifest_succeeds_and_is_parseable(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            manifest_path = Path(root) / "manifest.json"
            manifest = {"kind": "cad_extraction_manifest", "artifacts": []}
            artifacts.write_manifest(manifest_path, manifest)
            parsed = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(parsed["kind"], "cad_extraction_manifest")
            leftovers = [entry.name for entry in Path(root).iterdir()]
            self.assertEqual(leftovers, ["manifest.json"])


if __name__ == "__main__":
    unittest.main()

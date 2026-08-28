from __future__ import annotations

import json
import os
import tempfile
import time
import unittest
from pathlib import Path

import bridge
from cad.extraction.cad_artifact_retention import (
    RETENTION_METHOD_VERSION,
    sweep_extraction_artifacts,
)


def write_generation(
    family: Path,
    digest: str,
    *,
    tables_bytes: int = 128,
    manifest_kind: str | None = "cad_extraction_manifest",
) -> Path:
    target = family / digest
    target.mkdir(parents=True, exist_ok=True)
    (target / "layers.jsonl").write_bytes(b"x" * tables_bytes)
    manifest = {
        "kind": manifest_kind or "something-else",
        "schemaVersion": "2026-08-23.cad-schema.v20",
        "artifacts": [{"table": "layers"}],
    }
    (target / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return target


class SweepExtractionArtifactsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-retain-")
        self.root = Path(self.temporary.name)
        self.now = time.time()

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def family(self, sha: str) -> Path:
        path = self.root / sha[:2] / sha
        path.mkdir(parents=True, exist_ok=True)
        return path

    def age(self, path: Path, seconds: float) -> None:
        stamp = self.now - seconds
        os.utime(path, (stamp, stamp))

    def test_dry_run_is_the_default_and_deletes_nothing(self) -> None:
        family = self.family("a" * 64)
        old = write_generation(family, "gen-old")
        middle = write_generation(family, "gen-middle")
        fresh = write_generation(family, "gen-new")
        self.age(old, 10_000)
        self.age(middle, 100)
        result = sweep_extraction_artifacts(str(self.root), now=self.now)
        self.assertTrue(result["dryRun"])
        self.assertTrue(result["ok"])
        self.assertEqual(result["operation"], "maintain")
        self.assertEqual(result["methodVersion"], RETENTION_METHOD_VERSION)
        self.assertTrue(old.is_dir() and fresh.is_dir())
        deletions = [entry for entry in result["generations"] if entry["action"] == "delete"]
        self.assertEqual(len(deletions), 1)
        self.assertEqual(Path(deletions[0]["path"]), old)

    def test_apply_retires_only_aged_superseded_generations(self) -> None:
        family = self.family("b" * 64)
        oldest = write_generation(family, "g1")
        middle = write_generation(family, "g2")
        newest = write_generation(family, "g3", tables_bytes=512)
        expected_reclaimed = sum(path.stat().st_size for path in oldest.iterdir())
        self.age(oldest, 100_000)
        self.age(middle, 90_000)
        self.age(newest, 50)
        result = sweep_extraction_artifacts(
            str(self.root),
            keep_generations_per_source=2,
            generation_grace_seconds=1_000,
            dry_run=False,
            now=self.now,
        )
        self.assertFalse(result["dryRun"])
        self.assertFalse(oldest.exists(), "aged superseded generation must be retired")
        self.assertTrue(middle.is_dir(), "protected generation must survive regardless of age")
        self.assertTrue(newest.is_dir())
        self.assertEqual(result["bytesReclaimed"], expected_reclaimed)
        self.assertEqual(result["familiesScanned"], 1)
        self.assertEqual(result["generationsKept"], 2)

    def test_fresh_superseded_generation_survives_grace_period(self) -> None:
        family = self.family("c" * 64)
        stale = write_generation(family, "stale")
        fresh_extra = write_generation(family, "fresh-extra")
        newest = write_generation(family, "newest")
        self.age(stale, 100_000)
        self.age(fresh_extra, 30)
        result = sweep_extraction_artifacts(
            str(self.root),
            keep_generations_per_source=1,
            generation_grace_seconds=1_000,
            dry_run=False,
            now=self.now,
        )
        self.assertFalse(stale.exists())
        self.assertTrue(fresh_extra.is_dir() and newest.is_dir())
        actions = {Path(entry["path"]).name: entry["action"] for entry in result["generations"]}
        self.assertEqual(actions["fresh-extra"], "keep")

    def test_tmp_residue_sweeps_only_after_grace(self) -> None:
        family = self.family("d" * 64)
        generation = write_generation(family, "gen")
        stale_tmp = generation / ".layers.jsonl.999.tmp"
        fresh_tmp = generation / ".manifest.json.999.tmp"
        stale_tmp.write_bytes(b"residue")
        fresh_tmp.write_bytes(b"residue")
        self.age(stale_tmp, 100_000)
        result = sweep_extraction_artifacts(
            str(self.root),
            tmp_grace_seconds=1_000,
            dry_run=False,
            now=self.now,
        )
        self.assertFalse(stale_tmp.exists())
        self.assertTrue(fresh_tmp.is_file())

    def test_unverified_generations_are_reported_never_deleted(self) -> None:
        family = self.family("e" * 64)
        broken = write_generation(family, "broken-manifest", manifest_kind=None)
        self.age(broken, 100_000)
        result = sweep_extraction_artifacts(str(self.root), dry_run=True, now=self.now)
        self.assertEqual(result["junkFamiliesReportOnly"], ["e" * 64])
        self.assertTrue(broken.is_dir())

    def test_conversion_cache_and_unknown_roots_are_out_of_scope(self) -> None:
        cache = self.root / "_normalized_dxf" / "deadbeef.dxf"
        cache.parent.mkdir(parents=True)
        cache.write_bytes(b"dxf")
        result = sweep_extraction_artifacts(str(self.root), dry_run=False, now=self.now)
        self.assertTrue(cache.is_file())
        self.assertEqual(result["familiesScanned"], 0)

    def test_bridge_maintain_operation_routes_and_defaults_to_dry_run(self) -> None:
        family = self.family("f" * 64)
        old = write_generation(family, "old")
        middle = write_generation(family, "middle")
        newest = write_generation(family, "newest")
        self.age(old, 100_000)
        self.age(middle, 100)
        response = bridge.dispatch({
            "operation": "maintain",
            "artifactRoot": str(self.root),
        })
        self.assertTrue(response["ok"])
        self.assertTrue(response["dryRun"], "maintenance must stay read-only unless opted in")
        self.assertTrue(old.is_dir())
        applied = bridge.dispatch({
            "operation": "maintain",
            "artifactRoot": str(self.root),
            "dryRun": False,
        })
        self.assertFalse(applied["dryRun"])
        self.assertFalse(old.exists())

    def test_missing_artifact_root_fails_closed(self) -> None:
        with self.assertRaises(ValueError):
            bridge.dispatch({"operation": "maintain", "artifactRoot": ""})


if __name__ == "__main__":
    unittest.main()

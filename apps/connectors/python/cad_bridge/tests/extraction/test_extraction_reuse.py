from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import ezdxf

import bridge
from cad.extraction.cad_extraction_artifacts import (
    extraction_option_digest,
    extract_document,
    extraction_target,
)
from cad.extraction.cad_extraction_reuse import verified_existing_extraction
from cad.application.cad_operations import CadOperations
from cad.schema.cad_schema import SCHEMA_VERSION

BRIDGE_VERSION = "bridge-reuse-test"


def stub_context(root: Path, source: Path) -> SimpleNamespace:
    return SimpleNamespace(
        artifact_root=root / "artifacts",
        source_sha256="a" * 64,
        drawing_id=f"cad-drawing:{'a' * 32}",
        conversion_diagnostics=["fixture"],
        source_path=source,
        relative_path=source.name,
        backend="ezdxf",
        parsed_path=source,
    )


class VerifiedExistingExtractionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-reuse-")
        self.root = Path(self.temporary.name)
        self.source = self.root / "fixture.dxf"
        self.source.write_text("0\nSECTION\n", encoding="ascii")
        self.context = stub_context(self.root, self.source)
        self.tables = ["layers", "texts"]
        self.rows = {
            "layers": [{"drawingId": self.context.drawing_id, "name": "WALL"}],
            "texts": [
                {"drawingId": self.context.drawing_id, "entityId": "one"},
                {"drawingId": self.context.drawing_id, "entityId": "two"},
            ],
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def extract_once(self) -> dict:
        return extract_document(
            self.context,
            list(self.tables),
            bridge_version=BRIDGE_VERSION,
            iter_rows=lambda _context, table: iter(self.rows[table]),
        )

    def verify(self) -> dict | None:
        return verified_existing_extraction(
            artifact_root=self.context.artifact_root,
            source_sha256=self.context.source_sha256,
            tables=list(self.tables),
            bridge_version=BRIDGE_VERSION,
        )

    def test_fresh_target_has_no_cache_to_reuse(self) -> None:
        self.assertIsNone(self.verify())

    def test_prior_artifacts_verify_and_skip_parsing(self) -> None:
        first = self.extract_once()
        reused = self.verify()
        self.assertIsNotNone(reused)
        self.assertTrue(reused["reused"])
        self.assertEqual(reused["manifestSha256"], first["manifestSha256"])
        self.assertEqual(
            [entry["sha256"] for entry in reused["artifacts"]],
            [entry["sha256"] for entry in first["artifacts"]],
        )
        self.assertEqual(reused["diagnostics"][-1], f"Extraction reused from verified artifact cache {extraction_option_digest(list(self.tables))}.")

    def test_tampered_table_content_fails_verification(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        with (target / "texts.jsonl").open("a", encoding="utf-8") as stream:
            stream.write('{"drawingId":"cad-drawing:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","entityId":"injected"}\n')
        self.assertIsNone(self.verify())

    def test_missing_table_file_fails_verification(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        (target / "layers.jsonl").unlink()
        self.assertIsNone(self.verify())

    def test_stale_schema_version_fails_verification(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        manifest_path = target / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["schemaVersion"] = "2020-01-01.cad-schema.v1"
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        self.assertIsNone(self.verify())

    def test_bridge_version_upgrade_invalidates_cache(self) -> None:
        self.extract_once()
        reused = verified_existing_extraction(
            artifact_root=self.context.artifact_root,
            source_sha256=self.context.source_sha256,
            tables=list(self.tables),
            bridge_version="next-bridge",
        )
        self.assertIsNone(reused)

    def test_parser_contract_upgrade_invalidates_cache(self) -> None:
        self.extract_once()
        target = extraction_target(
            self.context.artifact_root,
            self.context.source_sha256,
            list(self.tables),
        )
        manifest_path = target / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["parser"]["contractVersion"] = "stale-native-parser"
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        self.assertIsNone(self.verify())

    def test_uncovered_table_fails_verification(self) -> None:
        self.extract_once()
        reused = verified_existing_extraction(
            artifact_root=self.context.artifact_root,
            source_sha256=self.context.source_sha256,
            tables=[*self.tables, "entities"],
            bridge_version=BRIDGE_VERSION,
        )
        self.assertIsNone(reused)

    def test_subset_request_hits_full_extraction_without_parsing(self) -> None:
        self.extract_once()
        reused = verified_existing_extraction(
            artifact_root=self.context.artifact_root,
            source_sha256=self.context.source_sha256,
            tables=["texts"],
            bridge_version=BRIDGE_VERSION,
        )
        self.assertIsNotNone(reused)
        self.assertTrue(reused["reused"])
        self.assertEqual([entry["table"] for entry in reused["artifacts"]], ["texts"])
        self.assertEqual(reused["manifestSha256"], self.extract_once()["manifestSha256"])
        self.assertIn("covering 2 tables.", reused["diagnostics"][-1])

    def test_reordered_subset_keeps_requested_order(self) -> None:
        self.extract_once()
        reused = self.verify_with(["texts", "layers"])
        self.assertIsNotNone(reused)
        self.assertEqual(
            [entry["table"] for entry in reused["artifacts"]],
            ["texts", "layers"],
        )

    def test_duplicate_tables_collapse_to_first_occurrence(self) -> None:
        self.extract_once()
        reused = self.verify_with(["texts", "texts", "layers"])
        self.assertIsNotNone(reused)
        self.assertEqual([entry["table"] for entry in reused["artifacts"]], ["texts", "layers"])

    def test_superset_request_misses_subset_extraction(self) -> None:
        subset = extract_document(
            self.context,
            ["texts"],
            bridge_version=BRIDGE_VERSION,
            iter_rows=lambda _context, table: iter(self.rows[table]),
        )
        self.assertEqual(len(subset["artifacts"]), 1)
        self.assertIsNone(self.verify())

    def verify_with(self, tables: list[str]) -> dict | None:
        return verified_existing_extraction(
            artifact_root=self.context.artifact_root,
            source_sha256=self.context.source_sha256,
            tables=tables,
            bridge_version=BRIDGE_VERSION,
        )

    def test_corrupted_member_fails_subset_verification(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        with (target / "layers.jsonl").open("a", encoding="utf-8") as stream:
            stream.write('{"drawingId":"cad-drawing:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}\n')
        self.assertIsNone(self.verify_with(["texts", "layers"]))
        reused = self.verify_with(["texts"])
        self.assertIsNotNone(reused)

    def test_malformed_manifest_json_is_rejected(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        (target / "manifest.json").write_text("{broken json", encoding="utf-8")
        self.assertIsNone(self.verify())

    def test_manifest_recorded_paths_never_override_rebuilt_locations(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        manifest_path = target / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        outside = self.root / "evil.jsonl"
        outside.write_bytes((target / "texts.jsonl").read_bytes())
        for entry in manifest["artifacts"]:
            if entry["table"] == "texts":
                entry["path"] = str(outside)
                entry["uri"] = outside.as_uri()
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        # The rebuilt location still verifies, so the hit is legitimate.
        reused = self.verify_with(["texts"])
        self.assertIsNotNone(reused)
        self.assertEqual(Path(reused["artifacts"][0]["path"]), target / "texts.jsonl")
        # Once the rebuilt location is gone, an attacker-recorded path must not rescue it.
        (target / "texts.jsonl").unlink()
        self.assertIsNone(self.verify_with(["texts"]))

    def test_stale_temp_files_do_not_block_reuse(self) -> None:
        self.extract_once()
        target = extraction_target(self.context.artifact_root, self.context.source_sha256, list(self.tables))
        (target / ".texts.jsonl.999999.tmp").write_text("crashed writer", encoding="utf-8")
        (target / ".manifest.json.999999.tmp").write_text("{}", encoding="utf-8")
        reused = self.verify()
        self.assertIsNotNone(reused)


class ReuseProbeBypassesDocumentLoadTest(unittest.TestCase):
    def test_probe_hit_never_loads_document(self) -> None:
        sentinel = {"ok": True, "operation": "extract", "reused": True}

        def failing_load(_request: dict) -> None:
            raise AssertionError("document must not be loaded on a cache hit")

        operations = CadOperations(
            bridge_version=BRIDGE_VERSION,
            load_document=failing_load,
            iter_rows=lambda _context, _table: iter(()),
            reuse_probe=lambda _request, _tables: sentinel,
        )
        result = operations.extract({"tables": ["texts"]})
        self.assertEqual(result, sentinel)

    def test_probe_miss_falls_through_to_full_extraction(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-probe-miss-") as temporary:
            source = Path(temporary) / "fixture.dxf"
            source.write_text("fixture", encoding="ascii")
            context = SimpleNamespace(
                drawing_id="cad-drawing:test",
                source_sha256="b" * 64,
                conversion_diagnostics=[],
                artifact_root=Path(temporary) / "artifacts",
                source_path=source,
                relative_path="fixture.dxf",
                backend="ezdxf",
                parsed_path=None,
            )
            operations = CadOperations(
                bridge_version=BRIDGE_VERSION,
                load_document=lambda _request: context,
                iter_rows=lambda _context, _table: iter([{"drawingId": "x"}]),
                reuse_probe=lambda _request, _tables: None,
            )
            result = operations.extract({"tables": ["texts"]})
        self.assertFalse(result.get("reused", False))
        self.assertEqual(result["operation"], "extract")


class ProductionReuseProbeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-probe-e2e-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.source_root.mkdir()
        drawing = ezdxf.new("R2018")
        drawing.modelspace().add_line((0, 0), (1, 1))
        self.dxf_path = self.source_root / "平面图.dxf"
        drawing.saveas(self.dxf_path)

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def request(self, **overrides) -> dict:
        base = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.root / "artifacts"),
            "file": self.dxf_path.name,
        }
        base.update(overrides)
        return base

    def test_double_extract_reuses_without_reload(self) -> None:
        loads = {"count": 0}

        def counting_load(request: dict):
            loads["count"] += 1
            return bridge.load_document(request)

        operations = CadOperations(
            bridge_version=bridge.BRIDGE_VERSION,
            load_document=counting_load,
            iter_rows=bridge.iter_rows,
            reuse_probe=bridge.reusable_extraction_from_request,
        )
        first = operations.extract(self.request())
        self.assertFalse(first.get("reused", False))
        self.assertEqual(loads["count"], 1)
        second = operations.extract(self.request())
        self.assertTrue(second["reused"], second.get("diagnostics"))
        self.assertEqual(loads["count"], 1)
        self.assertEqual(second["manifestSha256"], first["manifestSha256"])

    def test_probe_rejects_paths_outside_source_root(self) -> None:
        self.assertIsNone(bridge.reusable_extraction_from_request(self.request(file="../outside.dxf"), ["texts"]))
        self.assertIsNone(bridge.reusable_extraction_from_request(self.request(file="notes.txt"), ["texts"]))
        self.assertIsNone(bridge.reusable_extraction_from_request(self.request(sourceRoot=str(self.root / "missing")), ["texts"]))


if __name__ == "__main__":
    unittest.main()
